# Harita Setleri / Map Sets

Bir komite (committee) hangi haritayı kullanacağını `settings.mapSet` ayarıyla seçer. Varsayılan (boş) dünya haritasıdır;
özel bir set seçildiğinde o setin kendi `countries.geojson` dosyası yüklenir ve modern dünya şehirleri (`places.json`)
gözükmez.

## Set klasörü formatı

Her set `public/data/maps/<set-id>/` klasöründe bulunur:

| Dosya | Açıklama |
|-------|----------|
| `manifest.json` | Setin kimliği, adı, merkezi, zoom, kaynağı ve landMask |
| `countries.geojson` | Setin ülke/base poligonları (FeatureCollection; her feature `id` ve `properties.code` içermeli) |
| `admin1/<KOD>.json` | O ülkenin illeri (FeatureCollection; her il `id` = `<ULKE>-<NO>`, `adm0` özelliği ile) |
| `admin1/index.json` | Ülke bazında il sayısı ve bayt boyutu |
| `places.json` | (isteğe bağlı) Sete özel yerleşim yerleri; yoksa boş liste |

## manifest.json

```json
{
  "id": "carthagerome",
  "name": "Antik Akdeniz",
  "nameEn": "Ancient Mediterranean",
  "center": [33.5, 35.7],
  "zoom": 6,
  "source": "owner-supplied",
  "landMask": "modern"
}
```

- `id`: set kimliği, klasör adıyla aynı (`a-z0-9-`)
- `name` / `nameEn`: gösterim adı (TR / EN)
- `center` / `zoom`: ilk harita merkezi ve yakınlaştırma
- `source`: veri kaynağı metni
- `landMask`: `modern` (varsayılan) — kıyı testi için modern sahil kullanılır; `countries` — sadece setin kendi poligonları kara sayılır

## İthalat aracı: tools/import-mapset.mjs

Tek komutla bir sahibin GeoJSON dosyasını set klasörüne dönüştürür:

```bash
node tools/import-mapset.mjs \
  --geojson kartim.geojson \
  --province-prop adi \
  --owner-prop sahip \
  --owners owners.json \
  --set carthagerome
```

### Girdiler

- `--geojson`: sahibin GeoJSON `FeatureCollection` dosyası
- `--province-prop`: il adını taşıyan özellik alanı (ör. `name`)
- `--owner-prop`: sahip ülke/devletini taşıyan özellik alanı (ör. `sahip`)
- `--owners`: sahip → `{ code, name, nameTr, mapcolor, continent? }` eşlemesi içeren JSON
- `--set`: set kimliği (klasör adı; `a-z0-9-`)

### owners.json örneği

```json
{
  "XRO": { "code": "XRO", "name": "Roma", "nameTr": "Roma", "mapcolor": 1, "continent": "Europa" },
  "XCA": { "code": "XCA", "name": "Karthago", "nameTr": "Karthago", "mapcolor": 2, "continent": "Afrika" }
}
```

- Sahip kodları `X` ile başlayan üç harflidir (`XRO`, `XCA`); modern ISO kodlarıyla çışmaz.
- `--owner-prop` değeri bu tablodaki bir anahtar (`code`) ya da bir `name` ile eşleşmeli; eşleşmezse ithalat net hata ile durur.

### Çıktı

İthalat şunları üretir (tekrar çalıştırıldığında aynı baytlar çıkar — kaydedilmiş komitelerdeki il kimlikleri bozulmaz):

- `admin1/XRO.json`, `admin1/XCA.json` …: iller, kimlikler `<Sahip>-1`, `<Sahip>-2` …
- `admin1/index.json`: ülke başına il sayısı ve bayt boyutu
- `countries.geojson`: her sahipin illerinin birleşimi (dissolve)
- `manifest.json`: varsayılan merkez/zoom (tüm illerin kavisinden hesaplanır)

### Hatalar

Aşağıdakiler net, iki dilli hata ile ithalatı durdurur:

- yinelenen il kimliği (duplicate province id)
- geçersiz ya da boş geometri
- owners tablosunda olmayan sahip (unmapped owner)
- il adı olmayan özellik
- farklı sahibe ait iller arası ortumış alan (overlap) veya çok dar boşluk (narrow gap)

## Komitede set seçimi

Yeni komite açılırken oluşturma formundaki **"Harita seti / Map set"** açılır menüsünden set seçilir. Seçim sadece oluşturulduKaydedilir; `session:update` ile daha sonra değiştirilemez. Bir komitenin seti bu bilgisayarda eksikse net bir hata gösterilir ve modern haritaya sessizce dönülmez.

```http
POST /api/sessions
{ "name": "...", "adminUsername": "...", "adminPassword": "...", "mapSet": "carthagerome" }
```

## Yeni bir set eklemek

1. Sahibin GeoJSON dosyasını ve `owners.json` eşleme tablosunu hazırlayın.
2. `node tools/import-mapset.mjs --geojson ... --province-prop ... --owner-prop ... --owners ... --set <set-id>` çalıştırın.
3. Üretilen `public/data/maps/<set-id>/` klasörünü denetleyin (`manifest.json`, `countries.geojson`, `admin1/`).
4. Sunucuyu yeniden başlatmayın gerekmez; yeni komite oluşturma formunda set otomatik olarak görünür.

## Not

`public/data/countries-carthagerome.json` (kökteki eski dosya) yine çalışır; bu bir yerleşik set olarak `MAP_SET_FILES` üzerinden tanımlı devam eder. İthal edilen setler ise her zaman `public/data/maps/<set-id>/countries.geojson` yolundan okunur.
