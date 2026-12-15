/* Battle engine: a line-by-line JavaScript port of battle_engine/engine.py (+ data.py,
 * models.py), so the browser game plays by exactly the rules the boss was trained on.
 * web/tests/parity.test.js replays Python battles and checks every log line and
 * observation. Change the Python engine first, then this file, then re-run the test. */
(function (root) {
  "use strict";

  // ---- Python-compatible RNG (random.Random: MT19937) ------------------------------
  class PyRandom {
    constructor(seed) {
      this.mt = new Uint32Array(624);
      this.idx = 625;
      this.seed(seed);
    }
    _initGenrand(s) {
      const mt = this.mt;
      mt[0] = s >>> 0;
      for (let i = 1; i < 624; i++) {
        const p = mt[i - 1] ^ (mt[i - 1] >>> 30);
        mt[i] = (Math.imul(1812433253, p) + i) >>> 0;
      }
      this.idx = 624;
    }
    seed(n) {
      // random.Random(int): init_by_array over the 32-bit words of abs(n)
      n = Math.abs(Math.floor(n));
      const key = [];
      if (n === 0) key.push(0);
      while (n > 0) { key.push(n % 4294967296); n = Math.floor(n / 4294967296); }
      this._initGenrand(19650218);
      const mt = this.mt;
      let i = 1, j = 0, k = Math.max(624, key.length);
      for (; k; k--) {
        const p = mt[i - 1] ^ (mt[i - 1] >>> 30);
        mt[i] = ((mt[i] ^ Math.imul(p, 1664525)) + key[j] + j) >>> 0;
        i++; j++;
        if (i >= 624) { mt[0] = mt[623]; i = 1; }
        if (j >= key.length) j = 0;
      }
      for (k = 623; k; k--) {
        const p = mt[i - 1] ^ (mt[i - 1] >>> 30);
        mt[i] = ((mt[i] ^ Math.imul(p, 1566083941)) - i) >>> 0;
        i++;
        if (i >= 624) { mt[0] = mt[623]; i = 1; }
      }
      mt[0] = 0x80000000;
      this.idx = 624;
    }
    _u32() {
      const mt = this.mt;
      if (this.idx >= 624) {
        for (let kk = 0; kk < 624; kk++) {
          const y = (mt[kk] & 0x80000000) | (mt[(kk + 1) % 624] & 0x7fffffff);
          mt[kk] = mt[(kk + 397) % 624] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
        }
        this.idx = 0;
      }
      let y = mt[this.idx++];
      y ^= y >>> 11;
      y ^= (y << 7) & 0x9d2c5680;
      y ^= (y << 15) & 0xefc60000;
      y ^= y >>> 18;
      return y >>> 0;
    }
    random() {
      const a = this._u32() >>> 5, b = this._u32() >>> 6;
      return (a * 67108864.0 + b) * (1.0 / 9007199254740992.0);
    }
    getrandbits(k) { return this._u32() >>> (32 - k); }
    _randbelow(n) {
      const k = Math.floor(Math.log2(n)) + 1;   // n.bit_length()
      let r = this.getrandbits(k);
      while (r >= n) r = this.getrandbits(k);
      return r;
    }
    randint(a, b) { return a + this._randbelow(b - a + 1); }
    uniform(a, b) { return a + (b - a) * this.random(); }
    choice(seq) { return seq[this._randbelow(seq.length)]; }
  }

  // ---- data (data.py) -----------------------------------------------------------------
  const CATEGORY_DEFAULTS = {
    hafif: [40, 0, 0], normal: [70, 2, 0], hizli: [40, 2, 1], agir: [110, 4, -1],
    destek: [0, 2, 0], kontrol: [0, 2, 0], koruma: [0, 1, 2],
  };
  const CATEGORY_INTENT = {
    hafif: "saldiri", normal: "saldiri", hizli: "saldiri", agir: "agir",
    destek: "destek", kontrol: "kontrol", koruma: "savunma",
  };

  function buildMove(raw) {
    const [power, energy, priority] = CATEGORY_DEFAULTS[raw.category];
    const effects = raw.effects || [];
    const m = {
      id: raw.id, name: raw.name, type: raw.type, category: raw.category,
      power: raw.power ?? power, energy: raw.energy ?? energy, priority: raw.priority ?? priority,
      intent: raw.intent ?? CATEGORY_INTENT[raw.category], min_phase: raw.min_phase ?? 1, effects,
    };
    m.has = (kind) => effects.some((e) => e.kind === kind);
    m.effect = (kind) => effects.find((e) => e.kind === kind) || null;
    m.is_damaging = m.power > 0 || m.has("counter");
    return m;
  }

  function loadData(raw) {
    // raw = {types, characters, moves, boss} (the JSON files; boss = boss_durus.json)
    const moves = {};
    for (const m of raw.moves.moves) moves[m.id] = buildMove(m);
    const species = {};
    for (const c of raw.characters.characters) {
      species[c.id] = { id: c.id, name: c.name, type: c.type, role: c.role, hp: c.hp, atk: c.atk,
        def_: c.def, spd: c.spd, passive: c.passive, moves: c.moves.slice() };
    }
    const b = raw.boss;
    const boss = {
      id: b.id, name: b.name, type: b.type, hp: b.hp, atk: b.atk, def_: b.def, spd: b.spd,
      max_energy: b.max_energy, moves: b.moves.slice(), shell_energy: b.shell.energy,
      shell_cooldown: b.shell.cooldown, shell_min_phase: b.shell.min_phase,
      phases: b.phases.map((p) => [p.phase, p.above]).sort((x, y) => y[1] - x[1]),
      sudden_death_turn: b.sudden_death_turn ?? null,
    };
    const typeNames = raw.types.names;
    const chart = raw.types.chart;
    const data = {
      type_names: typeNames, chart, passives: raw.characters.passives, species, moves, boss,
      types: Object.keys(typeNames),
      speciesIds: Object.keys(species),
      type_multiplier(a, d) {
        if (a === "none") return 1.0;
        const row = chart[a];
        if (row.immune.includes(d)) return 0.0;
        if (row.strong.includes(d)) return 2.0;
        if (row.weak.includes(d)) return 0.5;
        return 1.0;
      },
    };
    data.stances = [];
    for (const mid of boss.moves) for (const e of moves[mid].effects) if (e.kind === "stance") data.stances.push(e.stance);
    return data;
  }

  // Campaign levels (web only): a copy of the data with a different boss and patched moves.
  // The final level uses the data unchanged.
  function withBoss(data, { boss = {}, moves = {} } = {}) {
    const d = Object.assign({}, data);
    d.boss = Object.assign({}, data.boss, boss);
    d.moves = Object.assign({}, data.moves);
    for (const [id, patch] of Object.entries(moves)) d.moves[id] = Object.assign({}, data.moves[id], patch);
    d.stances = [];
    for (const mid of d.boss.moves) for (const e of d.moves[mid].effects) if (e.kind === "stance") d.stances.push(e.stance);
    return d;
  }

  // ---- models.py -------------------------------------------------------------------
  const STAGE_MIN = -3, STAGE_MAX = 3;
  function stageMultiplier(stage) {
    if (stage >= 0) return 1 + 0.5 * stage;
    return 1 / (1 + 0.5 * -stage);
  }

  const A = {
    move: (id) => ({ t: "move", id }),
    sw: (i) => ({ t: "switch", i }),
    shell: (type) => ({ t: "shell", type }),
    recharge: () => ({ t: "recharge" }),
    key: (a) => a.t === "move" ? "m:" + a.id : a.t === "switch" ? "s:" + a.i : a.t === "shell" ? "k:" + a.type : "r",
  };
  const inList = (a, list) => list.some((x) => A.key(x) === A.key(a));

  class Combatant {
    constructor(o) {
      Object.assign(this, {
        id: o.id, name: o.name, type: o.type, max_hp: o.max_hp, atk: o.atk, def_: o.def_, spd: o.spd,
        passive: o.passive, moves: o.moves, is_boss: !!o.is_boss,
      });
      this.hp = this.max_hp;
      this.stages = { atk: 0, def: 0, spd: 0 };
      this.status = null; this.status_turns = 0;
      this.marks = {};
      this.poison_counter = 0; this.poison_blocks_heal = false; this.burn_boost = false;
      this.donmus_immune = 0; this.status_resist = {};
      this.protect_streak = 0; this.charged = false; this.must_recharge = false; this.ofke_gained = 0;
      this.reset_turn_flags();
    }
    get fainted() { return this.hp <= 0; }
    get hp_ratio() { return Math.max(this.hp, 0) / this.max_hp; }
    change_stage(stat, delta) {
      const old = this.stages[stat];
      this.stages[stat] = Math.max(STAGE_MIN, Math.min(STAGE_MAX, old + delta));
      return this.stages[stat] - old;
    }
    reset_stages() { this.stages = { atk: 0, def: 0, spd: 0 }; }
    reset_turn_flags() {
      this.protecting = false; this.thorns = 0.0; this.reflect = 0.0;
      this.damage_taken_this_turn = 0; this.hit_this_turn = false; this.switched_in_this_turn = false;
    }
  }

  // ---- engine.py constants ---------------------------------------------------------
  const DAMAGE_SCALE = 0.5, STAB = 1.25, CRIT_CHANCE = 0.06, CRIT_MULT = 1.5;
  const START_ENERGY = 4, PLAYER_MAX_ENERGY = 10, ENERGY_REGEN = 2, BOSS_ENERGY_REGEN = 2;
  const SPIKES_FRACTION = 0.08, MARK_TURNS = 3;
  const STATUS_TURNS = { yanik: 4, zehir: 5, sersem: 3, korku: 2 };
  const BOSS_RESIST_STEP = 0.15, BOSS_RESIST_CAP = 0.6, SWITCH_PRIORITY = 10, BOSS_DOT_MULT = 0.5;
  const STANCE_NAMES = { yansitma: "Yansıtma", kirici: "Kırıcı", gozcu: "Gözcü", irade: "İrade" };
  const GOZCU_FRACTION = 0.35;
  const IRADE_BLOCKS = ["kafa", "korku", "sersem", "donmus"];
  const REACTION_MULT = { elektrosok: 2.0, buhar: 0.5, orman_yangini: 2.0, tutulma: 1.5 };
  const REACTION_NAMES = {
    elektrosok: "Elektroşok", donma: "Donma", buhar: "Buhar", alev_firtinasi: "Alev Fırtınası",
    orman_yangini: "Orman Yangını", zehirli_duman: "Zehirli Duman", tutulma: "Tutulma",
  };
  const STATUS_NAMES = { yanik: "Yanık", zehir: "Zehirli", sersem: "Sersem", donmus: "Donmuş", kafa: "Kafa Karışık", korku: "Korku" };
  const pyInt = (x) => Math.trunc(x);
  const signed = (d) => (d >= 0 ? "+" : "") + d;

  function resolveMoveType(user, move) { return move.type === "boss" ? user.type : move.type; }

  function findReaction(mtype, target) {
    if (target.marks.islak) {
      if (mtype === "simsek") return "elektrosok";
      if (mtype === "buz") return "donma";
      if (mtype === "ates") return "buhar";
    }
    if (target.status === "yanik" && mtype === "hava") return "alev_firtinasi";
    if (target.marks.kok && mtype === "ates") return "orman_yangini";
    if (target.status === "zehir" && mtype === "ates") return "zehirli_duman";
    if (target.marks.golge && mtype === "isik") return "tutulma";
    return null;
  }

  function computeDamage(data, user, target, move, { crit = false, roll = 1.0, extra_mult = 1.0 } = {}) {
    const mtype = resolveMoveType(user, move);
    const eff = data.type_multiplier(mtype, target.type);
    if (eff === 0 || move.power <= 0) return 0;
    let atkStage = user.stages.atk, defStage = target.stages.def;
    if (crit) { atkStage = Math.max(0, atkStage); defStage = Math.min(0, defStage); }
    if (move.has("ignore_def_boost")) defStage = Math.min(0, defStage);
    let atk = user.atk * stageMultiplier(atkStage);
    if (user.status === "yanik") atk *= 0.75;
    const dfn = target.def_ * stageMultiplier(defStage);
    let mult = extra_mult;
    if (mtype === user.type) mult *= STAB;
    if (user.passive === "kozlenme" && mtype === "ates" && user.hp < user.max_hp / 3) mult *= 1.3;
    if (user.passive === "soguk_kanli" && (target.status === "donmus" || target.stages.spd < 0)) mult *= 1.25;
    if (user.passive === "firsatci" && target.status !== null) mult *= 1.3;
    if (user.charged && mtype === "simsek") mult *= 2;
    if (target.passive === "akiskan" && target.switched_in_this_turn) mult *= 0.75;
    const reaction = findReaction(mtype, target);
    mult *= REACTION_MULT[reaction] ?? 1.0;
    if (crit) mult *= CRIT_MULT;
    const dmg = DAMAGE_SCALE * move.power * (atk / dfn) * eff * mult * roll;
    return Math.max(1, pyInt(dmg));
  }

  // ---- player_model_v1.decision_context (stored per turn) ---------------------------
  function decisionContext(b) {
    const data = b.data, hero = b.active_hero, boss = b.boss, intent = b.intent;
    const cat = intent ? intent.category : "";
    const i = cat === "saldiri" ? 0 : cat === "agir" ? 1 : 2;
    const hp = hero.hp_ratio < 0.5 ? 0 : hero.hp_ratio <= 0.6 ? 1 : 2;
    const atk = hero.stages.atk >= 2 ? 1 : 0;
    const incoming = cat === "kabuk" && intent.move_type ? intent.move_type : boss.type;
    const here = data.type_multiplier(incoming, hero.type);
    const se = here >= 2 ? 1 : 0;
    const better = b.team.some((h) => !h.fainted && h !== hero && h.hp_ratio > 0.3
      && data.type_multiplier(incoming, h.type) < here) ? 1 : 0;
    const st = boss.status !== null ? 1 : 0;
    return [i, hp, atk, se, better, st];
  }

  class Battle {
    constructor(team, { seed, data, boss_policy, movesets } = {}) {
      if (!(team.length >= 1 && team.length <= 3)) throw new Error("Takım 1-3 karakter olmalı");
      this.data = data;
      this.rng = new PyRandom(seed ?? Math.floor(Math.random() * 2 ** 31));
      movesets = movesets || {};
      this.team = team.map((cid) => this._makeHero(cid, movesets[cid]));
      this.active = 0;
      this.boss = this._makeBoss();
      this.boss.type = this.choose_start_type();
      this.player_energy = START_ENERGY;
      this.boss_energy = START_ENERGY;
      this.turn = 0;
      this.phase = 1;
      this.winner = null;
      this.awaiting_replacement = false;
      this.boss_policy = boss_policy;
      this.intent = null;
      this._boss_action = null;
      this.shell_cooldown = 0; this.tailwind = 0; this.player_heal_block = 0; this.spikes = 0;
      this.stance = null; this.stance_turns = 0;
      this.player_switched_this_turn = false;
      this.log = [];
      this.history = [];
      this.events = [];   // UI only: structured events of the current turn (hits, heals, ...)
    }

    _makeHero(cid, moves) {
      const sp = this.data.species[cid];
      moves = (moves || sp.moves).slice();
      for (const m of moves) if (!this.data.moves[m]) throw new Error("Bilinmeyen hamle: " + m);
      return new Combatant({ id: sp.id, name: sp.name, type: sp.type, max_hp: sp.hp, atk: sp.atk,
        def_: sp.def_, spd: sp.spd, passive: sp.passive, moves });
    }
    _makeBoss() {
      const b = this.data.boss;
      return new Combatant({ id: b.id, name: b.name, type: b.type, max_hp: b.hp, atk: b.atk,
        def_: b.def_, spd: b.spd, passive: null, moves: b.moves.slice(), is_boss: true });
    }
    team_threat(bossType, active = null) {
      const mult = this.data.type_multiplier;
      let s = 0;
      for (const h of this.team) if (!h.fainted) s += (h === active ? 2 : 1) * (mult(bossType, h.type) - mult(h.type, bossType));
      return s;
    }
    choose_start_type() {
      let best = null, bv = -Infinity;
      for (const t of this.data.types) { const v = this.team_threat(t); if (v > bv) { bv = v; best = t; } }
      return best;
    }
    get active_hero() { return this.team[this.active]; }
    get over() { return this.winner !== null; }
    say(text) { this.log.push(text); }
    ev(e) { this.events.push(e); }

    effective_speed(c) {
      let stage = c.stages.spd;
      if (!c.is_boss && this.tailwind) stage += 1;
      if (c.marks.golge) stage -= 1;
      return c.spd * stageMultiplier(Math.max(-3, Math.min(3, stage)));
    }
    _can_use(user, move, energy) {
      if (move.energy > energy) return false;
      if (user.status === "korku" && (move.category === "destek" || move.category === "koruma")) return false;
      if (move.min_phase > this.phase) return false;
      return true;
    }
    player_legal_actions() {
      const hero = this.active_hero;
      if (hero.must_recharge) return [A.recharge()];
      const acts = hero.moves.filter((m) => this._can_use(hero, this.data.moves[m], this.player_energy)).map(A.move);
      if (!hero.marks.kok) this.team.forEach((h, i) => { if (i !== this.active && !h.fainted) acts.push(A.sw(i)); });
      if (!acts.length) acts.push(A.move("dinlen"));
      return acts;
    }
    boss_legal_actions() {
      const acts = this.boss.moves.filter((m) => this._can_use(this.boss, this.data.moves[m], this.boss_energy)).map(A.move);
      const spec = this.data.boss;
      if (this.phase >= spec.shell_min_phase && this.shell_cooldown === 0 && this.boss_energy >= spec.shell_energy) {
        for (const t of this.data.types) if (t !== this.boss.type) acts.push(A.shell(t));
      }
      return acts;
    }
    replacement_options() {
      const out = [];
      this.team.forEach((h, i) => { if (!h.fainted && i !== this.active) out.push(i); });
      return out;
    }

    begin_turn() {
      if (this.over) throw new Error("Savaş bitti");
      if (this.awaiting_replacement) throw new Error("Önce bayılan karakterin yerine birini seç (replace)");
      if (this.intent !== null) return this.intent;
      this.turn += 1;
      const action = this.boss_policy.choose(this, this.boss_legal_actions());
      if (!inList(action, this.boss_legal_actions())) throw new Error("Boss geçersiz aksiyon seçti: " + A.key(action));
      this._boss_action = action;
      this.intent = this._make_intent(action);
      return this.intent;
    }
    _make_intent(action) {
      if (action.t === "shell") return { category: "kabuk", move_type: action.type };
      const move = this.data.moves[action.id];
      let reveal = null;
      if (this.active_hero.passive === "ongoru" && move.is_damaging) reveal = resolveMoveType(this.boss, move);
      return { category: move.intent, move_type: reveal };
    }

    play_turn(playerAction) {
      if (this.intent === null) this.begin_turn();
      if (!inList(playerAction, this.player_legal_actions())) throw new Error("Geçersiz aksiyon: " + A.key(playerAction));
      const start = this.log.length;
      this.events = [];
      const bossAction = this._boss_action, intent = this.intent;
      const heroAtStart = this.active_hero;
      const context = decisionContext(this);
      this.player_switched_this_turn = false;
      for (const c of [...this.team, this.boss]) c.reset_turn_flags();
      const queue = [
        [this._priority(playerAction), this.effective_speed(heroAtStart), this.rng.random(), "player", heroAtStart, playerAction],
        [this._priority(bossAction), this.effective_speed(this.boss), this.rng.random(), "boss", this.boss, bossAction],
      ];
      queue.sort((x, y) => (y[0] - x[0]) || (y[1] - x[1]) || (x[2] - y[2]));
      for (const [, , , side, actor, action] of queue) {
        if (this.over) break;
        this._execute(side, actor, action, intent);
      }
      if (!this.over) this._end_of_turn();
      this.history.push({ turn: this.turn, player_action: playerAction, boss_action: bossAction, intent,
        active_hero: heroAtStart.id, context });
      this.intent = null;
      this._boss_action = null;
      return this.log.slice(start);
    }
    replace(index) {
      if (!this.awaiting_replacement) throw new Error("Şu an değişim gerekmiyor");
      if (!this.replacement_options().includes(index)) throw new Error("Geçersiz seçim");
      const start = this.log.length;
      this.events = [];
      this.awaiting_replacement = false;
      this._switch_in(index, false);
      this._check_faints();
      return this.log.slice(start);
    }
    _priority(action) {
      if (action.t === "switch") return SWITCH_PRIORITY;
      if (action.t === "move") return this.data.moves[action.id].priority;
      return 0;
    }

    _execute(side, actor, action, intent) {
      if (actor.fainted) return;
      if (action.t === "switch") { this._switch_in(action.i, true); return; }
      if (action.t === "recharge") { actor.must_recharge = false; this.say(`${actor.name} toparlanıyor.`); return; }
      if (!this._can_act(actor)) return;
      if (action.t === "shell") { this._shell_change(action.type); return; }
      const move = this.data.moves[action.id];
      let target;
      if (side === "player") { this.player_energy -= move.energy; target = this.boss; }
      else { this.boss_energy -= move.energy; target = this.active_hero; }
      this._use_move(side, actor, target, move, intent);
    }
    _breaker() {
      if (this.stance === "kirici") return "Kırıcı Duruş";
      const sd = this.data.boss.sudden_death_turn;
      if (sd !== null && this.turn >= sd) return "Tükeniş";
      return null;
    }
    _can_act(c) {
      if (c.status === "donmus") {
        this.say(`${c.name} donmuş, hareket edemiyor!`);
        this._clear_status(c);
        c.donmus_immune = 2;
        return false;
      }
      if (c.status === "sersem" && this.rng.random() < 0.3) { this.say(`${c.name} sersem, hareket edemedi!`); return false; }
      if (c.status === "kafa" && this.rng.random() < 1 / 3) {
        const atk = c.atk * stageMultiplier(c.stages.atk);
        const dfn = c.def_ * stageMultiplier(c.stages.def);
        const dmg = Math.max(1, pyInt(DAMAGE_SCALE * 40 * atk / dfn));
        this.say(`${c.name} kafası karıştı, kendine vurdu! (-${dmg})`);
        this._apply_damage(c, dmg, null);
        return false;
      }
      return true;
    }
    _use_move(side, user, target, move, intent) {
      this.say(`${user.name} → ${move.name}!`);
      this.ev({ k: "use", side, move: move.id, line: this.log.length - 1 });
      if (move.category === "koruma" && side === "player" && this._breaker() !== null) {
        user.protect_streak = 0;
        this.say(`${this._breaker()} korumayı kırdı!`);
        return;
      }
      if (move.category === "koruma") {
        const chance = 0.5 ** user.protect_streak;
        if (this.rng.random() < chance) {
          user.protecting = true;
          user.protect_streak += 1;
          let e;
          if ((e = move.effect("thorns"))) user.thorns = e.fraction;
          if ((e = move.effect("reflect"))) user.reflect = e.fraction;
          this.say(`${user.name} kendini koruyor.`);
          this.ev({ k: "protect", side });
          this._apply_self_effects(side, user, move);
        } else {
          user.protect_streak = 0;
          this.say("Ama koruma başarısız oldu!");
        }
        return;
      }
      user.protect_streak = 0;
      if (move.has("focus") && user.hit_this_turn) { this.say(`${user.name} odağını kaybetti!`); return; }
      if (move.has("ambush") && !(intent.category === "saldiri" || intent.category === "agir")) {
        this.say("Pusu boşa çıktı, boss saldırmıyordu!");
        return;
      }
      let landed = true;
      if (move.is_damaging) {
        landed = this._attack(side, user, target, move);
        if (this.over) return;
      } else if (move.effects.length && this._foe_targeted(move) && target.protecting && !move.has("pierce_protect")) {
        this.say(`${target.name} korundu!`);
        landed = false;
      }
      this._apply_self_effects(side, user, move);
      if (landed && !target.fainted) this._apply_foe_effects(side, user, target, move);
    }
    _foe_targeted(move) {
      for (const e of move.effects) {
        if (e.kind === "status" || e.kind === "mark" || e.kind === "clear_foe_boosts" || (e.kind === "stage" && e.target === "foe")) return true;
      }
      return false;
    }
    _attack(side, user, target, move) {
      const mtype = resolveMoveType(user, move);
      let dmg, reaction, e;
      if (move.has("counter")) {
        if (user.damage_taken_this_turn <= 0) { this.say("Ama karşılık verecek bir saldırı yoktu!"); return false; }
        dmg = pyInt(user.damage_taken_this_turn * move.effect("counter").multiplier);
        reaction = null;
      } else {
        const eff = this.data.type_multiplier(mtype, target.type);
        if (eff === 0) { this.say(`${target.name} etkilenmedi!`); this.ev({ k: "immune", target: target.is_boss ? "boss" : "hero" }); return false; }
        let extra = 1.0;
        if (side === "boss" && this.stance === "gozcu" && 0 < eff && eff < 1) { extra /= eff; this.say("Gözcü Duruşu direnci okudu!"); }
        if ((e = move.effect("punish_switch")) && side === "boss" && this.player_switched_this_turn) {
          extra *= e.multiplier;
          this.say("Tahmin tuttu! Gelen karaktere vurdu!");
        }
        const crit = !(target.passive === "zirh") && this.rng.random() < CRIT_CHANCE;
        const roll = this.rng.uniform(0.9, 1.0);
        reaction = findReaction(mtype, target);
        dmg = computeDamage(this.data, user, target, move, { crit, roll, extra_mult: extra });
        if (crit) this.say("Kritik vuruş!");
        if (eff >= 2) this.say("Süper etkili!");
        else if (eff < 1) this.say("Pek etkili değil...");
        this.ev({ k: "eff", eff, crit, target: target.is_boss ? "boss" : "hero" });
        if (user.charged && mtype === "simsek") user.charged = false;
      }
      if (target.protecting && (e = move.effect("pierce_protect"))) {
        dmg = Math.max(1, pyInt(dmg * (e.fraction ?? 1.0)));
        this.say("Delici! Koruma kısmen aşıldı.");
      } else if (target.protecting) {
        if (user.passive === "sizma") {
          dmg = Math.max(1, Math.floor(dmg / 2));
          this.say("Sızma! Koruma yarı yarıya delindi.");
        } else {
          this.say(`${target.name} korundu!`);
          this.ev({ k: "blocked", target: target.is_boss ? "boss" : "hero" });
          if (target.reflect) {
            const back = Math.max(1, pyInt(dmg * target.reflect));
            this.say(`Ayna Zırh hasarı yansıttı! (-${back})`);
            this._apply_damage(user, back, null);
          }
          if (target.thorns) {
            const scale = user.is_boss ? BOSS_DOT_MULT : 1.0;
            const back = Math.max(1, pyInt(user.max_hp * target.thorns * scale));
            this.say(`Dikenler batıyor! (-${back})`);
            this._apply_damage(user, back, null);
          }
          return false;
        }
      }
      const dealt = this._apply_damage(target, dmg, user, true, mtype);
      if ((e = move.effect("drain")) && dealt > 0) this._heal(side, user, pyInt(dealt * e.fraction) / user.max_hp);
      if (reaction && !target.fainted) this._apply_reaction(reaction, target);
      if (user.passive === "statik" && move.category === "hizli" && !target.fainted && this.rng.random() < 0.2) {
        this._try_status(target, "sersem", user);
      }
      if (move.has("recharge")) user.must_recharge = true;
      return true;
    }
    _apply_damage(target, dmg, attacker, announce = false, mtype = null) {
      const saved = target.passive === "saglam_zemin" && target.hp === target.max_hp && dmg >= target.hp;
      if (saved) dmg = target.hp - 1;
      target.hp -= dmg;
      this.ev({ k: "dmg", target: target.is_boss ? "boss" : "hero", who: target.id, dmg, hit: attacker !== null, mtype, hp: Math.max(target.hp, 0) });
      if (announce) this.say(`${target.name} ${dmg} hasar aldı. (${Math.max(target.hp, 0)}/${target.max_hp})`);
      if (saved) this.say(`${target.name} Sağlam Zemin ile ayakta kaldı!`);
      if (attacker !== null) {
        target.damage_taken_this_turn += dmg;
        target.hit_this_turn = true;
        if (target.passive === "ofke" && dmg > 0 && target.ofke_gained < 2 && !target.fainted) {
          target.ofke_gained += 1;
          target.change_stage("atk", 1);
          this.say(`${target.name} öfkeleniyor! ATK +1`);
        }
      }
      if (target.fainted) {
        target.hp = 0;
        this.say(`${target.name} bayıldı!`);
        this.ev({ k: "faint", target: target.is_boss ? "boss" : "hero", who: target.id });
      }
      this._check_faints();
      return dmg;
    }
    _apply_reaction(reaction, target) {
      this.say(`Reaksiyon: ${REACTION_NAMES[reaction]}!`);
      this.ev({ k: "reaction", name: REACTION_NAMES[reaction] });
      if (reaction === "elektrosok") {
        delete target.marks.islak;
        if (this.rng.random() < 0.3) this._try_status(target, "sersem", null);
      } else if (reaction === "donma") {
        delete target.marks.islak;
        this._try_status(target, "donmus", null);
      } else if (reaction === "buhar") {
        delete target.marks.islak;
      } else if (reaction === "alev_firtinasi") {
        target.status_turns += 2;
        target.burn_boost = true;
      } else if (reaction === "orman_yangini") {
        delete target.marks.kok;
      } else if (reaction === "zehirli_duman") {
        target.poison_counter += 2;
      } else if (reaction === "tutulma") {
        delete target.marks.golge;
        for (const s of ["atk", "def", "spd"]) if (target.stages[s] > 0) target.stages[s] = 0;
      }
    }
    _apply_self_effects(side, user, move) {
      for (const e of move.effects) {
        const k = e.kind;
        if (k === "stage" && e.target === "self" && side === "player" && e.delta > 0 && this.stance === "yansitma") {
          if (this.boss.change_stage(e.stat, e.delta)) {
            this.say(`Yansıtma Duruşu! ${this.boss.name} güçlendirmeyi aldı: ${e.stat.toUpperCase()} ${signed(e.delta)}`);
          } else {
            this.say("Yansıtma Duruşu güçlendirmeyi boşa çıkardı!");
          }
          this.ev({ k: "stance_proc", stance: "yansitma" });
        } else if (k === "stage" && e.target === "self") {
          if (user.change_stage(e.stat, e.delta)) this.say(`${user.name} ${e.stat.toUpperCase()} ${signed(e.delta)}`);
        } else if (k === "heal") {
          this._heal(side, user, e.fraction);
        } else if (k === "cleanse") {
          if (user.status || Object.keys(user.marks).length) {
            this._clear_status(user);
            user.marks = {};
            this.say(`${user.name} arındı.`);
          }
        } else if (k === "clear_own_drops") {
          if (Object.values(user.stages).some((v) => v < 0)) {
            for (const st of ["atk", "def", "spd"]) if (user.stages[st] < 0) user.stages[st] = 0;
            this.say(`${user.name} zayıflatmalardan kurtuldu.`);
          }
        } else if (k === "charge") {
          user.charged = true;
          this.say(`${user.name} şarj oluyor!`);
        } else if (k === "tailwind" && side === "player") {
          this.tailwind = e.turns;
          this.say("Kuyruk rüzgarı esiyor! Takımın hızı arttı.");
        } else if (k === "gain_energy") {
          if (side === "player") this.player_energy = Math.min(PLAYER_MAX_ENERGY, this.player_energy + e.amount);
          else this.boss_energy = Math.min(this.data.boss.max_energy, this.boss_energy + e.amount);
          this.say(`${user.name} dinleniyor. +${e.amount} enerji`);
        } else if (k === "heal_block" && side === "boss") {
          this.player_heal_block = e.turns;
          this.say(`Takımın ${e.turns} tur iyileşemez!`);
        } else if (k === "spikes" && side === "boss") {
          this.spikes = e.turns;
          this.say("Sahaya dikenler serpildi!");
        } else if (k === "stance" && side === "boss") {
          this.stance = e.stance; this.stance_turns = e.turns;
          this.ev({ k: "stance", stance: e.stance });
          this.say(`${user.name} ${STANCE_NAMES[e.stance]} Duruşu'na geçti.`);
        }
      }
    }
    _apply_foe_effects(side, user, target, move) {
      for (const e of move.effects) {
        const k = e.kind;
        if (k === "status") {
          if (this.rng.random() < e.chance) this._try_status(target, e.status, user);
        } else if (k === "mark") {
          this._apply_mark(target, e.mark);
        } else if (k === "stage" && e.target === "foe") {
          if (this.rng.random() >= (e.chance ?? 1.0)) continue;
          if (target.is_boss && e.delta < 0 && this.stance === "irade" && (e.stat === "atk" || e.stat === "spd")) {
            this.say("İrade Duruşu! Zayıflatma işlemedi.");
            this.ev({ k: "stance_proc", stance: "irade" });
            continue;
          }
          if (target.change_stage(e.stat, e.delta)) this.say(`${target.name} ${e.stat.toUpperCase()} ${signed(e.delta)}`);
        } else if (k === "clear_foe_boosts") {
          if (Object.values(target.stages).some((v) => v > 0)) {
            for (const s of ["atk", "def", "spd"]) if (target.stages[s] > 0) target.stages[s] = 0;
            this.say(`${target.name} güçlendirmeleri silindi!`);
          }
        }
      }
    }
    _apply_mark(target, mark) {
      // delete first so the key moves to the end, as a re-assigned Python dict key does not;
      // order is never read, so plain assignment matches Python
      target.marks[mark] = MARK_TURNS + (mark === "islak" ? 1 : 0);
      const names = { islak: "Islak", kok: "Kök", golge: "Gölge" };
      this.say(`${target.name}: ${names[mark]}`);
    }
    _try_status(target, status, source) {
      if (target.fainted || target.status !== null) return false;
      if (status === "donmus" && target.donmus_immune) return false;
      if (target.is_boss && this.stance === "irade" && IRADE_BLOCKS.includes(status)) {
        this.say(`İrade Duruşu! ${target.name} ${STATUS_NAMES[status]} etkisine kapalı.`);
        this.ev({ k: "stance_proc", stance: "irade" });
        return false;
      }
      if (target.is_boss) {
        if (status === "donmus") {
          target.change_stage("spd", -2);
          this.say(`${target.name} donmadı ama yavaşladı! SPD -2`);
          return true;
        }
        const taken = target.status_resist[status] ?? 0;
        if (this.rng.random() < Math.min(BOSS_RESIST_CAP, BOSS_RESIST_STEP * taken)) {
          this.say(`${target.name} ${STATUS_NAMES[status]} etkisine direndi!`);
          return false;
        }
        target.status_resist[status] = taken + 1;
      }
      if (target.passive === "ejder_kani" && this.rng.random() < 0.5) {
        this.say(`${target.name} Ejder Kanı ile direndi!`);
        return false;
      }
      target.status = status;
      target.status_turns = status === "kafa" ? this.rng.randint(2, 4) : (STATUS_TURNS[status] ?? 1);
      if (status === "zehir") {
        target.poison_counter = 1;
        target.poison_blocks_heal = source !== null && source.passive === "bulasici";
      }
      this.say(`${target.name}: ${STATUS_NAMES[status]}!`);
      this.ev({ k: "status", target: target.is_boss ? "boss" : "hero", status });
      return true;
    }
    _clear_status(c) {
      c.status = null; c.status_turns = 0; c.poison_counter = 0; c.poison_blocks_heal = false; c.burn_boost = false;
    }
    _heal(side, c, fraction) {
      if (c.fainted) return 0;
      if (side === "player" && this.player_heal_block) { this.say("İyileşme engellendi!"); return 0; }
      if (side === "player" && this._breaker() !== null) {
        this.say(`${this._breaker()} iyileşmeyi engelledi!`);
        if (this.stance === "kirici") {
          const stolen = Math.min(this.boss.max_hp - this.boss.hp, pyInt(c.max_hp * fraction));
          if (stolen > 0) {
            this.boss.hp += stolen;
            this.say(`${this.boss.name} çalınan şifayla ${stolen} iyileşti.`);
            this.ev({ k: "heal", target: "boss", amount: stolen, hp: this.boss.hp });
          }
          this.ev({ k: "stance_proc", stance: "kirici" });
        }
        return 0;
      }
      if (c.poison_blocks_heal && c.status === "zehir") { this.say("Zehir iyileşmeyi engelliyor!"); return 0; }
      const amount = Math.min(c.max_hp - c.hp, pyInt(c.max_hp * fraction));
      if (amount > 0) {
        c.hp += amount;
        this.say(`${c.name} ${amount} iyileşti.`);
        this.ev({ k: "heal", target: c.is_boss ? "boss" : "hero", who: c.id, amount, hp: c.hp });
      }
      return amount;
    }
    _switch_in(index, voluntary) {
      const old = this.active_hero;
      const bless = voluntary && old.passive === "kutsanma" && !old.fainted;
      old.reset_stages();
      old.charged = false;
      old.protect_streak = 0;
      if (old.status === "zehir") old.poison_counter = 1;
      this.active = index;
      const nw = this.active_hero;
      nw.switched_in_this_turn = true;
      this.player_switched_this_turn = this.player_switched_this_turn || voluntary;
      this.say(`Geri gel ${old.name}! Sahaya çık ${nw.name}!`);
      this.ev({ k: "switch", from: old.id, to: nw.id });
      if (this.spikes) {
        const dmg = Math.max(1, pyInt(nw.max_hp * SPIKES_FRACTION));
        this.say(`${nw.name} dikenlere bastı! (-${dmg})`);
        this._apply_damage(nw, dmg, null);
        if (nw.fainted) return;
      }
      if (voluntary && this.stance === "gozcu") {
        const dmg = Math.max(1, pyInt(nw.max_hp * GOZCU_FRACTION));
        this.say(`Gözcü Duruşu! ${nw.name} sahaya girerken vuruldu! (-${dmg})`);
        this.ev({ k: "stance_proc", stance: "gozcu" });
        this._apply_damage(nw, dmg, null);
        if (nw.fainted) return;
      }
      if (bless) this._heal("player", nw, 0.10);
      if (nw.passive === "ruzgarla_gelen" && nw.change_stage("spd", 1)) this.say(`${nw.name} rüzgarla geldi! SPD +1`);
    }
    _shell_change(newType) {
      const spec = this.data.boss;
      this.boss_energy -= spec.shell_energy;
      this.boss.type = newType;
      this.boss.reset_stages();
      this.shell_cooldown = spec.shell_cooldown + 1;
      this.say(`${this.boss.name} kabuğunu değiştirdi! Yeni tür: ${this.data.type_names[newType]}`);
      this.ev({ k: "shell", type: newType });
    }
    _end_of_turn() {
      for (const c of [this.active_hero, this.boss]) {
        if (c.fainted) continue;
        const side = c.is_boss ? "boss" : "player";
        const dot = c.is_boss ? BOSS_DOT_MULT : 1.0;
        if (c.status === "yanik") {
          const frac = c.burn_boost ? 0.12 : 0.06;
          const dmg = Math.max(1, pyInt(c.max_hp * frac * dot));
          this.say(`${c.name} yanıyor! (-${dmg})`);
          this._apply_damage(c, dmg, null);
        } else if (c.status === "zehir") {
          const dmg = Math.max(1, pyInt(c.max_hp * 0.04 * c.poison_counter * dot));
          c.poison_counter += 1;
          this.say(`${c.name} zehirden etkilendi! (-${dmg})`);
          this._apply_damage(c, dmg, null);
        }
        if (this.over) return;
        if (c.passive === "fotosentez" && !c.fainted) this._heal(side, c, 0.04);
        if (c.status && c.status !== "donmus") {
          c.status_turns -= 1;
          if (c.status_turns <= 0) {
            this.say(`${c.name} artık ${STATUS_NAMES[c.status]} değil.`);
            this._clear_status(c);
          }
        }
        for (const m of Object.keys(c.marks)) {
          c.marks[m] -= 1;
          if (c.marks[m] <= 0) delete c.marks[m];
        }
        if (c.donmus_immune) c.donmus_immune -= 1;
      }
      this.player_energy = Math.min(PLAYER_MAX_ENERGY, this.player_energy + ENERGY_REGEN);
      this.boss_energy = Math.min(this.data.boss.max_energy, this.boss_energy + BOSS_ENERGY_REGEN);
      for (const attr of ["shell_cooldown", "tailwind", "player_heal_block", "spikes"]) if (this[attr]) this[attr] -= 1;
      if (this.stance_turns) {
        this.stance_turns -= 1;
        if (!this.stance_turns) {
          this.say(`${STANCE_NAMES[this.stance]} Duruşu sona erdi.`);
          this.stance = null;
        }
      }
      this._update_phase();
      this._check_faints();
    }
    _update_phase() {
      const ratio = this.boss.hp_ratio;
      let phase;
      for (const [p, above] of this.data.boss.phases) { phase = p; if (ratio > above) break; }
      if (phase > this.phase) {
        this.phase = phase;
        this.say(`=== ${this.boss.name} Faz ${phase}'e geçti! ===`);
        this.ev({ k: "phase", phase });
      }
    }
    _check_faints() {
      if (this.winner) return;
      if (this.boss.fainted) { this.winner = "player"; this.say("Boss yenildi! Kazandın!"); return; }
      if (this.team.every((h) => h.fainted)) { this.winner = "boss"; this.say("Takımın tamamen düştü. Boss kazandı."); return; }
      if (this.active_hero.fainted) this.awaiting_replacement = true;
    }
  }

  // ---- scripted bosses (policies.py) -----------------------------------------------
  function expected(b, user, target, moveId) {
    const move = b.data.moves[moveId];
    if (!move.is_damaging || move.has("counter")) return 0;
    return computeDamage(b.data, user, target, move, { roll: 0.95 });
  }
  const argmaxBy = (arr, f) => { let best = null, bv = -Infinity; for (const x of arr) { const v = f(x); if (v > bv) { bv = v; best = x; } } return best; };

  class GreedyBoss {
    choose(b, legal) {
      const boss = b.boss, hero = b.active_hero, data = b.data;
      const shells = legal.filter((a) => a.t === "shell");
      if (shells.length) {
        const matchup = (t) => data.type_multiplier(t, hero.type) - data.type_multiplier(hero.type, t);
        const best = argmaxBy(shells, (a) => matchup(a.type));
        if (matchup(best.type) > matchup(boss.type) + 0.5) return best;
      }
      const moves = legal.filter((a) => a.t === "move");
      return argmaxBy(moves, (a) => expected(b, boss, hero, a.id));
    }
  }
  class RandomPolicy { choose(b, legal) { return b.rng.choice(legal); } }

  const api = { PyRandom, loadData, withBoss, Battle, Combatant, A, inList, computeDamage, stageMultiplier,
    decisionContext, GreedyBoss, RandomPolicy, STATUS_NAMES, STANCE_NAMES, REACTION_NAMES, expected };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Engine = api;
})(typeof window !== "undefined" ? window : globalThis);
