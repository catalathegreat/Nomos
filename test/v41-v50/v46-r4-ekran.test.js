// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 capraz inceleme R4, ekran ayrintilari: baska ulkenin yuvarlanan
// kasasi ve borcu "yaklasik" yazar (O5), bildirimde para simgesi (AR-25), birlik sayisinin yaninda okunur toplam (AR-14).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import { dom, field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const DATA = JSON.parse(fs.readFileSync(new URL('../../public/data/ulke-verisi.json', import.meta.url), 'utf8'));
const { fetch: noFetch } = globalThis;
globalThis.fetch = async (url, ...a) => (String(url).endsWith('ulke-verisi.json') ? { ok: true, json: async () => DATA } : noFetch(url, ...a));

const GD = await import('../../public/js/gov-dialog.js');
const M = await import('../../public/js/gov-model.js');
const W = await import('../../public/js/world-panel.js');
const { govSection } = await import('../../public/js/panels/gov-card.js');
const { lineRow } = await import('../../public/js/panels/forces.js');
const E = await import('../../public/js/eco-notify.js');
const { LINK_BY_ID, linkPhrase } = await import('../../shared/econ-link.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

const NAMES = { TUR: 'Türkiye', SYR: 'Suriye', DEU: 'Almanya' };
GD.setGovNames({ nameOf: (c) => NAMES[c] || c, both: () => null, choices: () => [] });
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let viewer = null;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => { const st = buildFullState(S); store.setState({ ...filterStateFor(st, viewer || masa), ...(viewer ? {} : { profiles: st.profiles }) }); };
const dial = (k) => modalBox().querySelector(`[data-stat="${k}"]`);

beforeEach(async () => {
  for (let i = 0; i < 3 && modalRoot.childNodes.length; i++) { GD.closeGovDialog(); await wait(5); }
  modalRoot.replaceChildren();
  dom.toasts.replaceChildren();
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Ekran', admin: masa });
  viewer = null;
  net.answer = (kind, data) => { const r = act(kind, data); sync(); return r || {}; };
  act('session:update', { patch: { settings: { gameDate: '2026-03-01' } } });
  await GD.govDialogReady();
});

test('O5: baska ulkenin kasasi, borcu ve borc orani "~" ile yazar, okunan metinde "yaklaşık"; masa ve ulkenin delegasyonu tam okur', async () => {
  const d = makeProfile({ username: 'suriye', displayName: 'Suriye', role: 'delegate', passHash: HASH });
  S.profiles = [...S.profiles, d];
  act('gov:setup', { list: [{ id: 'TUR', kind: 'real', fill: ['econ.budget', 'baseIncome', 'baseExpense'] }, { id: 'SYR', kind: 'real', fill: ['econ.budget', 'baseIncome', 'baseExpense'] }] });
  act('gov:update', { id: 'SYR', patch: { delegation: { profiles: [d.id], groups: [] } } });
  const open = async (id) => { GD.closeGovDialog(); await wait(5); GD.openGovDialog(id); await wait(30); };
  const budget = () => dial('budget').querySelector('.gov-dial-val');

  sync();
  await open('TUR');
  assert.doesNotMatch(budget().textContent, /~/, 'masa tam okur');
  viewer = d;
  sync();
  await open('TUR');
  assert.match(budget().textContent, /^~₺/);
  assert.match(budget().getAttribute('title'), /yuvarlanarak/);
  assert.match(dial('budget').getAttribute('aria-label'), /^Kasa: yaklaşık ₺/);
  assert.match(dial('debtRatio').querySelector('.gov-dial-val').textContent, /^~%/);
  assert.match(modalBox().querySelector('.gov-debt-total').textContent, /^Toplam ~₺/);
  assert.match(modalBox().querySelector('[data-part="tile.budget"] .gov-tile-weak').textContent, /~₺/, 'grup karosu da');
  assert.match(modalBox().querySelector('[data-row="econ.budget"] .gov-mrow-val').textContent, /^~₺/);
  assert.doesNotMatch(dial('gdp').querySelector('.gov-dial-val').textContent, /~/, 'GSYIH yuvarlanmaz');
  assert.match(govSection('TUR').querySelector('.zm-sec-sum').textContent, /Kasa ~₺/);
  const row = (id) => W.worldRow(W.worldCards(store.view(), {}).find((x) => x.owner === id), { fx: store.view().session.settings.fx });
  assert.match(row('TUR').budgetText, /^~₺/);
  assert.doesNotMatch(row('SYR').budgetText, /~/);
  await open('SYR');
  assert.doesNotMatch(budget().textContent, /~/, 'kendi ulkesi tam');
  assert.doesNotMatch(dial('budget').getAttribute('aria-label'), /yaklaşık/);
});

test('AR-25: aylik net bildirimi para kodunu degil ekrandaki simgeyi yazar; grup basligi dolu geliri yok gibi gostermez', async () => {
  act('gov:setup', { list: [{ id: 'TUR', kind: 'real', fill: ['econ.budget', 'baseIncome', 'baseExpense'] }] });
  const layerId = act('layer:create', { layer: { name: 'Harita' } }).layer.id;
  const item = act('item:create', { item: { type: 'marker', layerId, geometry: { type: 'Point', coordinates: [33, 39] }, title: 'Liman', economy: { kind: 'port', owner: 'TUR', income: 5e11 } } }).item;
  sync();
  E.initEcoNotify({ store });
  const next = act('item:update', { id: item.id, patch: { status: 'destroyed' } }).item;
  store.applyPatch({ rev: (store.raw.rev || 0) + 1, items: { upsert: [next], remove: [] } });
  E.flushEcoNotify();
  const text = E.ecoNews('TUR').join(' ');
  assert.match(text, /Türkiye aylık neti [^ ]*₺/);
  assert.doesNotMatch(text, /TRY/);
  assert.equal(M.ECON_GROUPS[0].label, 'Kasa, ücret ve mülkiyet');
});

test('AR-14: on binden buyuk birlik sayisi kutunun yaninda binlik ayracla okunur, yazarken de oynar', () => {
  const count = (n) => {
    const h = {
      selectControl: () => document.createElement('select'),
      numberControl: (f, v) => { const i = document.createElement('input'); i.value = String(v); return i; },
    };
    const row = lineRow('i1', { typeId: 'infantry', count: n }, 0, [], h);
    return { big: row.querySelector('.war-force-big'), input: row.querySelector('input') };
  };
  assert.equal(count(60000).big.textContent, '60.000');
  const small = count(950);
  assert.equal(small.big.textContent, '');
  small.input.value = '125000';
  fire(small.input, 'input');
  assert.equal(small.big.textContent, '125.000');
});

test('"Nasıl yapılır?" toprak ve yeni ulkeyi anlatir; adini verdigi dugmeler gercekten var', async () => {
  const { deskCards } = await import('../../public/js/howto.js');
  const card = deskCards().find((c) => c.key === 'land');
  assert.equal(card.steps.length, 3);
  const src = fs.readFileSync(new URL('../../public/js/province-transfer-ui.js', import.meta.url), 'utf8') + fs.readFileSync(new URL('../../public/js/draw.js', import.meta.url), 'utf8');
  for (const [, name] of card.steps[0].matchAll(/"([^"]+)"/g)) assert.ok(src.includes(`t('${name}'`), name);
  assert.match(String(card.run), /data-tool="borders"/);
});

test('B56: ordu giderinin cumlesi yeni kurali anlatir (asker esdegeri degil, haritadaki birlikler)', () => {
  assert.ok(LINK_BY_ID.B56);
  assert.match(JSON.stringify(linkPhrase('B56', 1)), /Haritadaki birliklerin aylık gideri/);
});
