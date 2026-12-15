/* The trained boss in the browser: a port of envs/boss_env.build_observation, the player
 * models (player_model.py v0, player_model_v1.py, player_model_v2.py) and the MaskablePPO
 * policy network (MLP, tanh, masked argmax). Weights come from web/export_policy.py.
 * web/tests/parity.test.js checks observations and actions against Python. */
(function (root) {
  "use strict";
  const STATUSES = ["yanik", "zehir", "sersem", "donmus", "kafa", "korku"];
  const MARKS = ["islak", "kok", "golge"];
  const onehot = (v, opts) => opts.map((o) => (v === o ? 1.0 : 0.0));

  // ---- v0 ------------------------------------------------------------------------
  const DECAY = 0.85;
  const CATEGORIES = ["hafif", "normal", "hizli", "agir", "destek", "kontrol", "koruma", "switch", "recharge"];
  const V0_N = 8 + CATEGORIES.length + 1;
  const actionCategory = (data, a) => a.t === "switch" ? "switch" : a.t === "recharge" ? "recharge" : data.moves[a.id].category;

  function v0features(b) {
    const data = b.data, out = new Array(V0_N).fill(0), hist = b.history;
    if (!hist.length) return out;
    const s = { pwa: 0, sw: 0, heal: 0, setup: 0, ctrl: 0, heavy: 0, react: 0, sos: 0 };
    let nAll = 0, nAtt = 0, nShell = 0, w = 1.0;
    for (let i = hist.length - 1; i >= 0; i--) {
      const rec = hist[i], a = rec.player_action;
      const move = a.t === "move" ? data.moves[a.id] : null;
      const cat = actionCategory(data, a);
      nAll += w;
      if (rec.intent.category === "saldiri" || rec.intent.category === "agir") {
        nAtt += w; s.pwa += w * (cat === "koruma");
      }
      if (rec.intent.category === "kabuk") { nShell += w; s.sos += w * (cat === "switch"); }
      s.sw += w * (cat === "switch");
      s.heavy += w * (cat === "agir");
      s.ctrl += w * (cat === "kontrol");
      if (move) {
        s.heal += w * move.has("heal");
        s.setup += w * move.effects.some((e) => e.kind === "stage" && e.target === "self" && e.delta > 0);
        s.react += w * move.has("mark");
      }
      w *= DECAY;
    }
    const vals = [[s.pwa, nAtt], [s.sw, nAll], [s.heal, nAll], [s.setup, nAll], [s.ctrl, nAll],
      [s.heavy, nAll], [s.react, nAll], [s.sos, nShell]];
    vals.forEach(([x, d], i) => { out[i] = d ? x / d : 0.0; });
    out[8 + CATEGORIES.indexOf(actionCategory(data, hist[hist.length - 1].player_action))] = 1.0;
    out[V0_N - 1] = Math.min(1.0, hist.length / 8);
    return out;
  }

  // ---- v1 ------------------------------------------------------------------------
  const ARCHETYPES = ["supurucu", "duvar", "pivot", "kontrol"];
  const CLASSES = ["attack", "heavy", "setup", "heal", "protect", "status", "switch"];
  const NC = CLASSES.length, NA = ARCHETYPES.length;
  const NGRAM_DECAY = 0.85, POSTERIOR_DECAYS = [0.7, 0.95], LOGLIK_FLOOR = -4.0;
  const CONTEXT_SHAPE = [3, 3, 2, 2, 2, 2];
  const V1_N = V0_N + 3 * NC + 2 * NA + 1;

  function contextIndex(ctx) { let i = 0; for (let k = 0; k < ctx.length; k++) i = i * CONTEXT_SHAPE[k] + ctx[k]; return i; }
  function actionClass(data, a) {
    if (a.t === "switch") return 6;
    if (a.t === "recharge") return 0;
    const m = data.moves[a.id];
    if (m.category === "koruma") return 4;
    if (m.has("heal")) return 3;
    if (m.effects.some((e) => e.kind === "stage" && e.target === "self" && e.delta > 0) && !m.is_damaging) return 2;
    if (!m.is_damaging) return 5;
    if (m.category === "agir") return 1;
    return 0;
  }
  // table: log P(class | context, archetype), flat [arch][ctx][class]
  function loglik(table, ctx, cls) {
    const ci = contextIndex(ctx), ll = [];
    for (let a = 0; a < NA; a++) ll.push(table[(a * 144 + ci) * NC + cls]);
    const mx = Math.max(...ll);
    return ll.map((x) => Math.max(x - mx, LOGLIK_FLOOR));
  }
  const softmaxLog = (lg) => { const mx = Math.max(...lg); const e = lg.map((x) => Math.exp(x - mx)); const s = e.reduce((p, q) => p + q, 0); return e.map((x) => x / s); };

  function posteriors(b, table) {
    const logs = POSTERIOR_DECAYS.map(() => new Array(NA).fill(0));
    let n = 0;
    for (const rec of b.history) {
      if (!rec.context) continue;
      const ll = loglik(table, rec.context, actionClass(b.data, rec.player_action));
      POSTERIOR_DECAYS.forEach((d, k) => { for (let a = 0; a < NA; a++) logs[k][a] = d * logs[k][a] + ll[a]; });
      n++;
    }
    return [softmaxLog(logs[0]), softmaxLog(logs[1]), n];
  }

  function ngram(b) {
    const data = b.data, hist = b.history;
    const big = Array.from({ length: NC }, () => new Array(NC).fill(0));
    const onAtt = new Array(NC).fill(0), onOth = new Array(NC).fill(0), uni = new Array(NC).fill(0);
    const classes = hist.map((r) => actionClass(data, r.player_action));
    let w = 1.0;
    for (let t = hist.length - 1; t >= 0; t--) {
      const c = classes[t];
      uni[c] += w;
      if (hist[t].intent.category === "saldiri" || hist[t].intent.category === "agir") onAtt[c] += w; else onOth[c] += w;
      if (t > 0) big[classes[t - 1]][c] += w;
      w *= NGRAM_DECAY;
    }
    const usum = uni.reduce((p, q) => p + q, 0);
    const prior = uni.map((u) => (u + 0.5) / (usum + 0.5 * NC));
    const norm = (v) => { const s = v.reduce((p, q) => p + q, 0); return v.map((x, i) => (x + prior[i]) / (s + 1.0)); };
    return [...norm(big[classes[classes.length - 1]]), ...norm(onAtt), ...norm(onOth)];
  }

  function v1features(b, table) {
    const out = v0features(b);
    if (!b.history.length) {
      return [...out, ...new Array(3 * NC).fill(1 / NC), ...new Array(2 * NA).fill(1 / NA), 0];
    }
    const [fast, slow, n] = posteriors(b, table);
    return [...out, ...ngram(b), ...fast, ...slow, Math.min(1.0, n / 8)];
  }

  // ---- v2 ------------------------------------------------------------------------
  const HAZARD = 0.1, MIX_DECAY = 0.85, CHANGE_LAG = 3, STABLE_NORM = 10;
  const argmax = (v) => { let bi = 0; for (let i = 1; i < v.length; i++) if (v[i] > v[bi]) bi = i; return bi; };

  function switchFilter(b, table) {
    let p = new Array(NA).fill(1 / NA);
    let mix = new Array(NA).fill(0), wsum = 0;
    const trace = [];
    for (const rec of b.history) {
      if (!rec.context) continue;
      const ll = loglik(table, rec.context, actionClass(b.data, rec.player_action));
      const lik = ll.map(Math.exp);
      p = p.map((x) => (1 - HAZARD) * x + HAZARD * (1 - x) / (NA - 1));
      p = p.map((x, i) => x * lik[i]);
      const s = p.reduce((q, r) => q + r, 0);
      p = p.map((x) => x / s);
      trace.push(p.slice());
      const ls = lik.reduce((q, r) => q + r, 0);
      mix = mix.map((m, i) => MIX_DECAY * m + lik[i] / ls);
      wsum = MIX_DECAY * wsum + 1.0;
    }
    return { post: p, trace, mix: wsum ? mix.map((m) => m / wsum) : new Array(NA).fill(1 / NA) };
  }

  function v2features(b, table) {
    const out = v1features(b, table);
    const f = switchFilter(b, table), tr = f.trace;
    let change = 0.0;
    const tv = (x, y) => 0.5 * x.reduce((s, v, i) => s + Math.abs(v - y[i]), 0);
    if (tr.length > CHANGE_LAG) change = tv(tr[tr.length - 1], tr[tr.length - 1 - CHANGE_LAG]);
    else if (tr.length) change = tv(tr[tr.length - 1], new Array(NA).fill(1 / NA));
    let since = 0;
    if (tr.length) {
      const cur = argmax(tr[tr.length - 1]);
      for (let i = tr.length - 2; i >= 0; i--) { if (argmax(tr[i]) !== cur) break; since++; }
    }
    return [...out, ...f.post, ...f.mix, change, Math.min(1.0, since / STABLE_NORM)];
  }

  const PM = { v0: v0features, v1: v1features, v2: v2features };

  // ---- observation (boss_env.build_observation) -----------------------------------
  function buildObservation(b, { pm = "v2", table = null, turn = null, maxTurns = 100 } = {}) {
    const data = b.data, types = data.types, species = data.speciesIds;
    const boss = b.boss, hero = b.active_hero;
    turn = turn === null ? b.turn : turn;
    const st = (c) => ["atk", "def", "spd"].map((s) => c.stages[s] / 3);
    const statusBlock = (c) => [...onehot(c.status, STATUSES), Math.min(c.status_turns, 5) / 5,
      ...MARKS.map((m) => Math.min(c.marks[m] ?? 0, 4) / 4)];
    const v = [];
    v.push(boss.hp_ratio, b.boss_energy / data.boss.max_energy);
    v.push(...onehot(boss.type, types), ...st(boss), ...statusBlock(boss));
    v.push(...onehot(b.phase, [1, 2, 3]), Math.min(b.shell_cooldown, 4) / 4);
    v.push(...STATUSES.map((s) => Math.min(boss.status_resist[s] ?? 0, 4) / 4));
    v.push(hero.hp_ratio, ...onehot(hero.id, species), ...onehot(hero.type, types));
    v.push(...st(hero), ...statusBlock(hero));
    v.push(Math.min(hero.protect_streak, 2) / 2, +hero.must_recharge, +hero.charged,
      +hero.moves.some((m) => data.moves[m].category === "koruma"));
    const bench = b.team.filter((h, i) => i !== b.active);
    for (let i = 0; i < 2; i++) {
      if (i < bench.length) { const h = bench[i]; v.push(+!h.fainted, h.hp_ratio, ...onehot(h.type, types)); }
      else v.push(0, 0, ...new Array(types.length).fill(0));
    }
    v.push(b.player_energy / 10, b.tailwind / 3, b.player_heal_block / 3, b.spikes / 4, Math.min(turn, maxTurns) / maxTurns);
    if (data.stances.length) v.push(...onehot(b.stance, data.stances), b.stance_turns / 4);
    const feats = pm === "v0" ? v0features(b) : PM[pm](b, table);
    const out = new Float32Array(v.length + feats.length);
    [...v, ...feats].forEach((x, i) => { out[i] = Math.max(-1, Math.min(1, Math.fround(x))); });
    return out;
  }

  // ---- policy network ---------------------------------------------------------------
  function decodeF32(b64) {
    const bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Float32Array(bytes.buffer);
  }
  class Policy {
    // spec = {layers: [{in, out, w (base64 f32, row-major out x in), b}], act: "tanh"}
    constructor(spec) {
      this.layers = spec.layers.map((l) => ({ n_in: l.in, n_out: l.out, w: decodeF32(l.w), b: decodeF32(l.b) }));
      this.pm = spec.player_model;
      this.table = spec.table || null;   // plain numbers (float64), as in Python
      this.actions = spec.actions;   // ids in action-space order, e.g. "m:yanki_vurusu", "k:ates"
    }
    logits(obs) {
      let x = Array.from(obs);
      this.layers.forEach((L, li) => {
        const y = new Array(L.n_out);
        for (let o = 0; o < L.n_out; o++) {
          let s = L.b[o];
          const row = o * L.n_in;
          for (let i = 0; i < L.n_in; i++) s += L.w[row + i] * x[i];
          y[o] = li < this.layers.length - 1 ? Math.tanh(s) : s;
        }
        x = y;
      });
      return x;
    }
    // The env observed before Battle.begin_turn incremented the counter: turn = b.turn - 1.
    choose(b, legal) {
      const obs = buildObservation(b, { pm: this.pm, table: this.table, turn: b.turn - 1 });
      const lg = this.logits(obs);
      const keys = new Set(legal.map(root.Engine ? root.Engine.A.key : require("./engine.js").A.key));
      let best = -1, bv = -Infinity;
      this.actions.forEach((k, i) => { if (keys.has(k) && lg[i] > bv) { bv = lg[i]; best = i; } });
      this.last = { logits: lg, obs };
      const k = this.actions[best];
      return legal.find((a) => (a.t === "move" ? "m:" + a.id : a.t === "shell" ? "k:" + a.type : "") === k);
    }
    // what the boss currently believes about the player (for the UI)
    read(b) {
      if (!this.table || !b.history.length) return null;
      const [fast, slow] = posteriors(b, this.table);
      const f = switchFilter(b, this.table);
      return { fast, slow, filter: f.post, mix: f.mix };
    }
  }

  const api = { buildObservation, v0features, v1features, v2features, Policy, ARCHETYPES, posteriors, switchFilter, decodeF32 };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Brain = api;
})(typeof window !== "undefined" ? window : globalThis);
