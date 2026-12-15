/* Final victory only. Never persist the raw turn history, and never send on load. */
(function (root) {
  "use strict";
  const labels = {
    hafif: "Hafif", normal: "Normal", hizli: "Hızlı", agir: "Ağır",
    destek: "Destek", kontrol: "Kontrol", koruma: "Koruma",
    swap: "Değişim", recharge: "Enerji toplama",
  };
  const winsKey = "yanki-wins-v1";
  const playerKey = "yanki-player-v1";
  const mounted = new WeakSet();

  function summarize(level, battle, style) {
    if (level.id !== "yanki" || !level.final || level.policy !== "rl" ||
        !battle.over || battle.winner !== "player" || !battle.boss.fainted ||
        battle.boss.id !== "yanki" || !root.Brain.ARCHETYPES.includes(style)) return null;
    const turns = battle.history.length;
    const team = battle.team.map(hero => hero.id);
    if (!turns || turns !== battle.turn || turns > 256 ||
        team.length !== 3 || new Set(team).size !== 3 ||
        !team.every(id => battle.data.speciesIds.includes(id))) return null;
    const counts = Object.fromEntries(Object.keys(labels).map(key => [key, 0]));
    for (const { player_action: action } of battle.history) {
      const key = action.t === "move" ? battle.data.moves[action.id]?.category :
        action.t === "switch" ? "swap" : action.t === "recharge" ? "recharge" : null;
      if (!Object.hasOwn(counts, key)) return null;
      counts[key]++;
    }
    return { version: 1, boss: "yanki", winner: "player", team, turns, style, counts };
  }

  function saveLocal(summary) {
    try {
      let previous;
      try { previous = JSON.parse(root.localStorage.getItem(winsKey)); } catch {}
      const recent = Array.isArray(previous) ? previous.slice(-19) : [];
      root.localStorage.setItem(winsKey, JSON.stringify([...recent, summary]));
      return true;
    } catch { return false; }
  }

  function randomId() {
    const bytes = root.crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
  }

  // A random, browser-local pseudonym is created only after the player opts in.
  function playerId() {
    let id;
    try { id = root.localStorage.getItem(playerKey); } catch {}
    if (/^[0-9a-f]{32}$/.test(id)) return id;
    id = randomId();
    try { root.localStorage.setItem(playerKey, id); } catch {}
    return id;
  }

  async function share(payload) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await root.fetch("/api/yanki-wins", {
        method: "POST", mode: "same-origin", credentials: "omit", redirect: "error",
        referrerPolicy: "origin", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      return [200, 201].includes(response.status) && (await response.json()).stored === true;
    } finally { clearTimeout(timer); }
  }

  function mount(container, level, battle, style) {
    if (mounted.has(battle)) return;
    const summary = summarize(level, battle, style);
    if (!summary) return;
    mounted.add(battle);
    const saved = saveLocal(summary);
    const panel = document.createElement("section");
    panel.className = "win-recap";
    panel.setAttribute("aria-label", "Zafer özeti");
    const add = (tag, text, cls) => {
      const node = document.createElement(tag);
      node.textContent = text;
      node.className = cls;
      panel.append(node);
      return node;
    };
    add("strong", battle.team.map(hero => hero.name).join(" · "), "win-team");
    const stats = add("ul", "", "win-counts");
    stats.setAttribute("aria-label", "Seçtiğin hamleler");
    for (const [key, count] of Object.entries(summary.counts)) {
      if (!count) continue;
      const item = document.createElement("li");
      item.textContent = labels[key] + " ×" + count;
      stats.append(item);
    }
    const local = saved ? "Özet bu tarayıcıya kaydedildi (son 20 zafer)." :
      "Tarayıcı kaydı kapalı. Özet yalnızca bu ekranda.";
    const status = add("div", local + " Gönderilmedi.", "win-status");
    status.setAttribute("role", "status");

    if (root.isSecureContext && root.crypto?.getRandomValues &&
        document.querySelector('meta[name="yanki-wins"][content="enabled"]')) {
      add("div", "Yankı V2 için takımını, tur sayısını, hamle sayılarını ve Yankı’nın tarz tahminini geliştiricilerin özel GitHub deposuna gönderebilirsin. Rastgele tarayıcı ve maç kodları eklenir. Paylaşım sadece bu maç için.", "win-note");
      const button = add("button", "Bu özeti paylaş", "ghost win-share");
      button.type = "button";
      let payload;
      button.addEventListener("click", async () => {
        if (button.disabled) return;
        button.disabled = true;
        status.textContent = "Özet gönderiliyor…";
        try {
          // Reuse both IDs after a timeout, even if local storage is disabled.
          payload ??= { ...summary, consent: true, playerId: playerId(), runId: randomId() };
          if (await share(payload)) {
            status.textContent = "Özet özel GitHub deposuna kaydedildi.";
            button.textContent = "Paylaşıldı";
            return;
          }
        } catch {}
        status.textContent = local + " Gönderim doğrulanamadı.";
        button.textContent = "Paylaşmayı yeniden dene";
        button.disabled = false;
      });
    }
    container.append(panel);
  }

  root.YankiRecap = { mount, summarize };
})(typeof window === "undefined" ? globalThis : window);
