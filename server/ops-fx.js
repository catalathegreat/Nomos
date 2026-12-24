// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Kur tablosu islemi (docs/SPEC-v39.md 2.3, 4.7, 9, 10).
// settings.fx komite geneldir; izleyiciye gizli kullanilan paranin satiri gitmez (SPEC-v40 5, fxForViewer). Yalniz Kriz Masasi yazar. Butun kurlar komitenin kurgusudur.
// fx:update { rates?: { KOD: perUsd | null }, pair?: { a, b, x }, shock?: { code, pct }, rebase?: KOD, custom?: { add?, remove? }, forGov?: ulke }
// Kural: ONCE her sey dogrulanir, SONRA yazilir; reddedilen istek oturumu bayt bayt ayni birakir. Tek islem, tek geri al adimi.
// Karar K-B: kur AYARI ile kur SOKU ayridir. rates (dogrudan belirleme) ve pair ("1 A = x B") kalibrasyondur: sok referansi da yeni
// degere cekilir, ekonomiye sok (B3-B5) yansimaz. Yalniz shock (+/- %) soktur. Borc yuku (B1, B2) her durumda guncel kurla.
// Tohumlama (2.3.2): bir kod komitede ilk kez kullanilinca (kartin parasi ya da borc kalemi) ve kuru yoksa gomulu seed ayni islemde
// { perUsd: seed } olarak yazilir; seed yoksa hicbir sey yazilmaz ("kur yok"). Yardimcilar ops-gov.js'ten de cagrilir.
import { normalizeGameDate } from '../shared/schema.js';
import {
  normalizeFx, calibrateRate, removeRate, applyShock, rebaseRef, solvePair, perUsd, customOf, FX_BASE, FX_CUSTOM_MAX, FX_RATES_MAX,
  FX_BYTES_MAX, FX_NAME_MAX, FX_SYMBOL_MAX, cleanRate, markAutoRows,
} from '../shared/fx.js';
import { currencyByCode, seedRate } from '../shared/currencies.js';
import { fail, isObj, hasOwn, setTitle, normalizeSettings, stableJson } from './ops-helpers.js';
import { utf8Length } from '../shared/gov.js';

const CODE_RE = /^[A-Z]{3}$/;
const BAD_CODE = ['Para birimi kodu geçersiz', 'The currency code is invalid'];

// Oturumun kur tablosu (normalize) ya da null
export function fxOf(s) {
  return normalizeFx(isObj(s.settings) ? s.settings.fx : null);
}

// Kod gomulu listede ya da komitenin kurgusal paralari arasinda mi
export function knownCode(fx, code) {
  return typeof code === 'string' && CODE_RE.test(code) && (!!currencyByCode(code) || !!customOf(fx, code));
}

// Tohumlama (2.3.2): kuru olmayan, seed'i olan kodlar icin { perUsd: seed }. Doner: { fx (yeni ya da ayni), seeded: [kod] }.
export function seedCodes(fx, codes) {
  let next = fx;
  const seeded = [];
  for (const code of codes) {
    if (typeof code !== 'string' || code === FX_BASE || perUsd(next, code) !== null) continue;
    const seed = seedRate(code);
    if (seed === null) continue;
    const out = normalizeFx({ ...(next || {}), rates: { ...((next && next.rates) || {}), [code]: { perUsd: seed } } });
    if (perUsd(out, code) === null) continue; // tablo dolu (200 kod ya da 16 KB): tohumlanmaz, kur yok kalir
    next = markAutoRows(out, [code]); // SPEC-v40 5: satiri masa degil kart acti
    seeded.push(code);
  }
  return { fx: next, seeded };
}

// Kur tablosunu yazar (null: alan kalkar). Ayarlar normalizeSettings'ten gecer: anahtar sirasi sabit.
export function writeFx(s, fx) {
  s.settings = normalizeSettings({ fx: fx || null }, isObj(s.settings) ? s.settings : {});
}

