# Motor kopyası, 9 Kasım 2026

Bu klasör `shared/` savaş motorunun 9 Kasım 2026 gece turu öncesindeki kopyasıdır (git `804560a`). Yalnız motorun ihtiyaç
duyduğu dosyalar alındı: `combat.js`, `strike.js`, `units.js`, `schema.js`, `i18n.js`, `civil.js`.

Dosyalar elle değiştirilmez. `test/v8-esdeger.test.js` yeni motorun raporunu bu kopyayla karşılaştırır: yeni denge
anahtarları kapalı ve yeni ikon alanları yokken rapor birebir aynı olmalıdır. Bilerek değişen yerler (hata düzeltmeleri
1-5 ve `summary.outcome`) o testte adıyla ve dar biçimde ayıklanır, ayrıntı `docs/SPEC-v8.md`.

Kurgusal MUN kriz oyunu mekaniğidir; içindeki tablolar oyun dengesidir, gerçek silah verisi değildir.
