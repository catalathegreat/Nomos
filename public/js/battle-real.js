// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Catisma ve vurus pencerelerinin SPEC-v46 parcalari: yalniz bu
// catismanin saati ve havasi (SA-18), raporun basinda "Neden böyle bitti" (SA-17), kac gun surdugu ve tarihi ilerletme dugmesi (SA-19),
// vurusta karsi ates satiri (O9). Yalniz Kriz Masasi acar.
import { store } from './store.js';
import { el, clear, toast } from './ui.js';
import { partyCountryIndex } from '/shared/party-country.js';
import { markWrite } from './offline.js';
import { t, label } from '/shared/i18n.js';
import { TIMES, WEATHERS, conditionsOf, conditionsText, gameDateOf, shiftGameDate, setGameDate, fmtGameDate } from './gamedate.js';
import { itemTitle } from './render.js';

// ---------------------------------------------------------------- saat ve hava

// Hazir secim komiteninki; secim yapilmadikca istek alani tasimaz. Donen: { node, params() }
export function conditionsPicker() {
  const picked = { time: '', weather: '' };
  const now = () => conditionsOf();
  const select = (key, list, name) => {
    const node = el('select.input.sm', { dataset: { key: `cond-${key}`, field: `battle.${key}` }, 'aria-label': name, onchange: () => { picked[key] = node.value; } },
      el('option', { value: '' }, t('{x} (şimdiki)', '{x} (current)', { x: label(list.find((x) => x.key === now()[key]) || list[0]) })),
      ...list.map((x) => el('option', { value: x.key }, label(x))));
    return node;
  };
  const node = el('div.bat-options.bat-conditions', {},
    el('span.muted', {}, t('Saat ve hava', 'Time and weather')),
    select('time', TIMES, t('Bu çatışmanın saati', 'Time of day of this battle')),
    select('weather', WEATHERS, t('Bu çatışmanın havası', 'Weather of this battle')),
    el('span.muted.small', {}, t('Yalnız bu hesapta geçerli; komitenin havası değişmez.', 'Only for this calculation; the committee\'s weather does not change.')));
  return { node, params: () => (picked.time || picked.weather ? { conditions: { time: picked.time || now().time, weather: picked.weather || now().weather } } : {}) };
}

// ---------------------------------------------------------------- rapor

// En cok uc neden (motor yazar: shared/combat-report.js battleReasons). Alani olmayan raporda yok
export function reasonsBlock(report) {
  const list = (Array.isArray(report.reasons) ? report.reasons : []).map((x) => x && t(x.tr || '', x.en || x.tr || '')).filter(Boolean);
  if (!list.length) return null;
  return el('div.rep-why', { dataset: { field: 'rep.why' } }, el('h4', {}, t('Neden böyle bitti', 'Why it ended this way')), el('ul', {}, ...list.map((x) => el('li', {}, x))));
}

// Bir adim yaklasik yarim gundur. Vurusun suresi yok
export const battleDays = (report) => (report.mode === 'strike' || !(report.roundsPlayed > 0) ? 0 : Math.max(1, Math.round(report.roundsPlayed / 2)));
const daysText = (n) => t('yaklaşık {n} gün sürdü', n === 1 ? 'lasted about {n} day' : 'lasted about {n} days', { n });

// "yaklaşık 3 gün sürdü" ve uygulanmis raporda "Tarihi 3 gün ilerlet". Dugme oyun tarihi catismaninkiyken durur: ikinci kez ilerletmez
export function daysBlock(report) {
  const n = battleDays(report);
  if (!n) return null;
  const box = el('span.rep-days', { dataset: { field: 'rep.days' } });
  const paint = () => {
    clear(box);
    const from = gameDateOf();
    const to = from ? shiftGameDate(from, { days: n }) : '';
    box.append(el('span', {}, daysText(n)));
    if (!report.applied || !to || report.gameDate !== from) return;
    box.append(el('button.btn.sm', {
      type: 'button', dataset: { field: 'rep.advance' }, title: t('Oyun tarihi {d} olur; ülkelerin kasası ve kuşatma bu günler için işler.', 'The game date becomes {d}; country treasuries and sieges run for these days.', { d: fmtGameDate(to) }),
      onclick: async (e) => {
        e.currentTarget.disabled = true;
        if (await setGameDate(to)) toast(t('Oyun tarihi {d} oldu', 'The game date is now {d}', { d: fmtGameDate(to) }), 'ok');
        paint();
      },
    }, t('Tarihi {n} gün ilerlet', n === 1 ? 'Advance the date {n} day' : 'Advance the date {n} days', { n })));
  };
  paint();
  return box;
}