// Kartin ya da borc kaleminin parasi bu kodlardan biri olan kartlar (kur degisince gorunumleri yeniden uretilir, 9.3)
export function govsUsing(s, codes) {
  const set = new Set(codes);
  const out = [];
  if (!set.size || !isObj(s.govs)) return out;
  for (const [id, card] of Object.entries(s.govs)) {
    if (!isObj(card)) continue;
    const uses = (typeof card.currency === 'string' && set.has(card.currency))
      || (Array.isArray(card.loans) && card.loans.some((l) => isObj(l) && set.has(l.cur)));
    if (uses) out.push(id);
  }
  return out;
}

const rowIn = (fx, code) => perUsd(fx, code) !== null || !!customOf(fx, code);

const tooFull = () => fail(`Kur tablosu dolu (en çok ${FX_RATES_MAX} para, ${FX_BYTES_MAX / 1024} KB)`,
  `The exchange rate table is full (at most ${FX_RATES_MAX} currencies, ${FX_BYTES_MAX / 1024} KB)`);
const badRate = () => fail('Kur 0,000001 ile 1.000.000.000 arasında bir sayı olmalı', 'The rate must be a number between 0.000001 and 1,000,000,000');
const noRate = (code) => fail(`${code} için kur yok: önce kuru belirleyin`, `There is no rate for ${code}: set the rate first`);

function cleanText(v, max) {
  return typeof v === 'string' ? v.trim().slice(0, max).trim() : '';
}

// Kurgusal para ekleme kaydi (dogrulanmis) ya da hata
function customRecord(fx, raw) {
  if (!isObj(raw)) fail('Kurgusal para bilgisi eksik', 'The fictional currency data is missing');
  const code = raw.code;
  if (typeof code !== 'string' || !CODE_RE.test(code)) fail('Kurgusal paranın kodu üç büyük harf olmalı', 'The fictional currency code must be three capital letters');
  if (currencyByCode(code)) fail(`${code} gerçek bir para biriminin kodu; başka bir kod seçin`, `${code} is the code of a real currency; choose another code`);
  if (customOf(fx, code)) fail(`${code} kodlu kurgusal para zaten var`, `A fictional currency with the code ${code} already exists`);
  const name = cleanText(raw.name, FX_NAME_MAX);
  if (!name) fail('Kurgusal paranın adı boş olamaz', 'The fictional currency name cannot be empty');
  const rec = { code, name };
  const nameEn = cleanText(raw.nameEn, FX_NAME_MAX);
  if (nameEn) rec.nameEn = nameEn;
  const symbol = [...cleanText(raw.symbol, FX_SYMBOL_MAX * 2)].slice(0, FX_SYMBOL_MAX).join('').trim();
  if (symbol) rec.symbol = symbol;
  return rec;
}

// Kurgusal para ekler; kuru da verildiyse (perUsd) ayni tabloya kalibrasyon olarak yazar. fx:update custom.add ve gov:update
// customCurrency (olustur ve sec tek islem) ayni dogrulamadan gecer. Doner: { fx (yeni tablo), code }
export function addCustomCurrency(fx, raw, gameDate) {
  const rec = customRecord(fx, raw);
  const list = Array.isArray(fx && fx.custom) ? fx.custom : [];
  if (list.length >= FX_CUSTOM_MAX) fail(`En çok ${FX_CUSTOM_MAX} kurgusal para olabilir`, `There can be at most ${FX_CUSTOM_MAX} fictional currencies`);
  const next = normalizeFx({ ...(fx || {}), custom: [...list, rec] });
  if (!customOf(next, rec.code)) tooFull();
  if (raw.perUsd === undefined || raw.perUsd === null) return { fx: next, code: rec.code };
  if (cleanRate(raw.perUsd) === null) badRate();
  const withRate = calibrateRate(next, rec.code, raw.perUsd, gameDate);
  if (perUsd(withRate, rec.code) === null) tooFull();
  return { fx: withRate, code: rec.code };
}

