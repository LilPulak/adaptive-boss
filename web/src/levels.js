/* Campaign: six teaching levels that open the game's mechanics one at a time, then the
 * real fight. Levels 1–6 use scripted bosses on a modified copy of the data
 * (Engine.withBoss); level 7 is Yankı under the full 'durus' rules with the trained brain. */
(function (root) {
  "use strict";
  const { GreedyBoss, A } = root.Engine;

  const has = (legal, id) => legal.find((a) => a.t === "move" && a.id === id);

  // Hits as hard as it can, and throws its heavy move whenever it is affordable.
  class HeavyBoss extends GreedyBoss {
    choose(b, legal) {
      return has(legal, "agir_cokus") || super.choose(b, legal.filter((a) => a.t !== "shell")) ;
    }
  }
  // Greedy, but shell-changes when the matchup is bad (the base GreedyBoss already does).
  class ShellBoss extends GreedyBoss {}

  // A readable stance boss: it takes the stance that answers what you did in your last six
  // moves (like the scripted 'Reactive' boss of Experiment 4), then hits hard.
  const STANCE_FOR = { setup: "yansitma_durusu", wall: "kirici_durus", switch: "gozcu_durusu", status: "irade_durusu" };
  class StanceTeacher extends GreedyBoss {
    choose(b, legal) {
      const n = { setup: 0, wall: 0, switch: 0, status: 0 };
      for (const r of b.history.slice(-6)) {
        const a = r.player_action;
        if (a.t === "switch") { n.switch++; continue; }
        if (a.t !== "move") continue;
        const m = b.data.moves[a.id];
        if (m.category === "koruma" || m.has("heal")) n.wall++;
        else if (!m.is_damaging && m.effects.some((e) => e.kind === "stage" && e.target === "self" && e.delta > 0)) n.setup++;
        else if (m.category === "kontrol") n.status++;
      }
      const top = Object.keys(n).reduce((x, y) => (n[y] > n[x] ? y : x));
      if (!b.stance && n[top] >= 2 && has(legal, STANCE_FOR[top])) return has(legal, STANCE_FOR[top]);
      if (has(legal, "agir_cokus")) return has(legal, "agir_cokus");
      return super.choose(b, legal.filter((a) => !(a.t === "move" && b.data.moves[a.id].has("stance"))));
    }
  }

  const NO_PHASES = [[1, 0.0]];
  const NO_SHELL = 99;
  const intentIs = (b, c) => b.intent && b.intent.category === c;
  const used = (b, id) => b.history.some((r) => r.player_action.t === "move" && r.player_action.id === id);

  const LEVELS = [
    {
      id: "golge", title: "Gölgeyle tanışma", short: "Hamleler, enerji ve niyet",
      brief: "Yankı'nın küçük bir gölgesiyle başlıyorsun. Her tur gölge önce ne yapacağını gösterir, sonra sen hamleni seçersin. Kor'un hafif hamlesi enerji harcamaz, ağır hamlesi 4 enerji ister. Enerjin her tur 2 artar.",
      team: ["kor"], pick: 0,
      boss: { name: "Gölge", hp: 320, atk: 40, def_: 130, moves: ["yanki_vurusu"], shell_min_phase: NO_SHELL, phases: NO_PHASES },
      bossType: "doga", policy: () => new GreedyBoss(),
      tips: [
        { when: (b) => b.turn === 1, text: "Üstteki niyet satırına bak: normal saldırı geliyor. Kıvılcım enerji harcamaz ve Doğa türüne iki kat vurur." },
        { when: (b) => b.player_energy >= 4 && !used(b, "volkan"), text: "Enerjin 4'e ulaştı. Volkan ağır bir hamle: yavaş ama çok sert vurur. Dene!" },
        { when: (b) => b.turn >= 3 && !used(b, "guc_topla"), text: "Güç Topla, Kor'un saldırısını iki kademe artırır. Başlangıçta bu, saldırı gücünü ikiye katlar." },
        { when: () => true, text: "Can çubuğu kalan canı, mavi noktalar enerjiyi gösterir. Kor'un kartından kendi enerjini takip et." },
      ],
    },
    {
      id: "tur", title: "Tür avantajı", short: "15 tür, süper etkili ve dirençli vuruşlar",
      brief: "Her karakterin ve hamlenin bir türü var. Ateş Doğa'ya ×2, Su'ya ×0,5 vurur. Bu bölümde Gölge Ateş türünde. Üç karakterden birini seç: kimin işi kolay, kiminki zor?",
      choose: ["dalga", "hoyuk", "kadim"], pick: 1,
      boss: { name: "Kızıl Gölge", hp: 320, atk: 50, def_: 90, moves: ["yanki_vurusu", "tahmin_vurusu"], shell_min_phase: NO_SHELL, phases: NO_PHASES },
      bossType: "ates", policy: () => new GreedyBoss(),
      tips: [
        { when: (b) => b.turn === 1, text: "Hamle etiketlerine bak: Güçlü ×2, Zayıf ×0,5 veya Bağışık ×0. Ateş türüne karşı Su ve Toprak güçlüdür." },
        { when: (b) => b.active_hero.type === "su" || b.active_hero.type === "toprak", text: "Gölge'nin Ateş vuruşları Su ve Toprak türüne yarım işler. Tür seçimi hem vurmayı hem dayanmayı değiştirir." },
        { when: () => true, text: "Karakterin kendi türünde vurursa hasarı %25 artar. Bu bonus, karttaki tür çarpanına ek olarak uygulanır." },
      ],
    },
    {
      id: "agir", title: "Ağır vuruş ve koruma", short: "Niyeti oku, ağır vuruştan korun",
      brief: "Bu Gölge fırsat bulduğu her an Ağır Çöküş yapar. Üstte ağır saldırı uyarısını gördüğünde korun. Koruma hamleleri önce çalışır ve vuruşu durdurur, ama üst üste kullanınca başarı şansı yarıya düşer.",
      team: ["celik"], pick: 0,
      boss: { name: "Ağır Gölge", hp: 220, atk: 45, def_: 75, moves: ["yanki_vurusu", "agir_cokus"], shell_min_phase: NO_SHELL, phases: NO_PHASES },
      moves: { agir_cokus: { min_phase: 1 } },
      bossType: "toprak", policy: () => new HeavyBoss(),
      tips: [
        { when: (b) => intentIs(b, "agir"), text: "Ağır Çöküş geliyor! Ayna Zırh ile korunursan hasarın %30'u Gölge'ye geri döner." },
        { when: (b) => b.active_hero.protect_streak >= 1 && !intentIs(b, "agir"), text: "Korumayı üst üste kullanırsan başarı şansı yarıya iner. Normal saldırıya karşı vurmak daha iyi." },
        { when: () => true, text: "Ritmi yakala: Gölge enerji topladığında ağır vurur. O tur korun, diğer turlar vur." },
      ],
    },
    {
      id: "degisim", title: "Takım ve kabuk değişimi", short: "Yedekler, karakter değiştirme, kabuk",
      brief: "Artık üç kişilik bir takımın var. Karakter değiştirmek her şeyden önce olur. Bu Gölge kabuğunu değiştirip türünü de değiştirebilir, ama yeni türünü hamleni seçmeden önce gösterir. Dikkat: Tahmin Vuruşu, sahaya yeni giren karaktere ×1,5 vurur.",
      team: ["dalga", "esinti", "hoyuk"], pick: 0,
      boss: { name: "Kabuklu Gölge", hp: 460, atk: 60, def_: 85, moves: ["yanki_vurusu", "tahmin_vurusu"], shell_min_phase: 1 },
      policy: () => new ShellBoss(),
      tips: [
        { when: (b) => intentIs(b, "kabuk"), text: "Kabuk çatlıyor! Gölge bu tur yeni türe geçiyor ve vuramıyor. Yeni türe karşı güçlü olan karakterine şimdi geç." },
        { when: (b) => b.turn === 1, text: "Alttaki butonlar yedeklerin. Değişim tur boyu en önce olur. Gölge'nin türüne karşı en iyi karakteri bulmaya çalış." },
        { when: (b) => b.history.some((r) => r.player_action.t === "switch"), text: "Tahmin Vuruşu değişim yaptığın turda %50 daha fazla hasar verir. Yedeklerinin canına da bak." },
        { when: () => true, text: "Bayılan karakterin yerine kimi göndereceğini sen seçersin. Canı az olanı korumak için değiştir." },
      ],
    },
    {
      id: "kombo", title: "Reaksiyonlar ve durumlar", short: "Islak + Şimşek, Yanık, Zehir, Sersem",
      brief: "Bazı saldırılar hedefteki işaretle birleşip reaksiyon oluşturur. Islak bir hedefe Şimşek ×2 vurur ve sersemletebilir (Elektroşok). Islak hedefe Buz onu yavaşlatır. Bu takım tam bunun için. Yankı'nın faz 2'de Ağır Çöküş'ü açılır, dikkat.",
      team: ["dalga", "volt", "ayaz"], pick: 0,
      boss: { name: "Yankı'nın Yankısı", hp: 500, atk: 62, moves: ["yanki_vurusu", "tahmin_vurusu", "agir_cokus"] },
      policy: () => new HeavyBoss(),
      tips: [
        { when: (b) => b.turn === 1, text: "Önce Dalga'nın Su Sıçratma'sıyla Yankı'yı Islak bırak, sonra Volt'a geç ve Şimşek'le vur: Elektroşok ×2." },
        { when: (b) => !!b.boss.marks.islak && b.active_hero.type !== "simsek", text: "Yankı şu an Islak! Volt'a geçip Şimşek'le vurmanın tam zamanı." },
        { when: (b) => b.phase >= 2, text: "Faz 2: Yankı artık Ağır Çöküş yapabilir. Üstteki ağır saldırı uyarısına dikkat." },
        { when: () => true, text: "Yankı aynı duruma her yakalandığında o etkiye direnci 15 puan artar, en fazla %60 olur. Farklı etkileri dene." },
      ],
    },
    {
      id: "durus", title: "Duruşlar", short: "Gizli duruşlar ve oyun tarzın",
      brief: "Yankı'nın asıl silahı duruşlar. Duruşlar 4 tur sürer. Destek niyeti hangi duruşun geleceğini söylemez. Yansıtma güçlendirmeni çalar, Kırıcı korumanı ve şifanı bozar, Gözcü gönüllü değişimleri cezalandırır, İrade bazı durumları engeller. Bu Yankı son altı hamlene bakıp duruş seçer. Takımını kendin kur.",
      free: true, pick: 3,
      boss: { name: "Yankı'nın Gözü", hp: 500, atk: 65 },
      policy: () => new StanceTeacher(),
      tips: [
        { when: (b) => b.stance === "yansitma", text: "Yansıtma Duruşu açık: güçlendirme yaparsan Yankı'ya gider. Duruş bitene kadar güçlendirme yapma." },
        { when: (b) => b.stance === "kirici", text: "Kırıcı Duruş açık: korumaların bozulur, şifan Yankı'ya gider. Bu turlarda vur." },
        { when: (b) => b.stance === "gozcu", text: "Gözcü açık: isteyerek değiştirirsen gelen karakter azami canının %35'ini kaybeder. Bayılma sonrası Gözcü tetiklenmez." },
        { when: (b) => b.stance === "irade", text: "İrade açık: Sersem, Korku, Kafa Karışık, Donmuş ve saldırı/hız düşürme işlemez. Zehir ve savunma düşürmeyi dene." },
        { when: (b) => intentIs(b, "destek"), text: "Destek niyeti: Yankı bir duruşa geçiyor olabilir. Hangisi olduğunu hamlesinden sonra öğreneceksin." },
        { when: () => true, text: "Hep aynı şeyi yaparsan Yankı ona göre duruş alır. Tarzını değiştirmek onu boşa düşürür." },
      ],
    },
    {
      id: "yanki", title: "Yankı", short: "Her şey açık: öğrenen boss",
      brief: "Son dövüş. Yankı tam gücünde: 500 can, üç faz, kabuk değişimi, dört duruş ve 40. turdan itibaren Tükeniş. O andan sonra korunamaz ve iyileşemezsin. Kararlarını pekiştirmeli öğrenmeyle eğitilmiş bir sinir ağı veriyor. Oyununu tur tur okur ve hangi tarzda oynadığını tahmin eder. Takımını kendin kur.",
      free: true, pick: 3, final: true,
      policy: "rl",
      tips: [
        { when: () => true, text: "Yankı'nın tahminini analiz panelinden takip et. Tarzını değiştirerek onu yanıltmayı dene." },
      ],
    },
  ];

  root.Levels = { LEVELS, HeavyBoss, StanceTeacher, ShellBoss };
})(typeof window !== "undefined" ? window : globalThis);
