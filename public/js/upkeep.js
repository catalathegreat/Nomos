// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Toplu bakim (docs/SPEC-v44.md 1.1): coklu secimde, komutanlikta ve
// uygulanmis raporda "Hepsini ikmal et", "Hazir olanlari onar", "Yaralilar donsun". Her dugme tek islem ({ ids }), tek Geri al; bildirim kac
// birligin etkilendigini ve kacinin neden atlandigini soyler. Yalniz Kriz Masasinin kendi gorunumunde.
import { t } from '/shared/i18n.js';
import { store } from './store.js';
import { op } from './api.js';
import { el, clear, guard, toast } from './ui.js';
import { markWrite } from './offline.js';
import { balanceOf, fmtNum } from './unit-text.js';
import { fmtGameDate, gameDateOf } from './gamedate.js';

// SPEC-v8 8: onarim satiri hazir mi. Kural yalniz denge repairDays > 0 ve oyun tarihi varken isler (sunucu item:repair ile ayni);
// readyOn tasimayan eski satir hemen hazirdir
export function repairReady(row, repairDays, today) {
  if (!(repairDays > 0) || !today || !row || typeof row.readyOn !== 'string') return true;
  return row.readyOn <= today;
}

const rowsOf = (it, field) => (Array.isArray(it[field]) ? it[field] : []).filter((x) => x && Number(x.count) > 0);

// Bakim bekleyenler: { supply: { ids, ready, why }, repair, recover }. ids istege girecek birlikler (ihtiyaci olmayan sayilmaz), ready simdi
// yapilabilecek olanlarin sayisi, why hic yapilamiyorsa nedeni. SPEC-v8 8 ikmal kapsami yalniz sunucuda bilinir
export function upkeepPlan(ids) {
  const items = [...new Set(ids)].map((id) => store.rawItem(id)).filter((it) => it && it.type === 'marker');
  const low = items.filter((it) => Number.isFinite(it.ammo) && it.ammo < 100);
  const open = low.filter((it) => it.cutOff !== true).length;
  const days = balanceOf().repairDays;
  const today = gameDateOf();
  const back = (field) => {
    const have = items.filter((it) => rowsOf(it, field).length);
    const ready = have.filter((it) => rowsOf(it, field).some((x) => repairReady(x, days, today))).length;
    const first = have.flatMap((it) => rowsOf(it, field)).filter((x) => !repairReady(x, days, today)).map((x) => x.readyOn).sort()[0];
    return { ids: have.map((it) => it.id), ready, why: ready || !first ? '' : t('{d} tarihinde', 'on {d}', { d: fmtGameDate(first) }) };
  };
  return {
    supply: { ids: low.map((it) => it.id), ready: open, why: low.length && !open ? t('İkmal hattı kesik', 'Supply line is cut') : '' },
    repair: back('repairs'),
    recover: back('recovering'),
  };
}

const units = (n) => t('{n} birlik', n === 1 ? '1 unit' : '{n} units', { n: fmtNum(n) });

// Islemin bildirimi: once sonuc, sonra atlananlar nedeniyle. r: sunucunun yaniti
export function upkeepText(kind, r) {
  const n = Number(r.count) || 0;
  const skipped = [];
  const skip = (k, tr, en) => { if (k > 0) skipped.push(t(`${tr}: {n}`, `${en}: {n}`, { n: fmtNum(k) })); };
  let head;
  if (kind === 'supply') {
    head = t('{u} ikmal edildi', '{u} resupplied', { u: units(n) });
    skip(r.blocked, 'ikmal hattı kesik', 'supply line cut');
    skip(r.outside, 'ikmal birliği kapsamında değil', 'outside the reach of a logistics unit');
  } else if (kind === 'repair') {
    head = t('{u}: {n} araç onarıldı', n === 1 ? '{u}: 1 vehicle repaired' : '{u}: {n} vehicles repaired', { u: units(r.units), n: fmtNum(n) });
    skip(r.waiting, 'hâlâ onarımda', 'still under repair');
  } else {
    head = t('{u}: {n} yaralı döndü', '{u}: {n} wounded returned', { u: units(r.units), n: fmtNum(n) });
    skip(r.waiting, 'hâlâ iyileşiyor', 'still recovering');
  }
  skip(r.full && kind !== 'supply' ? r.full : 0, 'birlik listesi dolu', 'unit list is full');
  const part = r.part > 0 ? t('{u} kısmen tamamlandı, kalanı bekliyor', r.part === 1 ? '{u} is only partly done, the rest is waiting' : '{u} are only partly done, the rest is waiting', { u: units(r.part) }) : '';
  const tail = [part, skipped.length ? t('Atlanan birlikler: {s}', 'Units skipped: {s}', { s: skipped.join(', ') }) : ''].filter(Boolean);
  return tail.length ? `${[head, ...tail].join('. ')}.` : head;
}

const ACTIONS = [
  ['supply', 'item:resupply', () => t('Hepsini ikmal et', 'Resupply all')],
  ['repair', 'item:repair', () => t('Hazır olanları onar', 'Repair those ready')],
  ['recover', 'item:recover', () => t('Yaralılar dönsün', 'Return the wounded')],
];

// Toplu bakim, tek islem; "Yaklaşan işler"deki toplu dugme de kullanir (agenda-panel.js). kind: 'supply' | 'repair' | 'recover'
export async function runUpkeep(kind, ids) {
  const r = await guard(op(ACTIONS.find((x) => x[0] === kind)[1], { ids }));
  if (r !== undefined) toast(upkeepText(kind, r || {}), 'ok');
}

// Bakim satiri { el, paint }; kendini tazeler (ikon, tarih ya da denge degisince). Isi olmayan dugme cizilmez, hic is yoksa kutu gizlidir
export function upkeepBar(idsOf, { title = '' } = {}) {
  const box = el('div.zm-upkeep', { role: 'group', 'aria-label': title || t('Bakım', 'Upkeep') });
  let sig = null;
  const paint = () => {
    const plan = store.isAdmin() && !store.isViewingAs() ? upkeepPlan(idsOf()) : null;
    const rows = plan ? ACTIONS.map(([kind, , text]) => ({ kind, text: text(), ...plan[kind] })).filter((x) => x.ids.length) : [];
    const next = JSON.stringify([title, rows]);
    if (next === sig) return;
    sig = next;
    box.hidden = !rows.length;
    clear(box);
    box.append(...(title ? [el('span.zm-upkeep-title', {}, title)] : []),
      el('div.zm-upkeep-btns', {}, ...rows.map((x) => markWrite(el('button.btn.sm.zm-unit-btn', {
        type: 'button', disabled: !x.ready, title: x.why || undefined, dataset: { mselKey: `upkeep-${x.kind}`, field: `upkeep.${x.kind}` },
        onclick: () => runUpkeep(x.kind, x.ids),
      }, el('span.zm-unit-btn-label', {}, x.text), el('span.zm-unit-btn-sub', {}, x.ready ? fmtNum(x.ready) : x.why))))));
  };
  paint();
  // Sayfadan kalkan kutu dinlemeyi birakir. Hic degisiklik gormeden kalkan da (baska ogeye gecildi): yoksa her secim bir dinleyici birikirdi
  let shown = false;
  const born = Date.now();
  const off = store.on('change', () => {
    if (box.isConnected) shown = true; else if (shown || Date.now() - born > 1000) { off(); return; }
    paint();
  });
  return { el: box, paint };
}
