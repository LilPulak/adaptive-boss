/* Creature art: one hand-drawn SVG silhouette per type (the 15 heroes are one per type),
 * lit from the top left, plus Yankı, the boss, whose shell plates take its current type. */
(function (root) {
  "use strict";
  const TYPE_COLORS = {
    ates: ["#ff7a3d", "#c2371b"], su: ["#4aa8ff", "#1d5fc4"], doga: ["#6ccf5a", "#2f8a3a"],
    simsek: ["#ffd84a", "#d79a12"], toprak: ["#c79058", "#7e5230"], hava: ["#b6e6f2", "#5fa9c4"],
    buz: ["#a8f0fa", "#4db4cf"], metal: ["#b8c3cf", "#68768a"], zehir: ["#b46ae0", "#6a2b98"],
    dovus: ["#ee5a45", "#9c2a22"], psisik: ["#ff74b0", "#c2306f"], hayalet: ["#8c80e0", "#463a9c"],
    isik: ["#fff3b0", "#e0b84a"], karanlik: ["#5a5175", "#241f36"], ejder: ["#5b8bf0", "#2a4aa8"],
  };
  let uid = 0;
  const grad = (id, c) => `<radialGradient id="${id}" cx="35%" cy="28%" r="80%"><stop offset="0" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[1]}"/></radialGradient>`;
  const eyes = (x1, x2, y, r = 7, mood = "") => {
    const brow = mood === "angry" ? `<path d="M${x1 - 9} ${y - 12} L${x1 + 7} ${y - 7} M${x2 + 9} ${y - 12} L${x2 - 7} ${y - 7}" stroke="#1a1420" stroke-width="4" stroke-linecap="round"/>` : "";
    const e = (x) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 1.2}" fill="#fff"/><circle cx="${x + 1.5}" cy="${y + 1}" r="${r * 0.6}" fill="#1a1420"/><circle cx="${x + 3.5}" cy="${y - 2}" r="${r * 0.22}" fill="#fff"/>`;
    return e(x1) + e(x2) + brow;
  };
  const light = (d) => `<path d="${d}" fill="#fff" opacity=".28"/>`;

  // Each body: viewBox 0 0 160 160, standing on y≈140.
  const BODIES = {
    ates: (g) => `<path d="M80 18 C96 40 124 52 122 92 C121 124 102 140 80 140 C56 140 38 124 38 96 C38 70 56 64 60 40 C68 52 72 56 74 60 C76 44 76 30 80 18Z" fill="url(#${g})"/>
      <path d="M80 64 C90 78 100 86 98 106 C96 122 88 128 80 128 C70 128 62 120 62 106 C62 92 74 86 80 64Z" fill="#ffd36b" opacity=".9"/>
      ${light("M58 76 C60 62 66 56 68 50 C66 64 64 72 58 76Z")}${eyes(68, 94, 100, 7, "angry")}`,
    su: (g) => `<path d="M80 22 C100 56 128 74 128 104 C128 128 106 142 80 142 C54 142 32 128 32 104 C32 74 60 56 80 22Z" fill="url(#${g})"/>
      <path d="M40 112 C56 104 70 120 84 112 C98 104 110 118 126 110 C124 128 104 142 80 142 C56 142 42 128 40 112Z" fill="#1d5fc4" opacity=".55"/>
      ${light("M60 64 C66 54 72 46 76 40 C74 54 68 64 60 72Z")}${eyes(66, 94, 92)}
      <path d="M72 112 Q80 118 88 112" stroke="#123c80" stroke-width="3" fill="none" stroke-linecap="round"/>`,
    doga: (g) => `<path d="M80 20 C96 30 98 46 84 56 C80 42 76 34 80 20Z" fill="#9be27a"/><path d="M84 56 C104 40 122 44 126 56 C110 62 96 62 84 56Z" fill="#7ccb5c"/>
      <ellipse cx="80" cy="100" rx="48" ry="42" fill="url(#${g})"/>${light("M48 86 C52 72 62 64 74 62 C64 70 56 78 48 86Z")}
      ${eyes(66, 94, 98)}<path d="M70 116 Q80 124 90 116" stroke="#1d4f22" stroke-width="3" fill="none" stroke-linecap="round"/>
      <circle cx="56" cy="112" r="5" fill="#ff9aa8" opacity=".6"/><circle cx="104" cy="112" r="5" fill="#ff9aa8" opacity=".6"/>`,
    simsek: (g) => `<path d="M118 70 L142 44 L130 76 L150 72 L120 108Z" fill="#ffe680"/>
      <path d="M48 58 L80 40 L114 58 L122 104 L96 138 L62 138 L38 104Z" fill="url(#${g})"/>
      <path d="M58 46 L50 18 L72 42Z M102 46 L112 18 L90 42Z" fill="#d79a12"/>
      ${light("M50 62 L78 46 L74 56 L54 70Z")}${eyes(66, 94, 90, 7, "angry")}<path d="M72 112 L80 106 L88 112" stroke="#5a3d00" stroke-width="3" fill="none"/>`,
    toprak: (g) => `<path d="M30 132 C24 104 34 66 60 52 C76 42 102 44 118 58 C138 76 140 110 130 134 Z" fill="url(#${g})"/>
      <path d="M50 70 L64 64 L60 80Z M104 74 L118 82 L104 88Z M86 120 L100 116 L96 128Z" fill="#6b4426" opacity=".7"/>
      ${light("M42 92 C46 74 56 62 70 56 C60 68 52 80 42 92Z")}${eyes(66, 98, 96, 6)}
      <path d="M66 118 L96 118" stroke="#3d2614" stroke-width="4" stroke-linecap="round"/>`,
    hava: (g) => `<path d="M40 96 C40 64 62 44 88 46 C114 48 128 70 124 94 C120 120 98 136 76 134 C54 132 40 118 40 96Z" fill="url(#${g})"/>
      <path d="M122 84 C142 70 150 82 156 70 C152 94 136 98 124 98Z M44 104 C26 110 18 100 10 108 C16 88 34 88 44 92Z" fill="#dff6fb"/>
      <path d="M58 52 C66 30 86 26 98 34 C86 34 76 40 72 50Z" fill="#dff6fb"/>${light("M52 80 C56 66 66 56 80 52 C70 62 60 70 52 80Z")}
      ${eyes(72, 100, 90)}<path d="M84 106 L94 112 L84 116Z" fill="#ffb04a"/>`,
    buz: (g) => `<path d="M80 22 L124 48 L124 108 L80 138 L36 108 L36 48Z" fill="url(#${g})"/>
      <path d="M80 22 L80 138 M36 48 L124 108 M124 48 L36 108" stroke="#fff" stroke-width="1.5" opacity=".35"/>
      <path d="M80 22 L104 36 L80 50 L56 36Z" fill="#fff" opacity=".5"/>${eyes(66, 94, 86)}
      <path d="M72 108 Q80 104 88 108" stroke="#1d5c70" stroke-width="3" fill="none" stroke-linecap="round"/>`,
    metal: (g) => `<rect x="36" y="44" width="88" height="94" rx="22" fill="url(#${g})"/><rect x="50" y="70" width="60" height="30" rx="10" fill="#2a3240"/>
      <rect x="74" y="22" width="12" height="24" rx="4" fill="#68768a"/><circle cx="80" cy="20" r="7" fill="#ff6f59"/>
      ${[48, 112].map((x) => [56, 126].map((y) => `<circle cx="${x}" cy="${y}" r="3.5" fill="#4b5566"/>`).join("")).join("")}
      ${light("M40 66 C40 54 48 48 60 48 L60 54 C50 54 46 58 46 66Z")}
      <circle cx="66" cy="85" r="7" fill="#7ef0ff"/><circle cx="94" cy="85" r="7" fill="#7ef0ff"/>`,
    zehir: (g) => `<path d="M110 100 C140 96 148 60 128 40 C120 32 110 36 116 44 C128 58 124 80 104 86Z" fill="url(#${g})"/><path d="M122 36 L134 22 L132 42Z" fill="#e8c4ff"/>
      <ellipse cx="74" cy="106" rx="46" ry="32" fill="url(#${g})"/>
      <path d="M30 96 C14 88 14 72 26 66 C24 78 30 84 38 88Z M118 112 L138 124 M30 112 L12 124 M40 128 L28 140 M108 128 L120 140" stroke="#6a2b98" stroke-width="5" stroke-linecap="round" fill="#b46ae0"/>
      ${light("M42 96 C46 84 56 78 68 76 C58 84 50 90 42 96Z")}${eyes(60, 86, 102, 6, "angry")}`,
    dovus: (g) => `<ellipse cx="80" cy="96" rx="44" ry="44" fill="url(#${g})"/><path d="M38 78 L122 78 L122 90 L38 90Z" fill="#fff"/><path d="M122 82 L146 70 L140 92Z" fill="#fff"/>
      <circle cx="34" cy="116" r="16" fill="#ffd0a0"/><circle cx="126" cy="116" r="16" fill="#ffd0a0"/>
      ${light("M48 70 C52 60 60 56 70 54 C62 60 56 64 48 70Z")}${eyes(66, 94, 104, 6, "angry")}`,
    psisik: (g) => `<ellipse cx="80" cy="92" rx="42" ry="50" fill="url(#${g})"/><ellipse cx="80" cy="64" rx="9" ry="11" fill="#fff"/><circle cx="80" cy="65" r="5" fill="#5b1440"/>
      <path d="M44 132 C56 124 66 140 80 132 C94 140 104 124 116 132 L114 142 L46 142Z" fill="#c2306f"/>
      ${light("M48 80 C50 62 60 50 72 46 C62 58 54 70 48 80Z")}${eyes(66, 94, 96, 6)}`,
    hayalet: (g) => `<path d="M36 140 L36 80 C36 50 56 30 80 30 C104 30 124 50 124 80 L124 140 L110 128 L96 140 L80 128 L64 140 L50 128Z" fill="url(#${g})" opacity=".95"/>
      ${light("M44 78 C46 58 58 44 72 40 C60 52 50 64 44 78Z")}
      <ellipse cx="66" cy="84" rx="9" ry="13" fill="#140f2e"/><ellipse cx="94" cy="84" rx="9" ry="13" fill="#140f2e"/><circle cx="68" cy="80" r="3" fill="#b9f3ff"/><circle cx="96" cy="80" r="3" fill="#b9f3ff"/>
      <ellipse cx="80" cy="108" rx="8" ry="10" fill="#140f2e"/>`,
    isik: (g) => `${Array.from({ length: 12 }, (_, i) => { const a = i * Math.PI / 6; return `<path d="M${80 + Math.cos(a) * 46} ${88 + Math.sin(a) * 46} L${80 + Math.cos(a + .14) * 66} ${88 + Math.sin(a + .14) * 66} L${80 + Math.cos(a - .14) * 62} ${88 + Math.sin(a - .14) * 62}Z" fill="#ffd86b"/>`; }).join("")}
      <circle cx="80" cy="88" r="46" fill="url(#${g})"/>${light("M48 78 C52 62 62 52 76 48 C64 58 56 68 48 78Z")}${eyes(66, 94, 86)}
      <path d="M70 104 Q80 112 90 104" stroke="#8a6410" stroke-width="3" fill="none" stroke-linecap="round"/>`,
    karanlik: (g) => `<path d="M96 30 C60 30 36 58 36 92 C36 120 58 140 86 140 C112 140 126 126 130 114 C112 124 82 118 72 94 C62 70 74 42 96 30Z" fill="url(#${g})"/>
      <path d="M58 92 L72 86 L70 96Z M86 108 L100 102 L98 112Z" fill="#ffe14a"/>
      <path d="M100 30 L108 14 L110 34Z" fill="#241f36"/>`,
    ejder: (g) => `<path d="M30 70 C10 60 12 30 30 24 C30 44 40 54 54 60Z M130 70 C150 60 148 30 130 24 C130 44 120 54 106 60Z" fill="#2a4aa8" opacity=".85"/>
      <path d="M58 46 L50 18 L70 42Z M102 46 L110 18 L90 42Z" fill="#ffe8a0"/>
      <ellipse cx="80" cy="94" rx="44" ry="46" fill="url(#${g})"/><ellipse cx="80" cy="112" rx="26" ry="20" fill="#cfe0ff" opacity=".8"/>
      ${light("M48 80 C52 64 62 54 76 50 C64 60 56 70 48 80Z")}${eyes(66, 94, 88, 7, "angry")}<circle cx="72" cy="112" r="2.5" fill="#1a2a5a"/><circle cx="88" cy="112" r="2.5" fill="#1a2a5a"/>`,
  };

  function hero(type, { flip = false } = {}) {
    const g = "g" + (++uid);
    const body = (BODIES[type] || BODIES.su)(g);
    return `<svg viewBox="0 0 160 160" class="sprite" aria-hidden="true"><defs>${grad(g, TYPE_COLORS[type] || TYPE_COLORS.su)}</defs>
      <ellipse cx="80" cy="146" rx="46" ry="8" fill="#000" opacity=".28"/><g ${flip ? 'transform="translate(160 0) scale(-1 1)"' : ""}>${body}</g></svg>`;
  }

  // Yankı: a floating echo mind, ringed by sound waves, wearing shell plates of its type.
  function boss(type, stance) {
    const g = "b" + (++uid), c = TYPE_COLORS[type] || TYPE_COLORS.psisik;
    const aura = { yansitma: "#9ff0ff", kirici: "#ff6f59", gozcu: "#ffe14a", irade: "#c79bff" }[stance];
    const plates = Array.from({ length: 6 }, (_, i) => {
      const a = -Math.PI / 2 + i * Math.PI / 3;
      const x = 120 + Math.cos(a) * 74, y = 112 + Math.sin(a) * 62;
      return `<path d="M${x - 15} ${y} L${x} ${y - 19} L${x + 15} ${y} L${x} ${y + 19}Z" fill="url(#${g}p)" stroke="#f2ecdf" stroke-opacity=".55" stroke-width="2" transform="rotate(${i * 60 + 45} ${x} ${y})"/>`;
    }).join("");
    return `<svg viewBox="0 0 240 240" class="sprite boss-sprite" aria-hidden="true"><defs>${grad(g + "p", c)}
      <radialGradient id="${g}b" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#3b2a5c"/><stop offset=".7" stop-color="#1b1230"/><stop offset="1" stop-color="#0c0818"/></radialGradient>
      <radialGradient id="${g}e" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[1]}"/></radialGradient></defs>
      <ellipse cx="120" cy="226" rx="70" ry="10" fill="#000" opacity=".3"/>
      ${aura ? `<circle class="aura" cx="120" cy="112" r="104" fill="none" stroke="${aura}" stroke-width="5" stroke-dasharray="14 10" opacity=".85"/>` : ""}
      <g class="rings"><circle cx="120" cy="112" r="92" fill="none" stroke="${c[0]}" stroke-width="2" opacity=".35"/><circle cx="120" cy="112" r="80" fill="none" stroke="${c[0]}" stroke-width="2" opacity=".5"/></g>
      <ellipse cx="120" cy="112" rx="58" ry="62" fill="url(#${g}b)"/>
      <path d="M78 150 C86 176 96 196 104 210 M120 172 L120 214 M162 150 C154 176 144 196 136 210" stroke="#1b1230" stroke-width="9" stroke-linecap="round" fill="none"/>
      ${plates}
      <ellipse cx="120" cy="106" rx="30" ry="24" fill="#f2ecdf"/><circle class="iris" cx="120" cy="106" r="17" fill="url(#${g}e)"/><circle cx="120" cy="106" r="7" fill="#0c0818"/><circle cx="126" cy="99" r="4" fill="#fff"/>
      <path d="M88 82 C104 70 136 70 152 82" stroke="#0c0818" stroke-width="6" fill="none" stroke-linecap="round"/>
      <path d="M78 96 C84 70 104 58 124 56 C104 66 90 78 84 100Z" fill="#fff" opacity=".12"/></svg>`;
  }

  root.Sprites = { hero, boss, TYPE_COLORS };
})(typeof window !== "undefined" ? window : globalThis);