// Y4: kazananin birligi yenilenin ulkesine ait bir ilde duruyorsa "Ver: {il} → {ulke}" dugmesi (yenilenin ulkesi yoksa il kiminse). Ulkesiz kazananda,
// berabere bitende ve uygulanmamis raporda yok. Pencere hazir aliciyla acilir; kendiliginden bir sey degismez. leave: raporu kapatir
export function landBlock(report, leave) {
  const win = report.applied && report.summary && (report.sides || []).find((x) => x.key === report.summary.winner);
  if (!win) return null;
  const index = partyCountryIndex(store.raw);
  const iconsOf = (side) => (side.units || []).map((u) => store.rawItem(u.itemId)).filter((it) => it && it.geometry && it.geometry.type === 'Point');
  const owners = (side) => iconsOf(side).map((it) => index.of(it.factionId).owner).filter(Boolean);
  const [to] = owners(win);
  if (!to) return null;
  const theirs = report.sides.filter((x) => x !== win).flatMap(owners);
  const box = el('div.rep-land', { hidden: true });
  (async () => {
    const { provinceOffer } = await import('./province-transfer-ui.js');
    for (const it of iconsOf(win)) {
      const [lng, lat] = it.geometry.coordinates;
      const offer = await provinceOffer({ lat, lng }, to);
      if (!offer || (theirs.length && !theirs.includes(offer.owner))) continue;
      box.append(el('span', {}, t('Kazanan birliğin bulunduğu il: {p}. Sınır kendiliğinden değişmez.', 'The winning unit is in {p}. The border does not change on its own.', { p: offer.name })),
        markWrite(el('button.btn.sm', { type: 'button', dataset: { field: 'rep.land' }, title: t('İl aktar penceresi bu alıcıyla açılır; onaylamadan hiçbir şey değişmez', 'Opens the transfer window with this receiver; nothing changes until you confirm'), onclick: () => { leave(); offer.open(); } }, offer.label)));
      box.hidden = false;
      return;
    }
  })().catch((e) => console.error('[rapor] il onerisi', e));
  return box;
}

// SPEC-v47 C5: iki yanin kaybini yerine koymanin tutari. Hesap (bag motoru) tembel iner; kayip yoksa bolum cikmaz
export function replaceBlock(report, nameOf) {
  const slot = el('div.rep-replace-slot', { hidden: true });
  import('./army-cost.js').then(async (m) => {
    await m.ready;
    const node = m.replaceSection(report, nameOf);
    if (node) { slot.append(node); slot.hidden = false; }
  }).catch((e) => console.error('[rapor] yerine koyma tutari', e));
  return slot;
}

// Catismaya ozel kosul secildiyse rapor bunu soyler
export const conditionsLabel = (report) => (report.ownConditions === true
  ? t('Koşullar (yalnız bu çatışma): {c}', 'Conditions (this battle only): {c}', { c: conditionsText(report.conditions, { all: true }) })
  : t('Koşullar: {c}', 'Conditions: {c}', { c: conditionsText(report.conditions, { all: true }) }));
export const ownConditionsOf = (report) => (report.ownConditions === true && report.conditions ? { conditions: { ...report.conditions } } : {});

// ---------------------------------------------------------------- uzaktan vurus

export function counterText(plan) {
  const list = plan.counters || [];
  if (!list.length) return '';
  return t('Karşı ateş bekleniyor: {names}. Vuran topçu, roketatar ve gemi kayıp verebilir.', 'Counter-fire expected: {names}. The striking artillery, rockets and ships may take losses.', { names: list.map(itemTitle).join(', ') });
}
