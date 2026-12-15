/* Browser front end: team select, battle screen, animations. Rules live in engine.js,
 * the boss's brain in brain.js. */
{
  const { Battle, loadData, GreedyBoss, A } = window.Engine;
  const { Policy } = window.Brain;
  const { hero: heroSvg, boss: bossSvg, TYPE_COLORS } = window.Sprites;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, matchMedia("(prefers-reduced-motion: reduce)").matches ? Math.min(ms, 60) : ms));

  const ARCH = {
    supurucu: ["Süpürücü", "güç toplayıp sert vurur", "Yansıtma"],
    duvar: ["Duvar", "korunur, iyileşir, zehirler", "Kırıcı"],
    pivot: ["Pivot", "karakter değiştirip tür avantajı arar", "duruşsuz ağır vuruş"],
    kontrol: ["Kontrol", "sersemletir, korkutur, zayıflatır", "İrade"],
  };
  const CAT = { hafif: "Hafif", normal: "Normal", hizli: "Hızlı, önce vurur", agir: "Ağır", destek: "Destek", kontrol: "Kontrol", koruma: "Koruma, önce" };
  const STAT = { atk: "ATK", def: "DEF", spd: "SPD" };
  const STATUS = window.Engine.STATUS_NAMES;
  const MARK = { islak: "Islak", kok: "Kök", golge: "Gölge" };
  const INTENT = {
    saldiri: ["Saldırıya hazırlanıyor", "Normal bir vuruş geliyor."],
    agir: ["AĞIR bir saldırı için güç topluyor", "Korunmanın tam zamanı."],
    destek: ["Kendine odaklanıyor", "Destek: bir duruş olabilir, hangisi olduğunu söylemez."],
    kontrol: ["Bir şeyler planlıyor", "Kontrol hamlesi."],
    kabuk: ["Kabuğu çatlıyor", ""],
  };

  const { LEVELS } = window.Levels;
  let data, policy = null, picked = [], focus = null, b = null, busy = false, shownHero = null, lastTeam = null;
  let lv = null, lvIndex = 0, seenTips = new Set();
  let progress = 0;
  try { progress = Math.min(LEVELS.length - 1, +(localStorage.getItem("yanki-progress") || 0)); } catch {}
  const tc = (t) => TYPE_COLORS[t] || ["#e9e3d3", "#bdb5a2"];
  const chip = (t) => `<span class="chip" style="--type:${tc(t)[0]}">${esc(data.type_names[t] || "Türsüz")}</span>`;

  function describeMove(m) {
    const out = [];
    if (m.has("counter")) out.push(`aldığın hasarın ${m.effect("counter").multiplier} katını geri vurur`);
    else if (m.power > 0) out.push(`güç ${m.power}`);
    for (const e of m.effects) {
      const ch = e.chance !== undefined && e.chance < 1 ? ` (%${Math.round(e.chance * 100)})` : "";
      if (e.kind === "status") out.push(`${STATUS[e.status]}${ch}`);
      else if (e.kind === "mark") out.push(`${MARK[e.mark]} bırakır`);
      else if (e.kind === "stage") out.push(`${e.target === "self" ? "" : "rakip "}${STAT[e.stat]} ${e.delta > 0 ? "+" : "−"}${Math.abs(e.delta)}${ch}`);
      else if (e.kind === "heal") out.push(`%${Math.round(e.fraction * 100)} iyileşir`);
      else if (e.kind === "cleanse") out.push("durumunu temizler");
      else if (e.kind === "thorns") out.push("vurana diken batar");
      else if (e.kind === "reflect") out.push("hasarın %30'unu yansıtır");
      else if (e.kind === "charge") out.push("sonraki Şimşek ×2");
      else if (e.kind === "tailwind") out.push(`${e.turns} tur takım SPD +1`);
      else if (e.kind === "drain") out.push("verdiğinin yarısı kadar iyileşir");
      else if (e.kind === "focus") out.push("vurulursan boşa gider");
      else if (e.kind === "ignore_def_boost") out.push("DEF artışını yok sayar");
      else if (e.kind === "ambush") out.push("boss saldırmıyorsa boşa gider");
      else if (e.kind === "recharge") out.push("sonraki tur dinlenirsin");
      else if (e.kind === "gain_energy") out.push(`+${e.amount} enerji`);
    }
    return out.join(", ");
  }

  // ---------------------------------------------------------------- loading
  async function fetchJson(url, label) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${label} yüklenemedi (${res.status})`);
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      $("loadNote").textContent = `${label} yükleniyor… ${(got / 1024).toFixed(0)} kB`;
    }
    const all = new Uint8Array(got);
    let o = 0;
    for (const c of chunks) { all.set(c, o); o += c.length; }
    return JSON.parse(new TextDecoder().decode(all));
  }

  async function boot() {
    $("titleBoss").innerHTML = `<svg class="sprite" viewBox="0 0 260 200"><g class="waves">${[40, 70, 100, 130].map((r) => `<circle cx="130" cy="96" r="${r}" stroke-width="2"/>`).join("")}</g></svg>` + bossSvg("psisik", "yansitma");
    try {
      data = loadData(await fetchJson("game_data.json", "Oyun verisi"));
      window.Guide.init(data, () => ({
        battle: $("battle").classList.contains("hidden") ? null : b,
        type: lv ? data.species[focus || picked[0] || pool()[0]].type : data.types[0],
      }));
      renderLevels();
      const spec = await fetchJson("boss_policy.json", "Yankı'nın beyni");
      policy = new Policy(spec);
      $("loadNote").textContent = `Yankı'nın beyni hazır (${spec.label || spec.source}).`;
    } catch (e) {
      $("loadNote").textContent = `Yüklenemedi: ${e.message}. Sayfayı yenilemeyi dene.`;
    }
    if (data) { renderLevels(); if (lv?.final) renderSetup(); }
  }

  // ---------------------------------------------------------------- levels + setup
  function renderLevels() {
    $("levels").innerHTML = LEVELS.map((L, i) => {
      const done = i < progress, open = i <= progress;
      return `<button class="lv ${L.final ? "final" : ""}" id="lv-${i}" ${open ? "" : "disabled"} aria-current="${lv === L}">
        <span class="st">${L.final ? "Final" : `Bölüm ${i + 1}`}${done ? " · tamamlandı" : open ? "" : " · kilitli"}</span>
        <b>${esc(L.title)}</b><small>${esc(L.short)}</small></button>`;
    }).join("");
  }
  $("levels").addEventListener("click", (e) => {
    const c = e.target.closest(".lv");
    if (!c || c.disabled) return;
    openLevel(+c.id.slice(3));
  });
  function openLevel(i) {
    lvIndex = i; lv = LEVELS[i];
    picked = lv.team ? lv.team.slice() : [];
    if (lv.free) { try { const s = JSON.parse(localStorage.getItem("yanki-team") || "null"); if (Array.isArray(s) && s.every((x) => data.species[x])) picked = s.slice(0, 3); } catch {} }
    focus = null;
    $("lvTitle").textContent = `${lv.final ? "Final" : `Bölüm ${i + 1}`}: ${lv.title}`;
    $("lvBrief").textContent = lv.brief;
    $("setup").classList.remove("hidden");
    renderLevels();
    renderSetup();
    $("lvTitle").tabIndex = -1;
    $("lvTitle").focus({ preventScroll: true });
    $("setup").scrollIntoView({ block: "start" });
  }
  $("backLv").addEventListener("click", () => { $("setup").classList.add("hidden"); lv = null; renderLevels(); });
  function pool() { return lv.team || lv.choose || data.speciesIds; }
  function need() { return lv.team ? lv.team.length : lv.choose ? 1 : 3; }
  function renderSetup() {
    const fixed = !!lv.team;
    $("pickTitle").textContent = fixed ? "Takımın bu bölümde hazır" : lv.choose ? "Bir karakter seç" : "Takımını kur: 3 karakter seç";
    $("roster").innerHTML = fixed ? "" : pool().map((id) => {
      const s = data.species[id];
      return `<button class="card" id="c-${id}" data-id="${id}" aria-pressed="${picked.includes(id)}">${heroSvg(s.type)}<b>${esc(s.name)}</b>${chip(s.type)}<small>${esc(s.role)}</small></button>`;
    }).join("");
    const n = need();
    $("picked").innerHTML = Array.from({ length: n }, (_, i) => `<div class="slot">${picked[i] ? heroSvg(data.species[picked[i]].type) : ""}</div>`).join("") +
      `<span style="color:var(--mute)">${picked.length ? picked.map((p) => esc(data.species[p].name)).join(", ") : `${n} seçim bekleniyor`}${n > 1 ? ". İlk sıradaki sahaya ilk çıkar." : ""}</span>`;
    renderDetail(focus || picked[picked.length - 1] || pool()[0]);
    $("start").disabled = picked.length !== n || (lv.final && !policy);
    $("start").textContent = lv.final && !policy ? "Yankı'nın beyni yükleniyor…" : "Dövüşe başla";
  }
  function renderDetail(id) {
    const s = data.species[id];
    const passive = data.passives[s.passive] || "";
    $("detail").innerHTML = `${heroSvg(s.type)}<div><h3 style="font-size:20px">${esc(s.name)} ${chip(s.type)}</h3>
      <div class="stats"><span>HP ${s.hp}</span><span>ATK ${s.atk}</span><span>DEF ${s.def_}</span><span>SPD ${s.spd}</span><span>${esc(s.role)}</span></div>
      <p style="margin:6px 0 0">${esc(passive)}</p>
      <ul>${s.moves.map((m) => { const mv = data.moves[m]; return `<li><b style="color:var(--ink)">${esc(mv.name)}</b>: ${esc(CAT[mv.category])}, ${mv.energy} EN${describeMove(mv) ? ", " + esc(describeMove(mv)) : ""}</li>`; }).join("")}</ul></div>`;
  }
  $("roster").addEventListener("click", (e) => {
    const c = e.target.closest(".card");
    if (!c) return;
    const id = c.dataset.id, n = need();
    focus = id;
    if (picked.includes(id)) picked = picked.filter((x) => x !== id);
    else if (n === 1) picked = [id];
    else if (picked.length < n) picked.push(id);
    renderSetup();
    $(`c-${id}`).focus({ preventScroll: true });
  });
  $("start").addEventListener("click", () => startBattle(picked.slice()));
  $("quit").addEventListener("click", () => { if (busy) return; $("battle").classList.add("hidden"); $("select").classList.remove("hidden"); renderLevels(); if (lv) renderSetup(); });

  // ---------------------------------------------------------------- battle
  function setBusy(value) {
    busy = value;
    $("battleGuide").disabled = $("quit").disabled = value;
  }

  function startBattle(team) {
    if (lv.free) { try { localStorage.setItem("yanki-team", JSON.stringify(team)); } catch {} }
    lastTeam = team;
    seenTips = new Set();
    const d = lv.final ? data : window.Engine.withBoss(data, { boss: lv.boss, moves: lv.moves });
    b = new Battle(team, { data: d, boss_policy: lv.policy === "rl" ? policy : lv.policy() });
    if (lv.bossType) b.boss.type = lv.bossType;
    $("select").classList.add("hidden");
    $("battle").classList.remove("hidden");
    $("end").classList.add("hidden");
    $("log").innerHTML = "";
    $("bossArt").classList.remove("faint");
    $("stars").innerHTML = Array.from({ length: 40 }, () => `<circle cx="${Math.random() * 100}" cy="${Math.random() * 30}" r="${Math.random() * .25 + .08}" fill="#f2ecdf"/>`).join("");
    shownHero = null;
    $("meta").textContent = `${lv.final ? "Final" : `Bölüm ${lvIndex + 1}`}: ${lv.title}`;
    addLog([lv.bossType ? `${b.boss.name} ${data.type_names[b.boss.type]} türünde.` : `${b.boss.name} takımına bakıp ${data.type_names[b.boss.type]} kabuğunu seçti.`], true);
    nextTurn();
    $("turnTitle").tabIndex = -1;
    $("turnTitle").focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }

  function nextTurn() {
    if (b.over) return showEnd();
    b.begin_turn();
    $("narr").textContent = "Hamleni seç.";
    renderAll();
    setBusy(false);
  }

  function renderAll() {
    renderBoss(); renderHero(); renderIntent(); renderActions(); renderRead(); renderCoach();
    $("turnTitle").textContent = `Tur ${b.turn} · Faz ${b.phase}`;
  }
  function hpBar(c, ticks = []) {
    const r = c.hp_ratio, cls = r <= .25 ? "crit" : r <= .5 ? "low" : "";
    return `<div class="bar ${cls}" data-max="${c.max_hp}"><i style="width:${(r * 100).toFixed(1)}%"></i>${ticks.map((t) => `<span class="tick" style="left:${t * 100}%"></span>`).join("")}</div>`;
  }
  function tags(c) {
    const t = [];
    if (c.status) t.push(`<span class="bad">${STATUS[c.status]}${c.status !== "donmus" ? " " + c.status_turns : ""}</span>`);
    for (const [m, n] of Object.entries(c.marks)) t.push(`<span>${MARK[m]} ${n}</span>`);
    for (const s of ["atk", "def", "spd"]) if (c.stages[s]) t.push(`<span class="${c.stages[s] > 0 ? "good" : "bad"}">${STAT[s]} ${c.stages[s] > 0 ? "+" : ""}${c.stages[s]}</span>`);
    return t.join("");
  }
  function renderBoss() {
    const c = b.boss;
    $("bossArt").innerHTML = bossSvg(c.type, b.stance);
    const st = b.stance ? `<span class="good">${window.Engine.STANCE_NAMES[b.stance]} Duruşu ${b.stance_turns}</span>` : "";
    const ticks = b.data.boss.phases.map((p) => p[1]).filter((x) => x > 0);
    $("bossHud").innerHTML = `<div class="row"><b>${esc(c.name)}</b>${chip(c.type)}</div>${hpBar(c, ticks)}
      <div class="row"><span>${c.hp}/${c.max_hp}</span><div class="pips">${Array.from({ length: b.data.boss.max_energy }, (_, i) => `<span class="${i < b.boss_energy ? "on" : ""}"></span>`).join("")}</div></div>
      <div class="tags">${st}${tags(c)}${b.shell_cooldown ? `<span>Kabuk ${b.shell_cooldown}</span>` : ""}</div>`;
  }
  function renderHero() {
    const h = b.active_hero;
    if (shownHero !== h.id) { $("heroArt").innerHTML = heroSvg(h.type, { flip: true }); shownHero = h.id; }
    $("heroArt").classList.toggle("faint", h.fainted);
    const tw = b.tailwind ? `<span class="good">Kuyruk rüzgarı ${b.tailwind}</span>` : "";
    $("heroHud").innerHTML = `<div class="row"><b>${esc(h.name)}</b>${chip(h.type)}</div>${hpBar(h)}
      <div class="row"><span>${Math.max(h.hp, 0)}/${h.max_hp}</span><div class="pips">${Array.from({ length: 10 }, (_, i) => `<span class="${i < b.player_energy ? "on" : ""}"></span>`).join("")}</div></div>
      <div class="tags">${tw}${tags(h)}</div>`;
  }
  function renderIntent() {
    const el = $("intent");
    if (!b.intent || b.over) { el.classList.add("hidden"); return; }
    el.classList.remove("hidden");
    const i = b.intent, [t, sub] = INTENT[i.category] || [i.category, ""];
    let extra = sub;
    if (i.category === "kabuk") extra = `Yeni tür: ${data.type_names[i.move_type]}`;
    else if (i.move_type) extra += ` Öngörü: ${data.type_names[i.move_type]} türü.`;
    el.className = "intent" + (i.category === "agir" ? " agir" : "");
    el.innerHTML = `${esc(t)}<small>${esc(extra)}</small>`;
  }
  function effLabel(m) {
    if (m.power <= 0 || m.type === "none") return "";
    const x = data.type_multiplier(m.type, b.boss.type);
    return { 0: "Bağışık ×0", 0.5: "Zayıf ×0,5", 2: "Güçlü ×2" }[x] || "";
  }
  function renderActions() {
    const el = $("actions");
    if (b.over) { el.innerHTML = ""; return; }
    if (b.awaiting_replacement) {
      el.innerHTML = `<h3>${esc(b.active_hero.name)} bayıldı. Kimi gönderiyorsun?</h3><div class="swaps">${b.replacement_options().map((i) => swapBtn(i, `r-${i}`)).join("")}</div>`;
      return;
    }
    const legal = b.player_legal_actions(), keys = new Set(legal.map(A.key)), h = b.active_hero;
    if (keys.has("r")) {
      el.innerHTML = `<h3>${esc(h.name)} Kıyamet'ten sonra toparlanmak zorunda.</h3><button class="go" id="act-r">Toparlan</button>`;
      return;
    }
    const moves = keys.has("m:dinlen") ? ["dinlen"] : h.moves;
    el.innerHTML = `<h3>${esc(h.name)} ne yapsın? Enerjin ${b.player_energy}.</h3><div class="moves">${moves.map((id) => {
      const m = data.moves[id], ok = keys.has("m:" + id), ef = effLabel(m);
      return `<button class="mv" id="m-${id}" ${ok ? "" : "disabled"} style="--type:${tc(m.type)[0]}">
        ${ef ? `<span class="ef">${ef}</span>` : ""}<span class="nm">${esc(m.name)}</span><span class="ds">${data.type_names[m.type] ? esc(data.type_names[m.type]) + " · " : ""}${esc(CAT[m.category])} · ${m.energy} enerji${describeMove(m) ? " · " + esc(describeMove(m)) : ""}</span></button>`;
    }).join("")}</div><div class="swaps">${b.team.map((x, i) => i === b.active ? "" : swapBtn(i, `s-${i}`, !keys.has("s:" + i))).join("")}</div>`;
  }
  function swapBtn(i, id, disabled = false) {
    const x = b.team[i];
    return `<button class="sw" id="${id}" ${disabled || x.fainted ? "disabled" : ""}>${heroSvg(x.type)}<span><b>${esc(x.name)}</b><small>${x.fainted ? "bayıldı" : `${x.hp}/${x.max_hp} HP · ${esc(data.type_names[x.type])}`}</small></span></button>`;
  }
  function renderCoach() {
    const el = $("coach");
    if (b.over || !lv.tips) { el.textContent = ""; return; }
    let tip = lv.tips.find((t, i) => !seenTips.has(i) && t.when(b));
    if (!tip) tip = lv.tips.find((t) => t.when(b));
    if (tip) seenTips.add(lv.tips.indexOf(tip));
    el.textContent = tip ? tip.text : "";
  }
  function renderRead() {
    const el = $("read");
    if (!lv.final) { el.innerHTML = `<h3>Bu bölümde öğreneceğin</h3><p style="color:var(--ink)">${esc(lv.brief)}</p>`; return; }
    const r = policy.read(b);
    if (!r) { el.innerHTML = `<h3>Yankı seni izliyor</h3><p>Henüz bir hamle görmedi. Her hamlen, onun senin oyun tarzına dair tahminini değiştirir.</p>`; return; }
    const p = policy.pm === "v2" ? r.filter : r.slow;
    const top = p.indexOf(Math.max(...p));
    const k = window.Brain.ARCHETYPES;
    el.innerHTML = `<h3>Yankı seni ${esc(ARCH[k[top]][0])} sanıyor</h3>${k.map((a, i) => `<div class="r ${i === top ? "top" : ""}"><span>${ARCH[a][0]}</span><div class="bar"><i style="width:${(p[i] * 100).toFixed(0)}%"></i></div><span>%${Math.round(p[i] * 100)}</span></div>`).join("")}
      <p>${esc(ARCH[k[top]][0])}: ${esc(ARCH[k[top]][1])}. Buna karşı en iyi cevabı ${esc(ARCH[k[top]][2])}. Tarzını değiştirirsen bir iki turda fark eder.</p>`;
  }
  function addLog(lines, turnHead = false) {
    const el = $("log");
    if (turnHead) el.insertAdjacentHTML("beforeend", `<div class="t">${esc(lines[0])}</div>`);
    else for (const l of lines) el.insertAdjacentHTML("beforeend", `<div class="${b && l.startsWith(b.boss.name) ? "boss" : ""}">${esc(l)}</div>`);
    el.scrollTop = el.scrollHeight;
  }

  // ---------------------------------------------------------------- input
  $("actions").addEventListener("click", async (e) => {
    const btn = e.target.closest("button");
    if (!btn || btn.disabled || busy || !b || $("guide").open) return;
    const id = btn.id;
    let action = null;
    if (id.startsWith("m-")) action = A.move(id.slice(2));
    else if (id.startsWith("s-")) action = A.sw(+id.slice(2));
    else if (id === "act-r") action = A.recharge();
    else if (id.startsWith("r-")) return doReplace(+id.slice(2));
    if (!action) return;
    setBusy(true);
    $("actions").querySelectorAll("button").forEach((x) => { x.disabled = true; });
    addLog([`Tur ${b.turn}`], true);
    const start = b.log.length;
    b.play_turn(action);
    await animate(b.events, start);
    addLog(b.log.slice(start));
    afterResolve();
  });
  async function doReplace(i) {
    setBusy(true);
    const start = b.log.length;
    b.replace(i);
    await animate(b.events, start);
    addLog(b.log.slice(start));
    afterResolve();
  }
  function afterResolve() {
    if (b.over) { renderAll(); return showEnd(); }
    if (b.awaiting_replacement) { renderAll(); $("intent").classList.add("hidden"); $("narr").textContent = "Yerine kimi gönderiyorsun?"; setBusy(false); return; }
    nextTurn();
  }

  // ---------------------------------------------------------------- animation
  function floatText(target, text, color) {
    const art = target === "boss" ? $("bossArt") : $("heroArt");
    const a = $("arena").getBoundingClientRect(), r = art.getBoundingClientRect();
    const d = document.createElement("div");
    d.className = "float";
    d.textContent = text;
    d.style.color = color;
    d.style.left = `${((r.left - a.left + r.width * (0.3 + Math.random() * 0.3)) / a.width) * 100}%`;
    d.style.top = `${((r.top - a.top + r.height * 0.25) / a.height) * 100}%`;
    $("arena").appendChild(d);
    setTimeout(() => d.remove(), 1200);
  }
  function retrigger(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
  function setBar(target, hp) {
    const bar = (target === "boss" ? $("bossHud") : $("heroHud")).querySelector(".bar");
    if (!bar) return;
    const r = Math.max(0, hp) / +bar.dataset.max;
    bar.querySelector("i").style.width = `${(r * 100).toFixed(1)}%`;
    bar.className = "bar " + (r <= .25 ? "crit" : r <= .5 ? "low" : "");
  }
  async function animate(events, logStart) {
    $("intent").classList.add("hidden");
    let i = logStart;
    for (const e of events) {
      if (e.k === "use") {
        $("narr").textContent = b.log[e.line];
        retrigger(e.side === "boss" ? $("bossArt") : $("heroArt"), e.side === "boss" ? "lunge-l" : "lunge-r");
        await sleep(420);
      } else if (e.k === "dmg") {
        if (e.target === "hero" && e.who !== shownHero) continue;
        retrigger(e.target === "boss" ? $("bossArt") : $("heroArt"), "hit");
        floatText(e.target, `−${e.dmg}`, "#ff8a75");
        setBar(e.target, e.hp);
        await sleep(e.hit ? 520 : 380);
      } else if (e.k === "heal") {
        if (e.target === "hero" && e.who && e.who !== shownHero) continue;
        floatText(e.target, `+${e.amount}`, "#7be38f");
        setBar(e.target, e.hp);
        await sleep(380);
      } else if (e.k === "eff") {
        if (e.crit) floatText(e.target, "Kritik!", "#ffd86b");
        if (e.eff >= 2) floatText(e.target, "Süper etkili!", "#ffd86b");
        else if (e.eff < 1) floatText(e.target, "Pek etkili değil", "#a9c3bf");
      } else if (e.k === "immune") {
        floatText(e.target, "Etkisiz", "#a9c3bf");
        await sleep(380);
      } else if (e.k === "blocked") {
        floatText(e.target, "Korundu", "#8fe0c9");
        await sleep(360);
      } else if (e.k === "protect") {
        floatText(e.side === "boss" ? "boss" : "hero", "Koruma", "#8fe0c9");
        await sleep(300);
      } else if (e.k === "status") {
        floatText(e.target, STATUS[e.status], "#c79bff");
        await sleep(360);
      } else if (e.k === "reaction") {
        $("narr").textContent = `Reaksiyon: ${e.name}!`;
        await sleep(360);
      } else if (e.k === "switch") {
        const h = b.team.find((x) => x.id === e.to);
        $("heroArt").classList.remove("faint");
        $("heroArt").innerHTML = heroSvg(h.type, { flip: true });
        shownHero = e.to;
        retrigger($("heroArt"), "flash");
        $("narr").textContent = `Sahaya çık ${h.name}!`;
        await sleep(450);
      } else if (e.k === "shell") {
        $("bossArt").innerHTML = bossSvg(e.type, b.stance);
        retrigger($("bossArt"), "flash");
        $("narr").textContent = `${b.boss.name} kabuğunu değiştirdi: ${data.type_names[e.type]}!`;
        await sleep(650);
      } else if (e.k === "stance") {
        $("bossArt").innerHTML = bossSvg(b.boss.type, e.stance);
        retrigger($("bossArt"), "flash");
        $("narr").textContent = `${b.boss.name} ${window.Engine.STANCE_NAMES[e.stance]} Duruşu'na geçti.`;
        await sleep(600);
      } else if (e.k === "stance_proc") {
        retrigger($("bossArt"), "flash");
        $("narr").textContent = { yansitma: "Yansıtma güçlendirmeni çaldı!", kirici: "Kırıcı korumanı ve şifanı bozdu!", gozcu: "Gözcü, sahaya gireni vurdu!", irade: "İrade etkini geri çevirdi!" }[e.stance];
        await sleep(600);
      } else if (e.k === "faint") {
        if (e.target === "hero" && e.who === shownHero) $("heroArt").classList.add("faint");
        if (e.target === "boss") $("bossArt").classList.add("faint");
        await sleep(700);
      } else if (e.k === "phase") {
        $("narr").textContent = `${b.boss.name} Faz ${e.phase}'e geçti!`;
        retrigger($("bossArt"), "flash");
        await sleep(700);
      }
    }
    void i;
  }

  // ---------------------------------------------------------------- end
  function showEnd() {
    setBusy(false);
    const won = b.winner === "player";
    $("coach").textContent = "";
    let guess = "", playstyle = null;
    if (lv.final && b.history.length) {
      const r = policy.read(b), p = policy.pm === "v2" ? r.filter : r.slow, k = window.Brain.ARCHETYPES;
      playstyle = k[p.indexOf(Math.max(...p))];
      guess = ` Yankı seni sonunda ${ARCH[playstyle][0]} olarak okumuştu.`;
    }
    if (won && lvIndex + 1 > progress) { progress = Math.min(LEVELS.length - 1, lvIndex + 1); try { localStorage.setItem("yanki-progress", String(progress)); } catch {} }
    const next = LEVELS[lvIndex + 1];
    let title, text, buttons;
    if (won && lv.final) {
      title = "Yankı'yı yendin!";
      text = `${b.turn} tur sürdü.${guess}`;
      buttons = `<button class="go" id="again">Tekrar dövüş</button><button class="ghost" id="back">Bölümler</button>`;
    } else if (won) {
      title = "Bölüm tamam!";
      text = `${b.boss.name} ${b.turn} turda düştü. Sıradaki bölüm açıldı: ${next.title}.`;
      buttons = `<button class="go" id="next">${next.final ? "Yankı'yla yüzleş" : "Sonraki bölüm"}</button><button class="ghost" id="again">Tekrar oyna</button><button class="ghost" id="back">Bölümler</button>`;
    } else {
      title = lv.final ? "Yankı kazandı" : `${b.boss.name} kazandı`;
      text = `${b.turn} tur sürdü.${guess} ${lv.final ? "Tarzını değiştirmeyi dene: onu şaşırtan oyuncu kazanır." : "Sarı ipuçlarına göz at ve tekrar dene."}`;
      buttons = `<button class="go" id="again">Tekrar dene</button><button class="ghost" id="back">Bölümler</button>`;
    }
    $("narr").textContent = won ? "Arena sessizleşti." : "Yankı'nın sesi arenayı dolduruyor.";
    $("end").innerHTML = `<div><h2>${esc(title)}</h2><p>${esc(text)}</p><div class="start-row" style="justify-content:center">${buttons}</div></div>`;
    if (won && lv.final) window.YankiRecap.mount($("end").firstElementChild, lv, b, playstyle);
    $("end").classList.remove("hidden");
    $("actions").innerHTML = "";
    $("again").addEventListener("click", () => startBattle(lastTeam));
    $("back").addEventListener("click", () => $("quit").click());
    if ($("next")) $("next").addEventListener("click", () => { $("quit").click(); openLevel(lvIndex + 1); });
    ($("next") || $("again")).focus();
  }

  boot();
}
