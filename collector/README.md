# Yankı V2: isteğe bağlı zafer arşivi

Varsayılan statik sürümde sunucuya gönderim **kapalı**. Tarayıcıda görünen son 20
zafer, sunucu açıldığında geriye dönük gönderilmez. Yalnızca finali kazanan ve
o maç için **Bu özeti paylaş** düğmesine basan oyuncu gönderim yapabilir.
GitHub Pages tek başına bu servisi çalıştıramaz. Oyun, servis olmasa da çalışır.

## Sunucu kurulumu (oyun yöneticisi)

1. Bu proje için ayrılan **private** depo: `LilPulak/adaptive-boss-yanki-data`.
   Başlangıç commit'i ve yazılabilir varsayılan dalı olsun. Actions ve gereksiz
   entegrasyonları kapat; görünürlük değişimini kısıtla. Yalnız bu depoya erişen
   süreli, ince kapsamlı GitHub anahtarına Contents yazma ve Metadata okuma
   izni ver. Tarayıcıya, repoya veya derleme çıktısına asla ekleme.
2. Çevrimdışı olarak en az 3072 bit RSA anahtar çifti üret. Sunucuya **yalnızca
   açık anahtarı** PEM biçiminde ver. Özel anahtarı V2 verisini işleyecek kişide,
   şifreli ve kaynak kodun dışında tut. Her arşiv dönemi için ayrı anahtar kullan.
3. Proje kökünde izole bir Python ortamında
   `python -m pip install -r collector/requirements.txt gunicorn` çalıştır.
   Sunucunun sır yönetiminde şu ortam değişkenlerini tanımla:

   - `YANKI_ORIGIN`: tam HTTPS oyun kökeni, ör. `https://oyun.example` (sonunda / yok).
   - `YANKI_REPO`: `LilPulak/adaptive-boss-yanki-data`.
   - `YANKI_TOKEN`: yukarıdaki sınırlı GitHub anahtarı.
   - `YANKI_PUBLIC_KEY_FILE`: sunucuya bağlı açık PEM dosyasının yolu.

4. Örneğin Linux'ta `gunicorn --bind 127.0.0.1:8001 collector.app:application`
   çalıştır. Aynı HTTPS kökeninde yalnız `web/` dizinini statik sun; sadece
   `POST /api/yanki-wins` yolunu WSGI sunucusuna ilet. Origin başlığını koru,
   CORS açma. İstek boyutunu 2 KiB, gönderim hızını ve toplam yazma sayısını
   vekil sunucuda sınırla; gövde, IP, çerez ve istemci başlıklarını loglama.
   GitHub yazımlarını düşük hacimle sınırla; her maç bir commit oluşturur.
5. Test: `python -m unittest discover -s tests -p test_collector.py` (sahte
   kayıtlar; GitHub'a bağlanmaz). Saklama süresi, silme başvurusu ve veri
   sorumlularını oyunculara açıkla. Ancak sonra dağıtılan HTML'nin head kısmına
   `<meta name="yanki-wins" content="enabled">` ekle. Devre dışı bırakırken
   bu etiketi kaldır, sunucu yolunu kapat ve erişim anahtarını iptal et.

## Veri biçimi ve sınırlar

JSON gövdesi: `consent:true`, `version:1`, `boss:"yanki"`, `winner:"player"`,
`playerId` ve `runId` (rastgele 128 bit, 32 küçük hex karakteri), `team`
(üç farklı karakter kodu), `turns` (1–256), `style` (Yankı'nın dört tahmininden
biri), `counts` (hafif, normal, hizli, agir, destek, kontrol, koruma, swap ve
recharge; negatif olmayan tam sayıların toplamı tur sayısı). Başka alan alınmaz.
Sunucu her yazmadan önce tam depo adını ve özel görünürlüğünü doğrular. Yeni
kayıt 201, aynı oyuncu ve maç kodu zaten varsa 200, ikisinde de
`{"stored":true}`. Yeniden deneme mevcut kaydı değiştirmez. Hata halinde
`stored:false`; istemci kendiliğinden tekrar göndermez.

Dosya yolu `wins/v1/<ilk iki hex>/<sha256(playerId + runId)>.json`.
Zarfın `format:1` sürümünde üç alan standart Base64'tür. Çevrimdışı okuma:
`key` alanını RSA-OAEP (SHA-256, MGF1/SHA-256, etiket yok) ile çöz; çıkan
AES-256-GCM anahtarı ve `nonce` ile `ciphertext` alanını doğrula ve çöz
(ek doğrulama verisi: depoya göre tam dosya yolunun UTF-8 baytları, başta / yok).
Örnek: testteki `test_only_ciphertext_sent_and_roundtrips`. İçerik geçerli
gövde ve `source:"unverified-browser"` alanıdır. Bunlar doğrulanmış zaferler
değildir. İstemci sonuç uydurabilir; Origin kontrolü kimlik doğrulamaz.
V2 analizinde aykırı ve tekrarlı örnekleri filtrele, aynı tarayıcının maçlarını
eğitim ve test kümelerine dağıtma. Kazananlar ve gönüllüler tüm oyuncuları
temsil etmez. Ham hamleler, maç günlüğü veya hesap adı saklanmaz.

Oyuncu kodu yalnız paylaşımda oluşturulur; tarayıcı verilerini temizlemek yeni
bir kod üretir, sunucudaki eski kayıtları silmez. Kodlar takma kimliktir,
anonimlik garantisi değildir. Sunucu gönderim sırasında özeti açık görür;
GitHub ve depo okuyucuları şifreli dosyaların zamanını ve sayısını görebilir.
Dosya silmek Git geçmişini veya yedekleri silmez. Saklama süresi bittiğinde
ayrı arşivi, kopyalarını ve ilgili özel anahtarın tüm yedeklerini kaldır.
Tekil silme garantisi gerekiyorsa Git arşivini etkinleştirme; uygun silme
politikası olan bir veri tabanı kullan.

Yetkili çevrimdışı dışa aktarma:
`python -m collector.export_training /yerel/ozel-arsiv --private-key-file /guvenli/yanki.pem --out /guvenli/yanki-v2.jsonl`.
Şifreli özel anahtarın parolası etkileşimli olarak sorulur. Çıktı ham kodları
almaz; eğitim/test bölümü için `player_group` sağlar. Çıktıyı Git'e ekleme.
