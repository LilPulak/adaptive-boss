/* A read-only view. Opening the guide never asks the engine to begin a turn or choose a move. */
(function () {
  "use strict";
  function init(data, getContext) {
    const $ = id => document.getElementById(id);
    const dialog = $("guide"), content = $("guideContent"), info = window.GuideData;
    const sections = dialog.querySelectorAll("[data-section]");
    const names = data.type_names;
    const escape = s => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const label = id => escape(names[id]);
    const token = id => `<span class="chip" style="--type:${window.Sprites.TYPE_COLORS[id][0]}">${label(id)}</span>`;
    const multiplier = (from, to) => "×" + String(data.type_multiplier(from, to)).replace(".", ",");
    let battle, type, opener;

    function table() {
      const { attack, defense } = info.matchups(data, type);
      const rows = (groups, titles) => ["strong", "weak", "immune", "neutral"].map((key, i) =>
        `<div><dt>${titles[i]}</dt><dd>${groups[key].map(token).join("") || "Yok"}</dd></div>`).join("");
      return `<section><h3>${label(type)} ile saldırırken</h3><dl>
        ${rows(attack, ["Güçlü ×2", "Zayıf ×0,5", "Rakip bağışık ×0", "Normal ×1"])}</dl></section>
        <section><h3>${label(type)} savunmadayken</h3><dl>
        ${rows(defense, ["Hassas ×2", "Dirençli ×0,5", "Bağışık ×0", "Normal ×1"])}</dl></section>`;
    }

    function types() {
      const hero = battle?.active_hero, boss = battle?.boss;
      const current = battle ? `<p class="guide-now"><b>Tur ${battle.turn}</b> · ${escape(hero.name)} (${label(hero.type)}) → ${escape(boss.name)} (${label(boss.type)}) <strong>${multiplier(hero.type, boss.type)}</strong></p>` : "";
      return `${current}<label for="guideType">Tür seç</label>
        <select id="guideType">${data.types.map(id =>
          `<option value="${id}" ${id === type ? "selected" : ""}>${label(id)}${id === hero?.type ? " · Sen" : ""}${id === boss?.type ? " · Rakip" : ""}</option>`
        ).join("")}</select>
        <p>Hasarı hamlenin türü ve hedefin türü belirler. Bu çarpanlara kombo ve diğer güçlendirmeler dahil değil.</p>
        <div id="guideRelations" aria-live="polite">${table()}</div>`;
    }

    function entries(items) {
      const setupName = id => [...info.statuses, ...info.marks].find(effect => effect.id === id).name;
      return items.map(item => `<article>
        <h4>${escape(item.name)}${item.setup ? ` · ${escape(setupName(item.setup))} + ${label(item.type)}` : ""}</h4><p>${escape(item.short)}</p>
        <p>${escape(item.detail)}</p></article>`).join("");
    }
    function effects() {
      const active = battle ? [battle.active_hero, battle.boss].map(c => {
        const effects = [...info.statuses, ...info.marks].filter(item =>
          c.status === item.id || c.marks[item.id]).map(item => item.name);
        if (c === battle.boss && battle.stance) effects.push(window.Engine.STANCE_NAMES[battle.stance]);
        return `<b>${escape(c.name)}</b> · ${escape(effects.join(", ") || "Durum veya işaret yok")}`;
      }).join("<br>") : "";
      return `${active ? `<p class="guide-now">${active}</p>` : ""}
        <h3>Durum etkileri</h3>${entries(info.statuses)}
        <h3>İşaretler</h3>${entries(info.marks)}
        <h3>Duruşlar</h3>${entries(info.stances)}`;
    }

    function show(section) {
      for (const btn of sections) btn.setAttribute("aria-pressed", String(section === btn.dataset.section));
      if (section === "types") content.innerHTML = types();
      if (section === "combos") content.innerHTML = `<h3>Kombolar</h3><p>Önce hedefe durum veya işaret uygula. Ardından belirtilen türde hasar ver. Bir vuruşta yalnızca ilk uygun kombo tetiklenir.</p>${entries(info.combos)}`;
      if (section === "effects") content.innerHTML = effects();
      if (section === "rules") content.innerHTML = `<h3>Savaş kuralları</h3>${entries(info.rules)}`;
      content.scrollTop = 0;
    }

    for (const btn of sections) btn.addEventListener("click", () => show(btn.dataset.section));
    content.addEventListener("change", event => {
      if (event.target.id !== "guideType") return;
      type = event.target.value;
      $("guideRelations").innerHTML = table();
    });
    for (const btn of document.querySelectorAll(".guide-open")) {
      btn.disabled = false;
      btn.addEventListener("click", () => {
        if (dialog.open) return;
        const context = getContext();
        opener = btn;
        battle = context.battle;
        type = battle?.active_hero.type || context.type;
        show("types");
        dialog.showModal();
      });
    }
    $("guideClose").addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => {
      opener.focus({ preventScroll: true });
      battle = null;
    });
  }
  window.Guide = { init };
})();
