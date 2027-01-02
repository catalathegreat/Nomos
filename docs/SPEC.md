# Zorby Map: teknik sözleşme (SPEC)

Bu belge modüllerin birbirine nasıl bağlandığını sabitler. Kodu yazan herkes buna uyar.
Arayüz dili Türkçe. Kod tanımlayıcıları İngilizce, yorumlar kısa Türkçe (ASCII olabilir).

Zorby Map, MUN kriz komiteleri için çok kullanıcılı, savaş sisi görünürlüklü bir harita uygulamasıdır.
Kriz Masası (admin) oturum açar, profiller oluşturur, haritaya öğe koyar ve her öğenin kimlere
görüneceğini seçer. Delegeler yalnız kendilerine izin verilenleri görür. Gizli veri delegenin
tarayıcısına HİÇ gitmez: süzme sunucuda yapılır (`shared/visibility.js`).

## 0. Hazır olan çekirdek (DEĞİŞTİRME, yalnız kullan)

| Dosya | Görev |
|---|---|
| `shared/schema.js` | sabitler, `normalizeItem/Layer/Group/CountryOverride/Visibility`, `newId`, `joinCode`, `publicProfile`, `seedLayers` |
| `shared/visibility.js` | `filterStateFor(state, profile)`, `canSeeEntity`, `canEditEntity`, `viewOfItem`, `viewOfLayer`, `effectiveVisibility`, `isAdmin` |
| `public/js/store.js` | istemci durumu, olaylar (`change`, `selection`, `tool`, `viewAs`, `layerToggle`, `connection`, `kicked`, `authFailed`) |
| `public/js/api.js` | `api.*` REST, `connectSocket`, `disconnectSocket`, `op(kind, payload)`, `saveAuth/loadAuth/clearAuth` |
| `public/js/ui.js` | `el`, `clear`, `toast`, `modal`, `confirmBox`, `promptBox`, `download`, `pickFile`, `debounce`, `fmtLatLng`, `fmtTime`, `guard`, `escapeHtml` |
| `public/index.html` | DOM iskeleti (id'ler aşağıda) |

Bu dosyalarda gerçek bir hata bulursan düzeltebilirsin ama imzayı değiştirme ve raporunda belirt.

## 1. Dosya yapısı ve sahiplik

```
server/index.js        [S] express + socket.io açılışı, statik yollar, LAN IP yazdırma
server/db.js           [S] oturum JSON kalıcılığı: data/sessions/<id>.json, atomik yazım, debounce
server/auth.js         [S] scrypt şifre özeti, jeton üretimi/doğrulaması
server/routes.js       [S] REST uçları
server/realtime.js     [S] socket kimlik doğrulama, op işleme, profil bazlı yama yayını
server/ops.js          [S] op'ların doğrulanması ve duruma uygulanması (saf fonksiyonlar, test edilebilir)
test/*.test.js         [S] node:test; görünürlük + uçtan uca socket testleri

public/js/main.js      [M] açılış, giriş ekranı, uygulama kabuğu, sekmeler, üst bar, view-as, dosya menüsü, durum çubuğu
public/js/map.js       [M] Leaflet haritası, pane'ler, altlıklar, etiket katmanı, yerleşim yeri katmanı
public/js/panels/layers.js    [M] sol panel: katman listesi + öğe hiyerarşisi + toplu görünürlük
public/js/panels/profiles.js  [M] sol panel: profiller ve fraksiyon grupları (admin)
public/js/panels/log.js       [M] sol panel: olay günlüğü + kriz turu anlık görüntüleri (admin)
public/css/base.css    [M] tema, düzen, paneller, formlar, modal, toast, giriş ekranı

public/js/render.js    [D] öğeleri Leaflet katmanlarına çizer, seçim vurgusu, sürükleme
public/js/draw.js      [D] üst araç çubuğu araçları (seç, ikon, poligon, çizgi, ok, menzil çemberi, etiket, cetvel, sınır düzenleme)
public/js/countries.js [D] Natural Earth ülke katmanı + admin değişiklikleri + düğüm düzenleme + bölme/birleştirme
public/js/panels/inspector.js [D] sağ panel: özellikler + görünürlük matrisi + editörler
public/css/map.css     [D] harita üstü öğeler, inspector, araç çubuğu, ok/etiket stilleri

public/js/icons.js     [K] ikon kataloğu (My Maps + Zorby özel SVG; bkz. SPEC-v2 C), Leaflet ikonu, ikon seçici modal
public/js/io/kml.js    [K] KML/KMZ yok, KML ve GeoJSON içe aktarma (Google My Maps göçü) + KML/GeoJSON dışa aktarma
public/js/io/project.js [K] proje dosyası dışa/içe aktarma (isteğe bağlı AES-GCM şifreli .zorby)
public/css/icons-io.css [K] ikon seçici, içe aktarma diyaloğu
public/img/favicon.svg [K]
```

Harici kütüphaneler global olarak yüklü: `L` (Leaflet 1.9.4), `L.PM` (Geoman free 2.20), (milsymbol v2de kaldırıldı),
`turf` (Turf 7.4), `io` (socket.io istemcisi). Derleme adımı yok; tarayıcı ES modülleri.
Statik yollar (sunucu sağlar):

| URL | Kaynak |
|---|---|
| `/` | `public/` |
| `/shared/` | `shared/` |
| `/vendor/leaflet/` | `node_modules/leaflet/dist/` |
| `/vendor/geoman/` | `node_modules/@geoman-io/leaflet-geoman-free/dist/` |
| `/vendor/turf/` | `node_modules/@turf/turf/` (turf.min.js) |
| `/data/` | `public/data/` (countries-50m.geojson, places.json) |

## 2. Veri modeli (sunucudaki oturum dosyası)

```jsonc
{
  "id": "s_xxxxxxxxxxxx", "name": "Lübnan Krizi JCC", "code": "K7P2QX",  // katılım kodu
  "createdAt": 0, "updatedAt": 0, "rev": 0,                              // rev her op'ta +1
  "settings": { "center": [33.5, 35.7], "zoom": 6, "baseLayer": "carto-dark", "labels": true,
                "places": { "enabled": true, "minPop": 50000 } },
  "profiles": [ { "id": "p_..", "username": "savunma_bakani", "displayName": "Savunma Bakanı",
                  "role": "admin|delegate|observer", "passHash": "scrypt$<salt>$<hash>",
                  "groupIds": ["g_.."], "canEdit": false, "color": "#2563eb", "createdAt": 0 } ],
  "groups":   [ { "id": "g_..", "name": "Kabine A", "color": "#f59e0b" } ],
  "layers":   [ { "id": "l_..", "name": "Askeri Birlikler", "order": 1, "locked": false,
                  "visibility": { "mode": "admin", "isPublic": false, "allowedProfiles": [], "allowedGroups": [] } } ],
  "items":    [ /* Item */ ],
  "countries": { "TUR": /* CountryOverride */ },
  "snapshots": [ { "id": "n_..", "name": "Tur 3 sonu", "createdAt": 0, "by": "p_..",
                   "data": { "layers": [], "items": [], "countries": {} } } ],
  "log": [ { "t": 0, "by": "p_..", "byName": "Kriz Masası", "action": "item:create", "target": "i_..", "title": "3. Zırhlı Tugay" } ],
  "tokens": [ { "hash": "<sha256>", "profileId": "p_..", "createdAt": 0 } ]
}
```

### Item (`normalizeItem` üretir)

```jsonc
{
  "id": "i_..", "type": "marker|polygon|line|arrow|circle|label", "layerId": "l_..",
  "title": "3. Zırhlı Tugay (Gizli Yığınak)", "description": "çok satırlı düz metin",
  "imageUrl": "https://...", "status": "active|damaged|disorganized|destroyed|unverified|planned",
  "geometry": { "type": "Point|LineString|MultiLineString|Polygon|MultiPolygon", "coordinates": [] }, // GeoJSON, [lng, lat]
  "style": { "color", "fillColor", "fillOpacity", "opacity", "weight", "dashArray", "fontSize", "textColor", "haloColor" },
  "visibility": { "mode": "inherit|public|admin|custom", "isPublic": false, "allowedProfiles": [], "allowedGroups": [] },
  "editors": ["p_.."],          // bu öğeyi taşıyıp düzenleyebilen delegeler (etkileşimli izin)
  "createdBy": "p_..", "createdAt": 0, "updatedAt": 0,
  // tipe özel:
  "icon": { "key": "armor", "affiliation": "friend|hostile|neutral|unknown|custom", "echelon": "brigade",
            "size": 36, "color": "", "headquarters": false },          // marker
  "radiusKm": 300,              // circle (merkez = Point)
  "arrowHead": "end|both",      // arrow (LineString, uç son noktada)
  "kind": "region|state|zone"   // polygon: bölge / yeni devlet / askeri bölge
}
```

Delegeye giden öğede `visibility`, `editors`, `createdBy` SİLİNİR; yerine `canEdit` ve `mine` (boolean) eklenir.

### CountryOverride (`normalizeCountryOverride`)

Natural Earth ülkesi (`public/data/countries-50m.geojson`, `feature.id` = `properties.code` = ADM0_A3, ör. `TUR`, `LBN`, `ISR`, `SYR`)
üzerinde yapılan değişiklik. Değişikliği olmayan ülke ham haliyle (varsayılan stil) herkese görünür.

```jsonc
{ "code": "LBN", "layerId": "l_..", "name": "Lübnan Halk Cumhuriyeti", "description": "",
  "style": { ... }, "geometry": null /* ya da düzenlenmiş Polygon/MultiPolygon */,
  "hidden": false /* true: ülke haritadan kalkar (ilhak, birleşme) */, "visibility": { ... } }
```

Delege, görünürlüğü kendisine açık OLMAYAN bir değişikliği görmez; o ülkeyi orijinal haliyle görür.
Böylece "gizli ilhak" yapılabilir.

### Görünürlük kuralı (`shared/visibility.js`)

- admin rolü her şeyi görür.
- Öğeyi oluşturan profil (`createdBy`) ve `editors` içindekiler öğeyi her zaman görür.
- `mode: inherit` → öğenin katmanının görünürlüğü kullanılır. Katmanın modu `public|admin|custom`.
- `public` herkes, `admin` yalnız Kriz Masası, `custom` yalnız `allowedProfiles` + `allowedGroups` üyeleri.
- Katman delegeye, içinde görebildiği en az bir öğe/ülke varsa ya da katmanın kendisi ona açıksa listelenir.
- Varsayılanlar güvenli taraftadır: yeni katman `admin`, yeni öğe `inherit`. Başlangıç katmanları `seedLayers()`.
- Gözlemci (`observer`) delege gibi süzülür ama hiçbir şey düzenleyemez.

## 3. REST uçları ([S])

Hepsi JSON. Hata: HTTP 4xx/5xx + `{ "error": "Türkçe mesaj" }`. Jeton: `Authorization: Bearer <token>`.

| Uç | Gövde | Yanıt |
|---|---|---|
| `POST /api/sessions` | `{ name, adminUsername, adminPassword, adminDisplayName }` | `{ sessionId, code, token, profile, sessionName }` |
| `POST /api/login` | `{ code, username, password }` (kod büyük/küçük harf duyarsız) | `{ sessionId, code, token, profile, sessionName }` |
| `GET /api/lookup?code=K7P2QX` | | `{ sessionId, name }` |
| `POST /api/logout` | (jeton) | `{ ok: true }` (jeton silinir) |
| `GET /api/sessions/:id/export` | (admin jetonu) | tam oturum JSON'u, `tokens` HARİÇ, `format: "zorby-map-project"`, `version: 1` |
| `POST /api/sessions/import` | `{ project }` | `{ sessionId, code, name }` yeni oturum, yeni id ve kod; profiller şifre özetleriyle korunur, en az bir admin profili zorunlu |
| `GET /api/health` | | `{ ok: true, name: "Zorby Map" }` |

Giriş denemeleri IP başına sınırlanır (ör. 10 dk'da 30 hatalı deneme). Şifre: `crypto.scrypt`, sabit zamanlı karşılaştırma.
Jeton: 32 bayt rastgele, dosyada yalnız sha256 özeti tutulur (sunucu yeniden başlasa da oturum düşmez).

## 4. Socket.io protokolü ([S] sunucu, istemci tarafı `api.js`'de hazır)

Bağlantı: `io({ auth: { token } })`. Geçersiz jeton → `connect_error` mesajı `auth: ...`.
Bağlanınca soket `s:<sessionId>` ve `p:<profileId>` odalarına girer ve hemen `state` alır.

Sunucu → istemci:

- `state` : `filterStateFor(fullState, profile)` sonucu. `fullState` tel biçimi:
  `{ session: {id,name,code,settings,rev,createdAt}, me, profiles: publicProfile[], groups, layers, items, countries, log (son 300, yalnız admin), online: [profileId] (yalnız admin) }`
- `patch` : `{ rev, items:{upsert:[],remove:[ids]}, layers:{upsert,remove}, countries:{upsert,remove:[codes]}, profiles:{upsert,remove}, groups:{upsert,remove}, session:{...}, log:[yeni kayıtlar], online:[...] }`
  (alanların hepsi isteğe bağlı). Her soket İÇİN AYRI hesaplanır: değişen her varlık için önceki ve sonraki görünürlük
  karşılaştırılır; görünür olmaya devam ediyor/oldu → upsert (o profile göre redakte), görünmez oldu → remove, hiç görmedi → hiçbir şey.
  Katman görünürlüğü, profil grubu/rolü, anlık görüntü geri yükleme gibi geniş etkili değişikliklerde etkilenen soketlere tam `state` yollanır.
- `kicked` : `{ reason }` profil silindi ya da şifresi değişti; istemci oturumu kapatır.

İstemci → sunucu: tek olay `op`, ack ile. `socket.emit('op', { kind, ...payload }, (res) => ...)`;
`res = { ok: true, data } | { ok: false, error }`.

| kind | payload | izin | data |
|---|---|---|---|
| `item:create` | `{ item }` | admin; `canEdit` delege (bkz. not) | `{ item }` |
| `item:update` | `{ id, patch }` | admin; delege yalnız `canEditEntity` ise ve yalnız `title, description, imageUrl, status, geometry, style, radiusKm, icon` | `{ item }` |
| `item:delete` | `{ id }` | admin; delege yalnız kendi oluşturduğunu | `{}` |
| `items:bulkUpdate` | `{ ids, patch }` (ör. görünürlük, katman taşıma) | admin | `{ count }` |
| `layer:create` | `{ layer }` | admin | `{ layer }` |
| `layer:update` | `{ id, patch }` (`name, order, locked, visibility`) | admin | `{ layer }` |
| `layer:delete` | `{ id, moveItemsTo? }` (yoksa içindeki öğeler silinir) | admin | `{}` |
| `layer:reorder` | `{ ids: [sıralı katman id'leri] }` | admin | `{}` |
| `layer:applyVisibility` | `{ id, visibility, resetItems: true }` katmanı ayarla, `resetItems` ise içindeki tüm öğeleri ve ülke değişikliklerini `inherit` yap | admin | `{ count }` |
| `country:update` | `{ code, patch }` (`name, description, style, geometry, hidden, visibility, layerId`) yoksa oluşturur | admin | `{ country }` |
| `country:reset` | `{ code }` değişikliği tamamen sil | admin | `{}` |
| `profile:create` | `{ username, password, displayName, role, groupIds, canEdit, color }` | admin | `{ profile }` |
| `profile:update` | `{ id, patch }` (`password` verilirse yeniden özetlenir ve o profilin jetonları silinir + `kicked`) | admin | `{ profile }` |
| `profile:delete` | `{ id }` (son admin silinemez; kendini silemez) | admin | `{}` |
| `group:create` / `group:update` / `group:delete` | `{ group }` / `{ id, patch }` / `{ id }` | admin | `{ group }` / `{}` |
| `session:update` | `{ patch }` (`name, settings`) | admin | `{ session }` |
| `bulk:import` | `{ layers: Layer[], items: Item[] }` öğelerin `layerId`'si bu listedeki ya da var olan katmanlara işaret eder | admin | `{ layers, items }` sayıları |
| `snapshot:create` | `{ name }` | admin | `{ snapshot: {id,name,createdAt} }` |
| `snapshot:list` | `{}` | admin | `{ snapshots: [{id,name,createdAt,itemCount}] }` |
| `snapshot:restore` | `{ id }` (geri yüklemeden önce otomatik "Geri yükleme öncesi" görüntüsü alınır) | admin | `{}` |
| `snapshot:delete` | `{ id }` | admin | `{}` |

Not (delege oluşturması): `canEdit` delege yalnız `marker|label|arrow|line|polygon|circle` oluşturabilir;
sunucu `createdBy = kendisi`, `visibility = { mode: 'custom', allowedProfiles: [kendisi] }` zorlar
(adminler zaten görür). Bu delegenin Kriz Masasına harita üzerinden direktif/not iletmesidir.
Sunucu her op'tan sonra `log`'a kayıt ekler (yalnız adminlere gider) ve `rev`'i artırır.

## 5. İstemci modül sözleşmeleri

Her modül `init(ctx)` dışa aktarır. `main.js` girişten sonra şu sırayla çağırır:

```js
const map = initMap(ctx)            // map.js, ctx.map olur
initCountries(ctx)                  // countries.js
initRender(ctx)                     // render.js
initDraw(ctx)                       // draw.js
initInspector(ctx)                  // panels/inspector.js
initLayersPanel(ctx); initProfilesPanel(ctx); initLogPanel(ctx)
```

`ctx = { map, store, op, api, ui }` (`ui` = ui.js modülünün tamamı). init'ler bir kez çağrılır; oturum değişince
sayfa yeniden yüklenir (`location.reload()`), yani modüller temizlik yapmak zorunda değil.

### map.js [M]

- `initMap(ctx)` → `L.Map` döner; `#map` içinde, `zoomControl` sağ altta, `L.control.scale` (metrik).
- Pane'ler (tam bu adlar ve z-index'ler): `zCountries` 350, `zLabelTiles` 380 (pointer-events: none), `zRegions` 400,
  `zLines` 420, `zPlaces` 450 (pointer-events: none), `zMarkers` 600, `zItemLabels` 620, `zMeasure` 700.
- Altlıklar (`BASEMAPS` dışa aktarılır): `osm` OSM Standard, `esri-street` Esri World Street Map, `esri-hybrid`
  Esri World Imagery + Esri Boundaries&Places referans katmanı, `carto-dark` CartoDB Dark Matter,
  `carto-dark-nolabels` CartoDB Dark Matter (etiketsiz), `carto-light-nolabels` CartoDB Positron (etiketsiz),
  `esri-imagery-clean` Esri World Imagery (etiketsiz), `esri-terrain` Esri World Shaded Relief/Topo.
  "Sınırsız/etiketsiz" seçenekler eski sınır çizgisi içermez.
- Etiket katmanı: etiketsiz altlıklarda kullanıcı `only_labels` döşemesini (CartoDB `dark_only_labels` / `light_only_labels`)
  ayrıca açıp kapatabilir (`zLabelTiles`).
- Yerleşim yeri katmanı (`zPlaces`): `/data/places.json` (alanlar `name,lat,lng,scalerank,pop,capital,country`).
  Yakınlaştırmaya göre süzülür (uzakta yalnız başkentler/büyük şehirler; yakında daha fazlası), en fazla ~400 etiket,
  ekran alanı içindekiler. Başkentler yıldızlı. Ayar: aç/kapa + en düşük nüfus. Bu katman sınır çizmez.
- Altlık seçimi `#basemap-container` içinde bir açılır menü; seçim `localStorage['zorby.basemap']`'e yazılır,
  yoksa `session.settings.baseLayer`. Admin "Oturum varsayılanı yap" diyebilir (`session:update`).
- `setStatusCoords`: fare hareketinde `#status-coords`'a `ui.fmtLatLng`, `#status-zoom`'a zoom yazar.

### countries.js [D]

- `/data/countries-50m.geojson` yükler, `zCountries` pane'inde `L.geoJSON` ile çizer. Varsayılan stil: ince gri sınır
  (`#94a3b8`, weight 0.8), dolgu yok (fillOpacity 0) ama tıklanabilir (fill: true, fillOpacity 0.001 ki tıklama tutsun).
- `store.view().countries[code]` varsa: ad, stil, `geometry` (varsa orijinal yerine), `hidden` uygular.
- Ülke etiketi: değişikliği olan ülkelerin yeni adı poligon merkezinde (`turf.pointOnFeature`) `zItemLabels`'da gösterilir.
- Tıklama: `store.select({ kind: 'country', id: code })`. Seçili ülke vurgulanır.
- Sınır düzenleme modu (araç `editBorders`, yalnız admin): seçili ülkenin geometrisini Geoman ile düzenlenebilir yapar
  (`layer.pm.enable({ allowSelfIntersection: false })`); "Kaydet" → `country:update { geometry }`, "İptal" → geri al.
- Bölme (split): kullanıcı ülke üzerinde bir çizgi çizer; Turf ile poligon ikiye bölünür (çizgiyi ince bir tampon
  poligonuna çevirip `turf.difference`). Büyük parça ülkede kalır, öbür parça yeni bir `polygon` öğesi (kind `state`)
  olarak `item:create` ile eklenir (ad: "<ülke> (ayrılan bölge)"). 
- Birleştirme (merge): seçili ülke + tıklanan ikinci ülke (ya da `polygon` öğesi) `turf.union` ile birleşir:
  ilkine `country:update { geometry }`, ikinci ülke `country:update { hidden: true }` (öğe ise `item:delete`).
- Dışa aktarılan yardımcılar: `getCountryFeature(code)` (orijinal feature), `getCountryName(code)` (görünen ad),
  `effectiveCountryGeometry(code)`.

### render.js [D]

- `store.on('change')` ve `store.on('layerToggle')` ile `view.items` → Leaflet katmanları. `full` ise hepsini yeniden kurar,
  değilse yalnız upsert/remove edilenleri.
- `marker`: `icons.leafletIcon(item)` ile `L.marker` (`zMarkers`). Başlık altında küçük etiket (izin varsa, `zItemLabels`).
- `polygon`: `L.geoJSON` (`zRegions`), `kind: state` ise poligon ortasına devlet adı etiketi.
- `line`: `zLines`. `arrow`: çizgi + uçta (ya da iki uçta) dolu üçgen ok başı (kendi hesabın: son iki noktanın açısına
  göre `L.polygon` ya da SVG); cephe/harekât oku görünümü (kalın, yarı saydam gövde).
- `circle`: `L.circle(center, radiusKm*1000)` (`zRegions`), merkezde küçük artı, kenarda "300 km" etiketi.
- `label`: `L.marker` + `L.divIcon` metin (fontSize, textColor, haloColor ile text-shadow) (`zItemLabels`).
- Durum görselleri: `destroyed` → gri + üstü çizili (ikon tarafı `icons.js`'de), `unverified` → kesikli çerçeve / "???" rozeti,
  `planned` → yarı saydam kesikli.
- Tıklama → `store.select({ kind: 'item', id })`; açılır kutu (popup) DEĞİL, sağ panel açılır. Fare üstünde başlık ipucu.
- Seçili öğe vurgulanır. `store.canEdit(item)` ve araç `select` iken: marker/label/circle sürüklenebilir
  (`dragend` → `item:update { geometry }`), poligon/çizgi/ok seçilince Geoman düzenleme açılır (düğüm sürükleme),
  `pm:edit` → debounce 400 ms → `item:update { geometry }`.
- Yerel gizli katmanlar (`store.isLayerShown`) çizilmez.
- Dışa aktarılan: `focusItem(id)` (haritayı öğeye uçur ve seç), `getItemLayer(id)`.

### draw.js [D]

- `#toolbar` içine araç düğmeleri koyar (ikon + kısa etiket + kısayol): Seç (V), İkon (M), Bölge/Poligon (P),
  Çizgi (L), Cephe Oku (A), Menzil Çemberi (C), Metin Etiketi (T), Cetvel (R), Sınır Düzenle (B, yalnız admin),
  Böl (S, yalnız admin), Birleştir (G, yalnız admin). `store.canAuthor()` false ise yalnız Seç ve Cetvel görünür.
- Geoman çizim kipleri: `map.pm.enableDraw('Polygon'|'Line'|...)`; `pm:create` → geçici katmanı sil →
  `item:create` (hedef katman: sol panelde etkin katman `store.activeLayerId` (yoksa ilk düzenlenebilir katman);
  `layers.js` bunu `store.activeLayerId = id; store.emit('activeLayer', id)` ile ayarlar).
- İkon aracı: haritaya tık → `icons.openIconPicker()` → seçilen spec ile `item:create`. Son seçilen spec hatırlanır,
  Shift+tık seçiciyi atlayıp sonuncuyu koyar.
- Menzil çemberi: merkeze tık → `promptBox('Yarıçap (km)')` → `circle`. Ayrıca sürükleyerek yarıçap.
- Cetvel: çok noktalı ölçüm, her segment ve toplam km (`turf.length`), `zMeasure` pane, `#status-measure`'a yazar,
  Esc temizler. Kaydedilmez. Yarıçap kipi: Alt+sürükle ile çember + km.
- Esc: aracı `select`'e döndürür ve çizimi iptal eder.
- `#map-hint`'e araç ipucu yazar ("Haritaya tıklayın...").

### panels/inspector.js [D]

- `store.on('selection')` → `#right-panel` açılır/kapanır. Seçili öğe ya da ülke için form:
  başlık, açıklama (çok satırlı, düz metin), durum, katman, tipe göre stil (renk, dolgu opaklığı, çizgi kalınlığı,
  kesikli), marker için ikon (önizleme + "Değiştir" → `icons.openIconPicker(spec)`), taraf/echelon/boyut,
  circle için yarıçap km, arrow için ok başı, polygon için tür, koordinatlar (Point ise lat/lng düzenlenebilir;
  diğerlerinde merkez + alan km² / uzunluk km), görsel URL'si (önizlemeli), oluşturan, son güncelleme.
- Görünürlük Matrisi (yalnız admin, view-as kapalıyken):
  radyo: `Katmandan devral (<katman adı>: <mod>)` / `Herkese Açık` / `Sadece Admin (Backroom)` / `Seçili Profiller ve Gruplar`;
  custom seçiliyse gruplar ve profiller için onay kutuları + "Tümünü Seç" / "Temizle"; altında
  "Bu öğeyi görenler: N profil" özeti ve isim listesi (`canSeeEntity` ile hesapla).
- Etkileşim izni (yalnız admin): "Bu öğeyi düzenleyebilir/taşıyabilir" delege onay kutuları → `editors`.
- Değişiklikler: metin alanlarında debounce 500 ms, diğerlerinde anında `item:update`/`country:update`.
  Başka biri aynı anda değiştirirse (`change` olayı) odaktaki alanın üzerine yazılmaz, diğerleri tazelenir.
- Düğmeler: Haritada göster, Çoğalt (admin), Sil (onaylı), ülke için "Değişiklikleri sıfırla" (`country:reset`),
  "Sınırı düzenle", "Böl", "Birleştir".
- Salt okunur kullanıcı (delege/gözlemci/view-as): aynı panel, alanlar düz metin olarak, görünürlük bölümü yok.

### icons.js [K]

```js
export const ICON_CATEGORIES   // [{ key, label, icons: [{ key, label, kind: 'unit'|'svg', ... }] }]
export function getIconDef(key)          // tanımsız anahtar → 'pin' tanımı
export function iconColor(spec)          // spec.color || AFFILIATIONS[spec.affiliation].color
export function iconHTML(spec, opts)     // { size, status } → HTML dizesi (önizleme, liste)
export function leafletIcon(item, opts)  // { selected } → L.DivIcon; item.icon + item.status kullanır
export function openIconPicker(spec)     // Promise<spec|null>; modal: kategoriler, arama, taraf, echelon, boyut, özel renk, HQ
```

- Kategoriler ve en az şu ikonlar: Kara (piyade, zırhlı/tank, mekanize, topçu, hava savunma/SAM, özel kuvvetler,
  milis/gerilla, sınır karakolu, lojistik üs, karargah), Hava (hava üssü, savaş uçağı filosu, bombardıman, İHA/SİHA,
  helikopter, nakliye), Deniz (deniz üssü, uçak gemisi görev grubu, muhrip/fırkateyn, denizaltı, deniz ablukası, amfibi),
  Siyasi (başkent, büyükelçilik/konsolosluk, hükümet binası, BM/uluslararası örgüt, sınır kapısı),
  İstihbarat (güvenli ev, istihbarat merkezi, ajan/kaynak, gözetleme), Kriz (protesto/isyan, terör saldırısı/patlama,
  suikast, mülteci kampı, insani yardım, salgın), Ekonomi/Enerji (petrol sahası, doğalgaz, boru hattı istasyonu,
  rafineri, liman, nükleer tesis), Siber (siber saldırı, veri merkezi), Genel (iğne/pin, yıldız, bayrak, soru işareti).
- NATO/MIL-STD-2525 sembolleri (milsymbol) KULLANILMAZ (kullanıcı kararı, 1 Kas 2026). Askerî birimler de diğer
  ikonlarla aynı çizim dilinde elle çizilmiş satır içi SVG'dir: 24×24 viewBox, taraf renginde zemin, beyaz
  piktogram, ince koyu kontur. Piktogram birim türünü doğrudan anlatır (tank silueti, tüfekli piyade, çekili top,
  füze rampası, paraşüt, uçak, helikopter, İHA, gemi, denizaltı, uçak gemisi...). Askerî birim zemini yuvarlatılmış
  kalkan/kare (kategori ayırt edilsin), siyasi/kriz/ekonomi ikonları daire. Echelon, sembolün üstünde küçük koyu
  rozetle Türkçe kısaltma olarak gösterilir: Tim, Mng, Tkm, Blk, Tbr, Alay, Tug, Tüm, K.lu, Ordu. HQ: sol üstte küçük
  bayrak direği. Dış ikon dosyası/CDN YOK.
- Durum: destroyed → yarı saydam gri + kırmızı X; damaged → turuncu köşe rozeti; disorganized → kesikli çerçeve;
  unverified → "???" rozeti; planned → %50 opak.
- `leafletIcon` sonucu sabit `iconSize/iconAnchor` (ortalanmış), `className: 'zm-icon'`, seçiliyse `zm-icon selected`.

### io/kml.js [K]

```js
export async function importFileDialog(ctx)      // dosya seç (.kml, .geojson, .json) → önizleme modalı → bulk:import
export function parseKML(text)                   // → { name, layers: [{ name, items: [...] }] } (id'siz ham öğeler)
export function parseGeoJSON(obj)                // aynı biçim
export function toKML(view)                      // görünen durum → KML dizesi (Google My Maps'e geri yüklenebilir)
export function toGeoJSON(view)                  // FeatureCollection, properties: title, description, type, style, icon, status, layer
```

- Google My Maps KML'i: her `Folder` bir katman olur; `Style`/`StyleMap` çözülür (`styleUrl` → `#...-normal`),
  KML renkleri `aabbggrr` → `#rrggbb` + opaklık; `Point` → marker, `Polygon`/`MultiGeometry` → polygon, `LineString` → line.
  Google ikon kodu (`icon-1502-0097A7` vb.: sayı = ikon kodu, renk) için bir eşleme tablosu kur (ör. uçak, tank, gemi, bina,
  bayrak kodları; örnek dosyalardaki kodlara bak), bilinmeyen kod → 'pin', renk korunur (`icon.color`).
  Açıklamadaki `<br>` → satır sonu, diğer HTML etiketleri temizlenir. Başlık/açıklamada `[DESTROYED]` → `destroyed`,
  `[Disorganized]` → `disorganized`, açıklama yalnız `???` → `unverified`.
- Örnek dosyalar: `ornekler/lebanon.kml`, `ornekler/algeria.kml` (kullanıcının eski My Maps haritaları). İkisi de hatasız
  içe aktarılmalı.
- İçe aktarma diyaloğu: katman listesi + öğe sayıları, her katman için "yeni katman / mevcut katmana ekle" ve
  görünürlük (varsayılan `admin`), harita görünümünü içeriğe sığdır seçeneği. Çok büyük dosyada (>5000 öğe) uyarı.
- `bulk:import` tek op'ta gider (sunucu 5000 öğe / 20 MB sınırını uygular).

### io/project.js [K]

```js
export async function exportProjectDialog(ctx)   // admin: şifre (isteğe bağlı) sor → .zorby indir
export async function importProjectDialog()      // giriş ekranından: dosya seç → şifreliyse sor → api.importProject → kod göster
export async function encryptProject(obj, pass)  // AES-GCM 256, PBKDF2-SHA256 310000 tur, rastgele salt/iv → { format, version, encrypted:true, kdf, salt, iv, data } (base64)
export async function decryptProject(file, pass)
```

### main.js [M]

- Açılış: `loadAuth()` varsa `connectSocket(token)`; ilk `state` gelince uygulama ekranı. `authFailed` → giriş ekranı.
- Giriş ekranı (`#screen-landing`): Zorby Map logosu/adı, iki kart:
  "Yeni Kriz Oturumu Oluştur (Admin)" (oturum adı, admin kullanıcı adı, görünen ad, şifre ×2) ve
  "Oturuma Katıl (Delege/Gözlemci)" (oturum kodu, kullanıcı adı, şifre). Altta "Proje dosyasından aç" (`importProjectDialog`).
  Oturum oluşunca katılım kodu büyük puntoyla gösterilir.
- Üst bar: `#brand` "ZORBY MAP", `#session-info` oturum adı + kod (kopyala düğmesi, yalnız admin) + bağlantı noktası,
  `#viewas-container` (yalnız gerçek admin): "Kendi görünümüm" + tüm delege/gözlemci profilleri; seçilince
  `store.setViewAs(id)` ve `#viewas-banner` görünür: "Şu an <ad> olarak görüyorsunuz (salt okunur). [Çık]".
  `#file-menu-container`: Dosya menüsü: KML/GeoJSON içe aktar (admin), GeoJSON dışa aktar, KML dışa aktar, Proje dosyası indir (admin).
  `#user-menu`: görünen ad, rol rozeti, Çıkış (`api.logout`, `clearAuth`, reload).
- Sol sekmeler: Katmanlar (herkes), Profiller (admin), Günlük (admin). Delege/gözlemcide yalnız Katmanlar.
- `kicked` → toast + çıkış. Bağlantı koptuğunda `#status-connection` kırmızı "Bağlantı yok, yeniden deneniyor".
- Klavye kısayolları `draw.js`'de; `main.js` modal açıkken kısayolları engellemek için `document.body.classList.contains('modal-open')` kullanabilir.

### panels/layers.js [M]

- Google My Maps tarzı liste: her katman başlığında göz (yerel göster/gizle, `store.setLayerShown`), ad (admin çift tıkla
  yeniden adlandırır), görünürlük rozeti (Herkese açık / Backroom / Özel: N), öğe sayısı, ⋯ menü
  (yeniden adlandır, toplu görünürlük ata, yukarı/aşağı taşı, kilitle, sil (içerik taşı/sil seçimi)).
- "Etkin katman" radyo/vurgu: yeni çizilen öğeler buraya gider (`store.activeLayerId`).
- Katman altında öğeler (ikon önizlemesi + başlık + durum), tıkla → `render.focusItem(id)`. Katlanabilir. Arama kutusu en üstte.
- "+ Katman ekle" (admin). Ülke değişiklikleri "Siyasi Sınırlar" gibi bağlı oldukları katmanın altında "🗺 <ad>" olarak listelenir.
- Toplu görünürlük ataması modalı: mod + profiller/gruplar onay kutuları + "İçindeki tüm öğeleri katmana bağla (devral)"
  → `layer:applyVisibility`. Örn. "Gizli Operasyonlar" → yalnız İstihbarat Şefi tek tıkla.
- Delege görünümünde: yalnız gördüğü katmanlar, düzenleme kontrolleri yok.

### panels/profiles.js [M]

- Profil tablosu: görünen ad, kullanıcı adı, rol, gruplar (çoklu seçim çipleri), "düzenleyebilir" anahtarı, renk,
  çevrimiçi noktası (`view.online`), işlemler: şifre değiştir, sil, "Bu profil olarak gör".
- "+ Profil" formu: kullanıcı adı, görünen ad, şifre (rastgele üret düğmesi), rol, gruplar.
  "Toplu ekle": her satır `kullanici_adi:sifre:Görünen Ad:grup` biçiminde metin alanı.
- Fraksiyon/Kabine grupları: ekle, yeniden adlandır, renk, sil; üye sayısı.
- "Giriş bilgilerini yazdır/kopyala": oturum kodu + her profilin kullanıcı adı listesi (şifreler sunucuda özet olduğu için
  yalnız bu oturumda yeni oluşturulan/değiştirilen şifreler hafızada tutulup gösterilebilir).

### panels/log.js [M]

- Günlük: `view.log` ters kronolojik, filtre (kişi/eylem), tıklanınca öğeye odaklan.
- Kriz turları (anlık görüntüler): "Şimdiki durumu kaydet" (`snapshot:create`), liste (`snapshot:list`), geri yükle
  (onaylı), sil.

## 6. Tasarım

- Koyu taktik tema. CSS değişkenleri `:root` içinde (base.css): `--bg #0b1120`, `--panel #0f172a`, `--panel-2 #18181b`,
  `--line #1f2937`, `--text #e5e7eb`, `--muted #94a3b8`, `--accent #dc2626`, `--amber #f59e0b`, `--ok #16a34a`,
  `--blue #2563eb`, `--font-ui "Inter", system-ui, sans-serif`, `--font-mono "JetBrains Mono", ui-monospace, Consolas, monospace`.
  Font dosyası yükleme yok (sistem fontları). Başlık/kod/koordinatlar mono, gövde sans.
- Düzen: üst bar 48px, sol panel 300px, sağ panel 340px (seçim yoksa gizli), harita kalan alan, durum çubuğu 24px.
  1100px altında sol panel daraltılabilir (☰ düğmesi), 720px altında paneller harita üstüne kayan çekmece.
- Düğmeler köşeli (radius 4px), ince kenarlık, odak halkası kehribar. Kırmızı yalnız tehlike/vurgu.
- Leaflet kontrolleri ve Geoman araç çubuğu temaya uydurulur; Geoman'ın kendi araç çubuğu GİZLİ (`map.pm.addControls` çağrılmaz),
  araçlar bizim `#toolbar`'dan sürülür.

## 7. Kalite kuralları

- `// TODO`, yer tutucu, yarım fonksiyon YOK. Her düğme çalışır.
- Kullanıcıya görünen metin Türkçe. Hata mesajları Türkçe.
- Sunucu delegeye gizli veri SIZDIRMAZ: state, patch, ack yanıtları, hata mesajları, log, online listesi dahil.
- Kullanıcı metni DOM'a `textContent`/`el()` ile girer; `innerHTML` yalnız güvenilir sabit HTML ya da `escapeHtml` ile.
- Bağımlılık ekleme yok (package.json'daki dışında). CDN yok; her şey yerel `/vendor/`'dan.
