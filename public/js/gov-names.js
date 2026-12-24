// Zorby Map: kurgusal Model BM kriz haritasi. Ulke durumunun her ekranda gereken kucuk parcalari (SPEC-v44 3.4 ile gov-dialog.js'ten ayrildi):
// sahibin adi, rengi ve karti, simgeler, derece olceri, pencereyi acma. Pencerenin kendisi (gov-dialog.js ve yardimcilari, yaklasik
// 150 KB) ancak ilk acilista iner. Zararsiz arayuz kodu.
import { store } from './store.js';
import { el, toast, errorMessage } from './ui.js';
import { bring } from './late.js';
import { setEcoInfo, refreshEcoBadges } from './render.js';
import { t, pick } from '/shared/i18n.js';
import { LEVELS, isGovKey, isStateKey, levelIndex } from '/shared/gov.js';
import { normalizeGameDate } from '/shared/schema.js';
import { HIDDEN_OWNER } from '/shared/visibility.js';
import { resolveColors } from '/shared/colors.js';
import * as M from './gov-model.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
let ctx = null;
let names = null; // { nameOf(code), choices() } (countries.js yuklenince; testte setGovNames)

// ---------------------------------------------------------------- ortak okuma

// Kriz Masasi kendi gozuyle mi bakiyor (taraf gozu, sunum ve kayit onizlemesi salt okunurdur)
export function isDesk() {
  return store.isAdmin() && !store.isViewingAs();
}

// Kart: Kriz Masasinda ham kart, digerlerinde izleyicinin gordugu kopya (filterStateFor ile ayni suzgec)
export function govCardOf(owner, desk = isDesk()) {
  if (!isGovKey(owner)) return null;
  if (desk) return store.rawGov(owner);
  const govs = store.view().govs;
  return govs && Object.prototype.hasOwnProperty.call(govs, owner) && isObj(govs[owner]) ? govs[owner] : null;
}

export const stateFor = (desk) => (desk ? store.raw : store.view());

// Gorunen durumun ayarlari: kayit noktasi onizlemesinde o kaydin oyun tarihi ve kur tablosu (SPEC-v39 Asama 3), yoksa canli
export const settingsNow = () => {
  const s = stateFor(isDesk());
  return s && s.session && isObj(s.session.settings) ? s.session.settings : {};
};

export function gameDateNow() {
  return normalizeGameDate(settingsNow().gameDate) || '';
}

export const govNames = () => names;
export function setGovNames(provider) {
  names = provider && typeof provider.nameOf === 'function' ? provider : null;
}

// SPEC-v44 3.5 (BR-08): kayit silinmis bir devlete isaret ediyor. Kimlik kalir ki Ctrl+Z devletle birlikte baglasin; yalniz masa bilir
export const ownerGone = (code) => isDesk() && isStateKey(code) && !store.rawItem(code);

// Sahibin gorunen adi: devlet ogesinin basligi, ulke degisikligindeki ad, yoksa Natural Earth adi (countries.js), yoksa kod
export function ownerName(code) {
  if (!code) return '';
  if (code === HIDDEN_OWNER) return t('Gizli ülke', 'Hidden country');
  if (isStateKey(code)) {
    const it = store.view().itemsById.get(code) || (isDesk() ? store.rawItem(code) : null);
    if (!it) return ownerGone(code) ? t('Silinmiş ülke', 'Deleted country') : t('Ülke', 'Country');
    return pick(it, 'title') || t('Adsız ülke', 'Untitled country');
  }
  const ov = (store.view().countries || {})[code];
  const own = ov ? pick(ov, 'name') : '';
  if (own) return own;
  try { if (names) return names.nameOf(code) || code; } catch { /* ad okunamadi */ }
  return code;
}

// SPEC-v41 1: ulkenin iki dildeki Natural Earth adi { nameTr, name } ya da null (shared/party-country.js linkCountryNames; sunucuda country-names.js)
export function baseNamesOf(code) {
  try { const n = names && names.both ? names.both(code) : null; return n ? { nameTr: n.tr, name: n.en } : null; } catch { return null; }
}

