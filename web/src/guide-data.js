/* Turkish field guide. Keep the type chart in game_data.json: use the active
 * engine's multiplier in both directions, never infer defense from offense. */
(function (root) {
  "use strict";

  function matchups(data, type) {
    const bucket = { 0: "immune", 0.5: "weak", 1: "neutral", 2: "strong" };
    function group(multiplier) {
      const groups = { strong: [], weak: [], immune: [], neutral: [] };
      for (const other of data.types) groups[bucket[multiplier(other)]].push(other);
      return groups;
    }
    return {
      attack: group(other => data.type_multiplier(type, other)),
      defense: group(other => data.type_multiplier(other, type)),
    };
  }

  const entry = (id, name, short, detail) => ({ id, name, short, detail });
  const combo = (id, name, setup, type, short, detail) =>
    ({ ...entry(id, name, short, detail), setup, type });

  // Order follows findReaction in engine.js. The setup is on the target.
  const combos = [
    combo("elektrosok", "Elektroşok", "islak", "simsek", "×2 hasar · %30 Sersem şansı",
      "Dalga ile Su Sıçratma kullan. Volt’a geçip Şok ile vur. Islak silinir; hedef sersemlemese bile hasar ikiye katlanır."),
    combo("donma", "Donma", "islak", "buz", "Yankı’nın hızı −2 kademe",
      "Su Sıçratma’dan sonra Ayaz ile Buz Parçası kullan. Islak silinir. Yankı tur kaybetmez; başka bir durumu varsa veya İrade açıksa yavaşlamaz. Dondurucu Nefes hasar vermediği için komboyu başlatmaz."),
    combo("buhar", "Buhar", "islak", "ates", "×0,5 hasar · Islak silinir",
      "Su Sıçratma’dan sonra Kıvılcım yarı hasar verir. Hedefte Kök veya Zehir de varsa önce Buhar oluşur. Ateş hamleni saklamak daha iyi olabilir."),
    combo("alev_firtinasi", "Alev Fırtınası", "yanik", "hava", "Yanık +2 tur · Yanık hasarı iki katına çıkar",
      "Alev Dalgası ile Yanık tutarsa Esinti Darbesi kullan. Yankı her tur sonunda azami canının %6’sını kaybeder. Tekrarı süreyi uzatır ama hasarı bir daha katlamaz."),
    combo("orman_yangini", "Orman Yangını", "kok", "ates", "×2 hasar · Kök silinir",
      "Filiz ile Sarmaşık kullan, Kor’a geçip Volkan ile vur. Hedefte hem Kök hem Zehir varsa önce Kök tüketilir."),
    combo("zehirli_duman", "Zehirli Duman", "zehir", "ates", "Zehir sayacı +2",
      "Akrep ile Toksin tutarsa Kor’a geçip Kıvılcım kullan. Yankı’nın tur sonu hasarına azami canının %4’ü eklenir. Zehrin süresi uzamaz."),
    combo("tutulma", "Tutulma", "golge", "isik", "×1,5 hasar · Güçlendirmeleri siler",
      "Gece ile Gölge Örtüsü kullan, Şafak’a geçip Işın ile vur. Gölge silinir. Vuruştan sonra hedefin yalnızca artıdaki saldırı, savunma ve hız kademeleri sıfırlanır."),
  ];

  const statuses = [
    entry("yanik", "Yanık", "4 tur · Saldırı −%25",
      "Kor’un Alev Dalgası %30 şansla yakar. Her tur sonunda azami canın %6’sı gider; Yankı’da bu oran %3. Hava ile vurursan Alev Fırtınası oluşur."),
    entry("zehir", "Zehirli", "5 tur · Hasar her tur artar",
      "Tur sonunda azami canın önce %4’ü, sonra %8’i, %12’si… gider. Yankı’da %2, %4, %6… Akrep’in Toksin veya Zehir İğnesi ile zehirlediği hedef iyileşemez."),
    entry("sersem", "Sersem", "3 tur · %30 hamle kaçırma şansı",
      "Her hamle denemesinde ayrı kontrol edilir. Volt’un Gök Gürültüsü ve Elektroşok %30, Kadim’in Ejder Nefesi %20 şansla sersemletmeyi dener."),
    entry("donmus", "Donmuş", "Bir hamleyi engeller · Yankı’da hız −2",
      "Donan karakter bir sonraki hamlesini kaçırıp çözülür, ardından kısa süre tekrar donamaz. Yankı donmaz; hız kademesi düşer. Ayaz’ın Dondurucu Nefes hamlesinin şansı %25."),
    entry("kafa", "Kafa Karışık", "2–4 tur · 1/3 olasılıkla kendine vurur",
      "Medyum’un Kafa Karıştır hamlesiyle uygulanır. Hedef seçtiği hamle yerine kendine vurabilir. Kendi saldırısı arttıkça veya savunması düştükçe daha çok hasar alır."),
    entry("korku", "Korku", "2 tur · Destek ve koruma seçilemez",
      "Hortlak’ın Korkut hamlesi Yankı’nın yeni duruş seçmesini engeller. O tur önceden seçtiği hamleyi veya süren duruşunu iptal etmez. Saldırı, kontrol ve kabuk değişimi hâlâ mümkün."),
  ];

  const marks = [
    entry("islak", "Islak", "4 tur · Şimşek, Buz veya Ateş ile tetiklenir",
      "Dalga’nın Su Sıçratma vuruşu bırakır. Şimşek hasarı katlar, Buz Yankı’yı yavaşlatmayı dener, Ateş yarı hasar verir. İlk reaksiyon işareti siler."),
    entry("kok", "Kök", "3 tur · Karakter değişimini engeller",
      "Filiz’in Sarmaşık hamlesi bırakır. Yankı’nın kabuk değiştirmesine engel olmaz. Ateş ile vurup Orman Yangını oluşturabilirsin."),
    entry("golge", "Gölge", "3 tur · Hız −1 kademe",
      "Gece’nin Gölge Örtüsü bırakır. Yavaşlama işarete bağlıdır. Işık ile vurursan Tutulma oluşur ve Gölge silinir."),
  ];

  const stances = [
    entry("yansitma", "Yansıtma", "4 tur · Kademe artışlarını Yankı alır",
      "Güç Topla gibi kendini güçlendiren hamleler sana değil Yankı’ya yarar. Şarj ve Kuyruk Rüzgarı kademe artışı sayılmaz."),
    entry("kirici", "Kırıcı", "4 tur · Koruma bozulur, şifa Yankı’ya gider",
      "Koruma hamlelerin boşa çıkar. İyileşme, can emme ve pasif şifa da Yankı’yı besleyebilir. Saldırıya geç."),
    entry("gozcu", "Gözcü", "4 tur · İsteğe bağlı değişimde %35 can kaybı",
      "Sahaya gönderdiğin karakter azami canının %35’ini kaybeder. Bayılanın yerine gelene bu ceza yok. Yankı’nın vuruşlarına karşı ×0,5 direnç ×1 olur; ×0 bağışıklık korunur."),
    entry("irade", "İrade", "4 tur · Kontrol etkilerinin bir kısmını engeller",
      "Kafa Karışık, Korku, Sersem, Donmuş ve doğrudan saldırı ya da hız düşürme işlemez. Yanık, Zehir, işaretler ve savunma düşürme hâlâ işe yarar. Mevcut durumları temizlemez."),
  ];

  const rules = [
    entry("types", "Tür çarpanları", "Hamlenin türü → hedefin türü",
      "×2 iki kat, ×1 normal, ×0,5 yarım, ×0 hiç hasar yok. Kendi türünde vurmak ayrıca ×1,25 verir. Tür bağışıklığı, Toksin gibi hasarsız hamleleri veya Pençe’nin Karşı Saldırı hamlesini engellemez."),
    entry("reaction", "Kombo kurmak", "Önce hedefi hazırla, sonra hasar veren hamleyle vur",
      "Hazırlayan ve vuran farklı karakterler olabilir. Tek vuruşta tek reaksiyon oluşur. Tür ve kombo çarpanları çarpılır: ×2 ile ×2 birlikte ×4 eder. Bağışık hedefte reaksiyon oluşmaz."),
    entry("status", "Durum ve işaret farkı", "Tek durum · Aynı anda birden fazla işaret",
      "Bir durum bitmeden yenisi tutmaz. İşaretleri yenileyebilirsin. Süreler uygulandığı tur dâhil her tur sonunda azalır; yedekte durur. Panzehir ve Arınma Yağmuru kullananın durumunu ve işaretlerini temizler."),
    entry("resist", "Yankı’nın direnci", "Aynı duruma her başarıda +15 puan · En çok %60",
      "Her durumun direnci ayrı tutulur. İlk zehirden sonra bir sonraki Toksin’e %15 direnebilir. Donma bunun dışında: Yankı’da bir hız düşüşüne dönüşür."),
    entry("order", "Hamle sırası", "Değişim → duruş → koruma → hızlı → normal → ağır",
      "Öncelikler eşitse hızlı olan önce oynar, hız da eşitse sıra rastgele belirlenir. Karşı Saldırı geç çalışır ve o tur alınan vuruş hasarının 1,5 katını geri verir."),
    entry("energy", "Takım enerjisi", "4 ile başlar · Tur sonunda +2 · En fazla 10",
      "Enerjiyi takım paylaşır. Karakter değiştirmek bir turunu alır ama enerji harcamaz. Hafif hamleler ücretsizdir. Kıyamet isabet ederse Kadim sonraki tur toparlanır."),
    entry("stage", "Kademeler", "ATK saldırı · DEF savunma · SPD hız",
      "Kademeler −3 ile +3 arasında kalır. +1 değeri 1,5 ile çarpar, −1 ise 1,5’e böler. +2 iki kat, −2 yarı değerdir. Karakter sahadan çıkınca kademeleri ve Şarj sıfırlanır."),
    entry("protection", "Koruma", "Art arda başarı: %100 → %50 → %25",
      "Her başarılı koruma bir sonrakinin şansını yarıya indirir. Araya başka bir hamle koy. Kırıcı veya Tükeniş sırasında koruma çalışmaz."),
    entry("field", "Şarj ve Kuyruk Rüzgarı", "Volt’a ×2 Şimşek · Takıma +1 hız",
      "Şarj, Volt’un sonraki Şimşek vuruşunu ikiye katlar. Esinti’nin Kuyruk Rüzgarı 3 tur boyunca sahadaki takım üyesine bir hız kademesi verir."),
    entry("intent", "Niyet ve duruş", "Niyet hamle kategorisini gösterir",
      "Medyum sahadaysa saldırının türünü de görürsün. Tahmin Vuruşu türsüzdür; kendi isteğinle değişirsen ×1,5 vurur. Yeni duruş eskisinin yerini alır ve ilk turu seçildiği turdur."),
    entry("shell", "Yankı’nın kabuğu", "Finalde %60 ve %25 canda yeni faz",
      "Faz 2’den itibaren Yankı 3 enerji ve bir tur harcayarak tür değiştirebilir. Sonra 3 tur bekler. Kademeleri sıfırlanır, durum ve işaretler kalır. Hızlı bir vuruş eski kabuğa denk gelebilir."),
    entry("end", "Tükeniş", "40. turdan itibaren koruma ve şifa yok",
      "Karakterlerin korunamaz veya iyileşemez. Kırıcı’dan farklı olarak Tükeniş tek başına şifanı Yankı’ya aktarmaz."),
  ];

  const api = { matchups, combos, statuses, marks, stances, rules };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.GuideData = api;
})(typeof window !== "undefined" ? window : globalThis);
