# Motor kopyası, 22 Kasım 2026 (v21)

Bu klasör `shared/` savaş motorunun v21 kapanışındaki kopyasıdır (git `02c2b48`, dal `master`). Yalnız motorun ihtiyaç
duyduğu dosyalar alındı: `combat.js`, `combat-tables.js`, `combat-factors.js`, `combat-report.js`, `strike.js`, `units.js`,
`schema.js`, `i18n.js`, `admin1.js`.

Dosyalar elle değiştirilmez. `test/v22-hava-grubu.test.js` "notr" testleri yeni motorun raporunu bu kopyayla karşılaştırır:
hava grubu tanımlanmamış (embarked alanı olmayan) uçak gemisi ve uçak gemisiz her çatışma ve uzaktan vuruş raporu bayt bayt
aynı olmalıdır (SPEC-v22 0).

Kurgusal MUN kriz oyunu mekaniğidir; içindeki tablolar oyun dengesidir, gerçek silah verisi değildir.