// ---------------------------------------------------------------- simgeler (SPEC-v37 3: projenin kendi cizimi, hicbir oyunun varligi degil)

const GOV_ICONS = Object.freeze({
  coin: '<circle cx="12" cy="12" r="8.5"/><path d="M14.6 9.6c-.5-.9-1.5-1.4-2.6-1.4-1.6 0-2.7.8-2.7 1.9 0 1.2 1.1 1.6 2.7 1.9 1.7.3 2.8.8 2.8 2s-1.2 1.9-2.8 1.9c-1.2 0-2.2-.5-2.7-1.4M12 6.6v1.6M12 15.9v1.5"/>',
  shield: '<path d="M12 3l7 3v5.2c0 4.4-2.9 8.1-7 9.8-4.1-1.7-7-5.4-7-9.8V6z"/><path d="M9 12l2 2 4-4"/>',
  chart: '<path d="M4 19.5h16"/><path d="M5 15.5l4-4 3 3 6.5-7"/><path d="M14.5 7.5h4v4"/>',
  people: '<circle cx="9" cy="8" r="3"/><path d="M3.5 19.5c.6-3.1 2.8-5 5.5-5s4.9 1.9 5.5 5"/><circle cx="17" cy="9" r="2.3"/><path d="M16.2 14.3c2.3.2 3.8 1.9 4.3 5"/>',
  percent: '<path d="M6 18L18 6"/><circle cx="7.5" cy="7.5" r="2"/><circle cx="16.5" cy="16.5" r="2"/>',
  trade: '<path d="M4 8.5h14l-3.5-3.5"/><path d="M20 15.5H6l3.5 3.5"/>',
  debt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  road: '<path d="M8.5 3L5 21M15.5 3L19 21"/><path d="M12 4v3M12 10.5v3M12 17v3"/>',
  factory: '<path d="M3 20.5V11l5 3v-3l5 3V7h3l.8-3h2.4l.8 3v13.5z"/><path d="M3 20.5h18"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.3a4.2 4.2 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z"/>',
  alert: '<path d="M12 3.5l9 16.5H3z"/><path d="M12 10v4.5M12 17.4v.1"/>',
  cross: '<path d="M9.5 3.5h5v6h6v5h-6v6h-5v-6h-6v-5h6z"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4.5h11.5l-2.2 4 2.2 4H5"/>',
  news: '<path d="M4 5h13v14H6.2A2.2 2.2 0 0 1 4 16.8z"/><path d="M17 9h3v7.8A2.2 2.2 0 0 1 17.8 19"/><path d="M7 9h7M7 12.5h7M7 16h4"/>',
  minus: '<path d="M6 12h12"/>',
  plus: '<path d="M12 6v12M6 12h12"/>',
  pencil: '<path d="M4 20l1.2-4.2L16 5l3 3L8.2 18.8z"/><path d="M14 7l3 3"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5s1.2-6.1 3.8-8.5z"/>',
});