export function registerFxOps(H) {
  H['fx:update'] = { admin: true, fn(s, P, op, r) {
    const gameDate = normalizeGameDate(s.settings && s.settings.gameDate);
    const old = fxOf(s);
    let fx = old;
    const touched = new Set(); // kuru degisen kodlar
    const keys = ['rates', 'pair', 'shock', 'rebase', 'custom'].filter((k) => hasOwn(op, k) && op[k] !== undefined && op[k] !== null);
    if (!keys.length) fail('Kur değişikliği bilgisi eksik', 'Exchange rate change data is missing');
    const custom = hasOwn(op, 'custom') && op.custom !== null && op.custom !== undefined ? op.custom : null;
    if (custom !== null && !isObj(custom)) fail('Kurgusal para bilgisi geçersiz', 'The fictional currency data is invalid');
    // 1. kurgusal para ekleme (ayni islemde kuru da yazilabilsin)
    if (custom && hasOwn(custom, 'add') && custom.add !== undefined && custom.add !== null) {
      const added = addCustomCurrency(fx, custom.add, gameDate); // kur birlikte verilebilir: custom.add.perUsd
      fx = added.fx;
      touched.add(added.code);
    }
    // 2. dogrudan kurlar { KOD: perUsd | null }: kalibrasyon (K-B), sok degil
    if (hasOwn(op, 'rates') && op.rates !== undefined && op.rates !== null) {
      if (!isObj(op.rates)) fail('Kur listesi geçersiz', 'The rate list is invalid');
      const entries = Object.entries(op.rates);
      if (!entries.length || entries.length > FX_RATES_MAX) fail('Kur listesi geçersiz', 'The rate list is invalid');
      for (const [code, v] of entries) {
        if (code === FX_BASE) fail('ABD doları taban paradır; kuru her zaman 1', 'The US dollar is the base currency; its rate is always 1');
        if (!knownCode(fx, code)) fail(...BAD_CODE);
        if (v === null) {
          if (perUsd(fx, code) === null) continue;
          fx = removeRate(fx, code);
          touched.add(code);
          continue;
        }
        if (cleanRate(v) === null) badRate();
        if (cleanRate(v) === perUsd(fx, code)) continue; // ayni kur degisiklik degil (ref ve was oynamaz)
        const next = calibrateRate(fx, code, v, gameDate);
        if (perUsd(next, code) === null) tooFull();
        fx = next;
        touched.add(code);
      }
    }
    // 3. cift ayari "1 A = x B": A oynar (A USD ise B oynar); kalibrasyon (K-B), sok degil
    if (hasOwn(op, 'pair') && op.pair !== undefined && op.pair !== null) {
      const p = op.pair;
      if (!isObj(p)) fail('Çift ayarı geçersiz', 'The pair setting is invalid');
      if (!knownCode(fx, p.a) && p.a !== FX_BASE) fail(...BAD_CODE);
      if (!knownCode(fx, p.b) && p.b !== FX_BASE) fail(...BAD_CODE);
      if (p.a === p.b) fail('Çiftin iki parası farklı olmalı', 'The two currencies of the pair must differ');
      if (!(typeof p.x === 'number' && Number.isFinite(p.x) && p.x > 0)) badRate();
      const solved = solvePair(fx, p.a, p.b, p.x);
      if (!solved) {
        if (p.a !== FX_BASE && perUsd(fx, p.b) === null) noRate(p.b);
        badRate();
      }
      if (solved.perUsd !== perUsd(fx, solved.code)) {
        const next = calibrateRate(fx, solved.code, solved.perUsd, gameDate);
        if (perUsd(next, solved.code) === null) tooFull();
        fx = next;
        touched.add(solved.code);
      }
    }
    // 4. sok "v %" (eksi = deger kaybi); USD'de sok yok
    if (hasOwn(op, 'shock') && op.shock !== undefined && op.shock !== null) {
      const sh = op.shock;
      if (!isObj(sh)) fail('Kur şoku geçersiz', 'The currency shock is invalid');
      if (sh.code === FX_BASE) fail('ABD doları taban paradır; şok verilemez', 'The US dollar is the base currency; it cannot be shocked');
      if (!knownCode(fx, sh.code)) fail(...BAD_CODE);
      if (!(typeof sh.pct === 'number' && Number.isFinite(sh.pct) && sh.pct > -100 && sh.pct <= 1000 && sh.pct !== 0)) {
        fail('Şok yüzdesi -100 ile 1000 arasında, sıfırdan farklı olmalı', 'The shock percentage must be between -100 and 1000 and not zero');
      }
      if (perUsd(fx, sh.code) === null) noRate(sh.code);
      const next = applyShock(fx, sh.code, sh.pct, gameDate);
      if (!next) badRate();
      fx = next;
      touched.add(sh.code);
    }
    // 5. "Yeni denge": ref = perUsd (sok payi sifirlanir)
    if (hasOwn(op, 'rebase') && op.rebase !== undefined && op.rebase !== null) {
      const code = op.rebase;
      if (code === FX_BASE) fail('ABD doları taban paradır', 'The US dollar is the base currency');
      if (!knownCode(fx, code)) fail(...BAD_CODE);
      if (perUsd(fx, code) === null) noRate(code);
      fx = rebaseRef(fx, code, gameDate);
      touched.add(code);
    }
    // 6. kurgusal para silme: karti ya da borc kalemi kullaniyorsa reddedilir; kuru da silinir
    if (custom && hasOwn(custom, 'remove') && custom.remove !== undefined && custom.remove !== null) {
      const code = custom.remove;
      if (typeof code !== 'string' || !customOf(fx, code)) fail('Kurgusal para bulunamadı', 'Fictional currency not found');
      if (govsUsing(s, [code]).length) {
        fail(`${code} bir ülke durumunda ya da borç kaleminde kullanılıyor; önce orada değiştirin`,
          `${code} is used by a country status or a debt item; change it there first`);
      }
      fx = normalizeFx({ ...(fx || {}), custom: fx.custom.filter((c) => c.code !== code) });
      touched.add(code);
    }
    let next = normalizeFx(fx);
    if (next && utf8Length(JSON.stringify({ ...next, auto: undefined })) > FX_BYTES_MAX) tooFull();
    // SPEC-v40 5: bu islemle acilan satir bir ulkenin penceresinden geldiyse (forGov: borc, kur notu, Excel) ya da parayi zaten bir
    // kart kullaniyorsa masanin kendi ekledigi para sayilmaz: ulke gizliyse satir, kullanan kalmayinca da izleyiciye gitmez
    const opened = [...touched].filter((c) => !rowIn(old, c) && rowIn(next, c));
    const ofCards = typeof op.forGov === 'string' && op.forGov ? opened : opened.filter((c) => govsUsing(s, [c]).length);
    if (ofCards.length) next = markAutoRows(next, ofCards);
    r.target = s.id;
    setTitle(r, 'Kurlar', 'Exchange rates');
    if (stableJson(next) === stableJson(old)) {
      r.readOnly = true;
      r.data = { fx: old };
      return;
    }
    writeFx(s, next);
    r.changed.session = true;
    // SPEC-v39 9.3: o parayi kullanan kartlarin delege gorunumleri yeniden uretilir; kartlara yazilmaz. Asama 2: kartlar
    // r.changed.govs'a eklenmez (Kriz Masasina degismemis kartlarin tam kopyasi gitmesin); server/realtime.js kur tablosunun
    // onceki ve sonraki halini karsilastirip etkilenen bagli kartlari kendisi bulur (geri al ve tohumlama da ayni yoldan).
    r.fields = ['fx'];
    r.data = { fx: next, codes: [...touched].sort() };
  } };
}
