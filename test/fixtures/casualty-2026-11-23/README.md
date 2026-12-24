# Bilanço kopyası, 23 Kasım 2026 (v22)

Bu klasör `shared/casualty.js` dosyasının hava grubu bilançosundan önceki kopyasıdır (git `44c7e7a`, dal `master`). Tek
değişiklik dört `import` satırıdır: kopya `shared/` dışında durduğu için yollar `../../../shared/...` olarak yazıldı. İçe
aldığı modüller (`civil.js`, `units.js`, `bulletin-text.js`, `bulletins.js`) bu işte değişmedi.

Dosya elle değiştirilmez. `test/v22-bilanco-hava.test.js` yeni bilançoyu bu kopyayla karşılaştırır: hava grubu taşımayan
her rapor için (eski raporlar, v21 soyut hava gruplu raporlar) `tallyReports` sonucu, `tallyText` metni ve kronoloji
tablosu bayt bayt aynı olmalıdır (SPEC-v22 2.10).

Kurgusal MUN kriz oyunu mekaniğidir; sayılar oyun puanıdır, gerçek veri değildir.