// Simge (svgIcon kalibi): yalniz bu dosyanin cizimleri
export function govIcon(name, cls = '') {
  return el(`span.ico.gov-ico${cls ? '.' + cls : ''}`, {
    'aria-hidden': 'true',
    html: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${GOV_ICONS[name] || GOV_ICONS.flag}</svg>`,
  });
}

// ---------------------------------------------------------------- ortak gosterim

// Sahibin haritadaki rengi (ulke degisikliginin ya da devlet alaninin rengi); yoksa '' (serit notr cizilir). Kullaniciya sorulmaz.
export function ownerColor(code) {
  try {
    const v = store.view();
    let s = null;
    if (isStateKey(code)) {
      const it = v.itemsById.get(code) || (isDesk() ? store.rawItem(code) : null);
      s = it && isObj(it.style) ? it.style : null;
    } else {
      const ov = (v.countries || {})[code];
      s = ov && isObj(ov.style) ? ov.style : null;
    }
    return s && (s.paletteId || s.color) ? resolveColors(s, v.palette || []).color : '';
  } catch {
    return '';
  }
}

// SPEC-v36 6.3, SPEC-v37 3.3: alti bolmeli olcer (dolu bolme sayisi = derece); tone verilirse dolu bolmeler yone gore renklenir
export function levelMeter(value, name = '', tone = '') {
  const i = levelIndex(value);
  const text = M.levelLabel(value) || t('girilmedi', 'not set');
  return el(`span.gov-m6${tone ? `.tone-${tone}` : ''}`, {
    role: 'img', dataset: { level: value || '' },
    'aria-label': i >= 0 ? t('{name}: {level} (6 dereceden {n}.)', '{name}: {level} (level {n} of 6)', { name, level: text, n: i + 1 }) : `${name}: ${text}`,
  }, ...LEVELS.map((l, k) => el(`i${i >= 0 && k <= i ? '.on' : ''}`, { 'aria-hidden': 'true' })));
}

// ---------------------------------------------------------------- pencereyi acma

let dialog = null; // gov-dialog.js yuklenince kendini baglar (onu dogrudan ice aktaranlar da var: "Ülkem" kisayolu, savas raporu)
export const bindGovDialog = (d) => { dialog = d; if (ctx) d.init(ctx); };
let asked = 0; // baglanti beklerken birden cok ulkeye dokunulduysa yalniz sonuncusu acilir

// Ulke durumu penceresi (imza gov-dialog.js openGovDialog). Doner: pencere kapaninca cozulen Promise
export function openGovDialog(owner, opts) {
  if (!isGovKey(owner) || (!isDesk() && !govCardOf(owner, false))) return Promise.resolve(null);
  if (dialog) return dialog.openGovDialog(owner, opts);
  const mine = ++asked;
  return bring(() => import('./gov-dialog.js')).then((m) => (mine === asked ? m.openGovDialog(owner, opts) : null), (e) => { console.error('[gov] pencere yuklenemedi', e); return null; });
}
export const closeGovDialog = () => { if (dialog) dialog.closeGovDialog(); };

// "Ülkeleri kur" penceresi (SPEC-v42 2.1) tembel gelir
export function openSetupMany(first = '') {
  return import('./gov-setup-many.js').then((m) => m.openSetupMany({ first })).catch((e) => { console.error('[gov] toplu kurulum yuklenemedi', e); toast(errorMessage(e), 'error'); });
}

// ---------------------------------------------------------------- modul kaydi (main-panels.js)

let inited = false;
// Natural Earth adlari countries.js yuklenince gelir (pencere ve secici onlari kullanir)
export function initGovNames(c) {
  if (!c || !c.store || inited) return;
  inited = true;
  ctx = c;
  // SPEC-v36 6.2: harita rozetinin ipucu sahibin adini ve para birimini buradan okur (render.js bu dosyayi ice aktarmaz)
  setEcoInfo((owner) => {
    const card = owner && owner !== HIDDEN_OWNER ? govCardOf(owner) : null;
    return { name: ownerName(owner), currency: card && typeof card.currency === 'string' ? card.currency : '' };
  });
  import('./countries.js').then((C) => {
    setGovNames({
      nameOf: (code) => C.getCountryName(code),
      // Yalniz temel ad (sunucuda country-names.js de oyle). Masanin degistirdigi ad store.view()'dan okunurdu; taraf gozu ve sunumda
      // view() bagli ekonomi icin bu adi sorar: ic ice sonsuz cagri Chrome sekmesini cokertiyordu (SPEC-v44 3.5 sirasinda bulundu)
      both: (code) => C.getCountryNames(code, { base: true }),
      choices: () => {
        const out = [];
        C.forEachBaseFeature((f, code) => {
          if (!/^[A-Z]{3}$/.test(code) || C.isCountryRemoved(code)) return;
          let alt = [];
          try { const n = C.getCountryNames(code); alt = [n.tr, n.en]; } catch { /* ad cifti okunamadi */ }
          out.push({ code, name: C.getCountryName(code), alt });
        });
        return out;
      },
    });
    // rozet ipucu ve aria-label isaretler cizilirken bir kez kurulur: adlar gelince rozetli isaretler tazelenir (2A inceleme: "BWA")
    try { refreshEcoBadges(); } catch { /* harita kurulmadi */ }
  }).catch(() => {});
}
