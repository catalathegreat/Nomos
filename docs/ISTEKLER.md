# Kullanıcı istekleri (kabul ölçütü)

Bu dosya kullanıcının istediklerinin tam listesidir. Denetimler buna göre yapılır.

## 1. İlk istek (1 Kasım 2026, özet değil madde madde)

- Rol: MUN Kriz Komiteleri (Crisis Committees / JCC) için Google My Maps kolaylığında, komuta-kontrol ve "Savaş Sisi"
  görünürlüklü web uygulaması.
- Kriz Masası (admin) ücretsiz oturum açar; ülke sınırlarını değiştirir, yeni devlet/kurtarılmış bölge kurar, askerî
  birlik, üs, diplomatik kriz noktası, cephe hattı yerleştirir; her delege/fraksiyon için kullanıcı adı + şifreli
  profiller oluşturur; HER öğenin (ikon, sınır, bölge, cephe hattı, not) hangi profillerce görüleceğini seçer.
  Delege girişinde yalnız izinli istihbaratı görür (salt okunur ya da izin verilirse etkileşimli).
- Teknik: Leaflet + Leaflet-Geoman (düğüm sürükleme, poligon bölme/birleştirme).
- Altlıklar: OSM Standard, Esri World Street Map, Esri World Imagery (uydu + etiket hibrit), CartoDB Dark Matter (komuta
  merkezi) arasında anlık geçiş; sınırsız/etiketsiz altlık + özelleştirilebilir yerleşim yeri katmanı.
- Ülke sınırları: Natural Earth GeoJSON; admin ülkeye tıklayınca ad değiştirme, renk/sınır kalınlığı/opaklık, düğüm
  sürükleyerek ilhak/sınır kayması, bölünme (split), sıfırdan yeni devlet poligonu çizme.
- İkon kütüphanesi: Kara (piyade, zırhlı/tank tugayı, topçu, hava savunma/SAM, özel kuvvetler, milis/gerilla, sınır
  karakolu, lojistik üs), Hava & Deniz (hava üssü, savaş uçağı filosu, İHA/SİHA, deniz üssü, uçak gemisi görev grubu,
  denizaltı, deniz ablukası hattı), Siyasi/Ekonomik/Kriz (başkent, büyükelçilik/konsolosluk, güvenli ev, protesto/isyan,
  terör saldırısı/patlama, suikast, mülteci kampı, petrol/doğalgaz sahası, boru hattı, nükleer tesis, siber saldırı).
  Her ikona renk, büyüklük (tabur, tugay, tümen, kolordu), başlık/açıklama.
- Oturum: ana ekranda "Yeni Kriz Oturumu Oluştur (Admin)" ve "Oturuma Katıl (Delege/Gözlemci)"; anlık senkron
  (Node.js + Express + Socket.io + JSON DB) ya da şifreli JSON/GeoJSON proje dosyası indir/yükle.
- Profiller (RBAC): admin panelinde "Profiller / Delegeler" sekmesi, sınırsız profil (ör. savunma_bakani/1234),
  "Fraksiyon/Kabine Grupları" (Kabine A, Kabine B, NATO Üyeleri).
- Görünürlük matrisi: her öğede visibility { isPublic, allowedProfiles, allowedGroups }; sağ panelde
  "Herkese Açık", "Sadece Admin (Backroom Özel)", "Seçili Profiller Görsün" + profil onay kutuları + Tümünü Seç / Temizle.
- "View As" modu: üst bardaki açılır menüden "Şu Delege Olarak Gör" ile o delegenin ekranını anında test etme.
- Tema: koyu, ciddi, taktik (#0f172a / #18181b), kırmızı #dc2626 ve kehribar vurgular, okunaklı mono/sans.
- Sol panel (My Maps tarzı): katman oluşturma, gizle/göster, katman bazlı toplu görünürlük atama.
- Üst araç çubuğu: seçim, ikon ekleme, poligon/bölge, cephe/harekât oku, sınır düzenleme modu, mesafe/menzil ölçer
  (cetvel ve km cinsinden yarıçap çemberi).
- Sağ panel: ad, ayrıntılı kriz açıklaması, koordinatlar, görsel/fotoğraf URL'si, profil görünürlük listesi.
- Çıktı: modüler, eksiksiz, TODO/yer tutucu yok; önce veri şeması ve dosya yapısı, sonra çalıştırılabilir kod.
- Örnek eski haritalar: `ornekler/lebanon.kml`, `ornekler/algeria.kml` (kullanıcının My Maps haritaları).

## 2. Sonraki kararlar (aynı gün)

- Uygulamanın adı: **Zorby Map**.
- Askerî semboller NATO standardı değil; diğer sembollerle uyumlu, birim türünü anlatan semboller.
- Renk sisteminde dost/düşman/tarafsız gibi kavramlar YOK. Delegeler karşı taraftan, aynı taraftan ya da aynı ülkedeki
  iki farklı grubun milisleri olabilir. Renk çok ayrıntılı ama anlamsız: yalnız renk.
- ANA KURAL: platformdaki HER ŞEY hem Türkçe hem İngilizce.
- İkonlar: ayrıntılı özel askerî ve siyasi semboller + Google My Maps'te hazır bulunan bütün ikonlar. My Maps ikon
  şeması ve şekli korunur, üstüne eklenir. Harita sokak sokak, bina bina ayrıntılı olmalı.

Ayrıntılı teknik sözleşme: `docs/SPEC.md`, `docs/SPEC-v2.md`.
