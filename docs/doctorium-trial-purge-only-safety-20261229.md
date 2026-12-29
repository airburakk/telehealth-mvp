# Doctorium: eski deneme hesabı silme koruması — 29.12.2026

Kapsam: yalnız otomatik **deneme hesabı imhasının** ve **imha bildiriminin** durdurulması. Mevcut üretim tabanı 73d3a3fa12bd1ef287decac87010bc00e0662b5e. Üyelik erişim kilidi (LOCKED), 7/3/1 gün hatırlatma, süre doldu bildirimi, branş hatırlatması, ayrı üç yıllık doğrulanmış üyelik terk edilmiş hesap politikası, kullanıcı kendi hesabını kapatma, mesleki belge imhası, AURA klinik güvenlik ve hukuki v4 metinleri **değişmez**. Yeni üyelik modeli ve sözleşme sürümü bu değişikliğin kapsamı dışındadır. Tarihsel süre/imha damgalarına dokunulmaz.

- Otomatik deneme süpürmesinde purge-notice hem gönderim hem işaret listelerinden çıkarılır; aynı turda hak edilen olağan uyarılar aynen devam eder. Eski `purge-notice@` kayıtları silinmez.
- Eski imha çağrısı kaldırılır, doğrudan `purgeTrialAccount` giriş noktası veri katmanından önce hata verir. `closeAccountRows` ve terk edilmiş hesap işlemi değişmez.
- Admin üyelik satırları ve yönetim panosu gelecekte silme tarihi veya ihbar tahmini göstermez; tarihsel gönderilmiş ihbar kayıtları ve kalan olağan deneme süresi korunur. Ortam değişkeni veya migration gerekmez. Korumalı mevcut cron rotası ve programı aynı. Erişimi olan rutin cron sonucu `purgeRetired: true` ve kalıcı audit detayında `trial-purge-retired=1`; `imha-bildirimi=0 silinen=0` olmalı. Normal reminder/branş sayaçları gerçek değerlere göre değişir.

## Yayına alma kapıları (bu dosya yetkilendirme değildir)

1. Uzak repo ana SHA ile prod AURA/Doctorium deployment SHA'larını tekrar karşılaştır. Korumayı sadece ayrı dal/PR ve bu taban üzerine taşı. Başka değişiklikleri bu PR'a karıştırma. Kanonik branch üretim kurallarına uygun yetkili GitHub erişim/CI gerektirir. Yerel etiket, PR ve gerçek CI birbirinin yerine geçmez.
2. Preview/CI synthetic fixtures ile yeni cron davranışı: 7/3/1, süre sonu ve lock değişmedi; yeni veya eski bildirimli imha adayında otomatik silme yok, imha bildirimi ve işareti yok, doğrudan çağrı fail-closed. Branş uyarısı hata izolasyonu ve cron kimlik doğrulaması korunur; gerçek üyeye test e-postası gönderilmez, gerçek cron elle tetiklenmez.
3. Gerçek CI ve açma yetkisi doğrulandığında her iki prod deployment'ını ayrı doğrula; cron AURA deployment'ı üzerinden yürür. Eski deployment adresine/scheduler'a canlı cron teslimi kalmamalı; **eski kodu çalıştırarak test etmeyin**. Yeni cron doğal 10.20 koşusunda okunan audit toplamı marker + sıfır imha/ihbar kanıtı verir; doğrudan gerçek cron tetikleme, deneme bildirimi veya branş e-postasını tekrar gönderebilir.
4. Bu koruma mevcut erişim kilidini kaldırmaz. Üretim deneme kayıtlarına ilişkin sayı ve zamanlamalar, gerekiyorsa yalnız yetkili salt-okunur gözlemle doğrulanmalıdır; bu belge üretim hesabı verisi içermez.
5. Rollback gerekiyorsa **korumasız eski koda dönülmemeli**. Yeni sürümde ayrı bir hata oluşursa yalnız alakasız bileşeni geri al, imha korumasını koruyan ileri düzeltme kullan. Hiçbir silme/uyarı damgasını geriye dönük değiştirme.

## Yerel kanıt

Tam birim suite, TypeScript ve değişen dosyalar lint yerel; gerçek CI, e2e, canlı veri, üretim değişimi yok. Tests synthetic yalnızca.
