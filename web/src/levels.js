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
        { when: (b) => b.turn === 1, text: "Sağ üstteki baloncuk Gölge'nin niyeti: normal bir saldırı geliyor. Kıvılcım 0 enerjiyle vurur. Gölge Doğa türünde, Ateş ona süper etkili." },
        { when: (b) => b.player_energy >= 4 && !used(b, "volkan"), text: "Enerjin 4'e ulaştı. Volkan ağır bir hamle: yavaş ama çok sert vurur. Dene!" },
        { when: (b) => b.turn >= 3 && !used(b, "guc_topla"), text: "Güç Topla, Kor'un ATK'sını iki kademe artırır. Sonraki vuruşların ×2 olur." },
        { when: () => true, text: "Gölge'nin canı bitene kadar vur. Altındaki enerji noktaları Gölge'nin, senin enerjin karakterinin kartında." },
      ],
    },
    {
      id: "tur", title: "Tür avantajı", short: "15 tür, süper etkili ve dirençli vuruşlar",
      brief: "Her karakterin ve hamlenin bir türü var. Ateş Doğa'ya ×2 vurur, Su'ya ×0.5. Bu bölümde Gölge Ateş türünde. Üç karakterden birini seç: kimin işi kolay, kiminki zor?",
      choose: ["dalga", "hoyuk", "kadim"], pick: 1,
      boss: { name: "Kızıl Gölge", hp: 320, atk: 50, def_: 90, moves: ["yanki_vurusu", "tahmin_vurusu"], shell_min_phase: NO_SHELL, phases: NO_PHASES },
      bossType: "ates", policy: () => new GreedyBoss(),
      tips: [
        { when: (b) => b.turn === 1, text: "Hamle kartlarının sağ üstünde etiket var: Süper ×2, Zayıf ×0.5, Etkisiz ×0. Gölge Ateş türünde: Su ve Toprak ona süper etkili." },
        { when: (b) => b.active_hero.type === "su" || b.active_hero.type === "toprak", text: "Gölge'nin Ateş vuruşları Su ve Toprak türüne yarım işler. Tür seçimi hem vurmayı hem dayanmayı değiştirir." },
        { when: () => true, text: "Kendi türünde hamle kullanmak ×1.25 bonus verir (STAB). Kartlardaki etiketlere bakarak en iyi vuruşu seç." },
      ],
    },
    {
      id: "agir", title: "Ağır vuruş ve koruma", short: "Niyeti oku, ağır vuruştan korun",
      brief: "Bu Gölge fırsat bulduğu her an Ağır Çöküş yapar. Niyet baloncuğu kırmızıya döndüğünde ağır vuruş geliyor demektir. Koruma hamleleri önce çalışır ve vuruşu durdurur, ama üst üste kullanınca başarı şansı yarıya düşer.",
      team: ["celik"], pick: 0,
      boss: { name: "Ağır Gölge", hp: 220, atk: 45, def_: 75, moves: ["yanki_vurusu", "agir_cokus"], shell_min_phase: NO_SHELL, phases: NO_PHASES },
      moves: { agir_cokus: { min_phase: 1 } },
      bossType: "toprak", policy: () => new HeavyBoss(),
      tips: [
        { when: (b) => intentIs(b, "agir"), text: "Kırmızı baloncuk: Ağır Çöküş geliyor! Ayna Zırh ile korun, hasarın %30'u Gölge'ye geri döner." },
        { when: (b) => b.active_hero.protect_streak >= 1 && !intentIs(b, "agir"), text: "Korumayı üst üste kullanırsan başarı şansı yarıya iner. Normal saldırıya karşı vurmak daha iyi." },
        { when: () => true, text: "Ritmi yakala: Gölge enerji topladığında ağır vurur. O tur korun, diğer turlar vur." },
      ],
    },
    {
      id: "degisim", title: "Takım ve kabuk değişimi", short: "Yedekler, karakter değiştirme, kabuk",
      brief: "Artık üç kişilik bir takımın var. Karakter değiştirmek her şeyden önce olur. Bu Gölge kabuğunu değiştirip türünü de değiştirebilir, ama bunu bir tur önceden söyler. Dikkat: Tahmin Vuruşu, sahaya yeni giren karaktere ×1.5 vurur.",
      team: ["dalga", "esinti", "hoyuk"], pick: 0,
      boss: { name: "Kabuklu Gölge", hp: 460, atk: 60, def_: 85, moves: ["yanki_vurusu", "tahmin_vurusu"], shell_min_phase: 1 },
      policy: () => new ShellBoss(),
      tips: [
        { when: (b) => intentIs(b, "kabuk"), text: "Kabuk çatlıyor! Gölge bu tur yeni türe geçiyor ve vuramıyor. Yeni türe karşı güçlü olan karakterine şimdi geç." },
        { when: (b) => b.turn === 1, text: "Alttaki butonlar yedeklerin. Değişim tur boyu en önce olur. Gölge'nin türüne karşı en iyi karakteri bulmaya çalış." },
        { when: (b) => b.history.some((r) => r.player_action.t === "switch"), text: "Gölge sık değiştirdiğini görürse Tahmin Vuruşu yapar. Her değişim bir risk." },
        { when: () => true, text: "Bayılan karakterin yerine kimi göndereceğini sen seçersin. Canı az olanı korumak için değiştir." },
      ],
    },
    {
      id: "kombo", title: "Reaksiyonlar ve durumlar", short: "Islak + Şimşek, Yanık, Zehir, Sersem",
      brief: "İşaretler ve durumlar birleşince reaksiyon olur. Islak bir hedefe Şimşek ×2 vurur ve sersemletebilir (Elektroşok). Islak hedefe Buz onu yavaşlatır. Bu takım tam bunun için. Yankı'nın faz 2'de Ağır Çöküş'ü açılır, dikkat.",
      team: ["dalga", "volt", "ayaz"], pick: 0,
      boss: { name: "Yankı'nın Yankısı", hp: 500, atk: 62, moves: ["yanki_vurusu", "tahmin_vurusu", "agir_cokus"] },
      policy: () => new HeavyBoss(),
      tips: [
        { when: (b) => b.turn === 1, text: "Önce Dalga'nın Su Sıçratma'sıyla Yankı'yı Islak bırak, sonra Volt'a geç ve Şimşek'le vur: Elektroşok ×2." },
        { when: (b) => !!b.boss.marks.islak && b.active_hero.type !== "simsek", text: "Yankı şu an Islak! Volt'a geçip Şimşek'le vurmanın tam zamanı." },
        { when: (b) => b.phase >= 2, text: "Faz 2: Yankı artık Ağır Çöküş yapabilir. Kırmızı baloncuğa dikkat." },
        { when: () => true, text: "Yankı her durum etkisine biraz daha dirençli olur. Aynı durumu tekrar tekrar denemek giderek zorlaşır." },
      ],
    },
    {
      id: "durus", title: "Duruşlar", short: "Gizli duruşlar ve oyun tarzın",
      brief: "Yankı'nın asıl silahı duruşlar. 4 tur sürerler ve niyet baloncuğunda sadece \"destek\" görünür. Yansıtma güçlendirmeni çalar, Kırıcı korumanı ve şifanı bozar, Gözcü sahaya gireni vurur, İrade onu durum etkilerine kapatır. Bu Yankı son altı hamlene bakıp duruş seçer. Takımını kendin kur.",
      free: true, pick: 3,
      boss: { name: "Yankı'nın Gözü", hp: 500, atk: 65 },
      policy: () => new StanceTeacher(),
      tips: [
        { when: (b) => b.stance === "yansitma", text: "Yansıtma Duruşu açık: güçlendirme yaparsan Yankı'ya gider. 4 tur boyunca güçlendirme yapma." },
        { when: (b) => b.stance === "kirici", text: "Kırıcı Duruş açık: korumaların bozulur, şifan Yankı'ya gider. Bu turlarda vur." },
        { when: (b) => b.stance === "gozcu", text: "Gözcü Duruşu açık: sahaya giren karakter canının %35'ini kaybeder. Değişimden kaçın." },
        { when: (b) => b.stance === "irade", text: "İrade Duruşu açık: sersemletme, korkutma ve ATK/SPD düşürme işlemez. Zehir ve DEF düşürme işler." },
        { when: (b) => intentIs(b, "destek"), text: "Destek niyeti: Yankı bir duruşa geçiyor olabilir. Hangisi olduğunu hamlesinden sonra öğreneceksin." },
        { when: () => true, text: "Hep aynı şeyi yaparsan Yankı ona göre duruş alır. Tarzını değiştirmek onu boşa düşürür." },
      ],
    },
    {
      id: "yanki", title: "Yankı", short: "Her şey açık: öğrenen boss",
      brief: "Son dövüş. Yankı tam gücünde: 500 can, üç faz, kabuk değişimi, dört duruş ve 40. turdan sonra Tükeniş. Kararlarını pekiştirmeli öğrenmeyle eğitilmiş bir sinir ağı veriyor. Oyununu tur tur okur ve hangi tarzda oynadığını tahmin eder. Takımını kendin kur.",
      free: true, pick: 3, final: true,
      policy: "rl",
      tips: [
        { when: () => true, text: "Sağdaki panel Yankı'nın seni nasıl okuduğunu gösteriyor. Onu yanıltmak, onu yenmenin yolu." },
      ],
    },
  ];

  root.Levels = { LEVELS, HeavyBoss, StanceTeacher, ShellBoss };
})(typeof window !== "undefined" ? window : globalThis);
