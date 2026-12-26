// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 Y7 (AL-01): bir masanin acik duran duzenleme kutusu, oteki
// masanin arada gizledigi bulteni ya da anlasmayi yeniden herkese acmaz. GERCEK sunucu kurallari; sahte olan yalniz soket ve sayfadir.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import { dom, field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';
import { editStamp } from '../../shared/edit-stamp.js';

const PD = await import('../../public/js/pacts-dialog.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let oteki = null;
let delege = null;
const act = (kind, payload = {}, by = masa) => applyOp(S, by, { kind, ...payload }, {}).data;
const sync = () => { const st = buildFullState(S); store.setState({ ...filterStateFor(st, masa), profiles: st.profiles }); };
const pact = () => S.settings.pacts[0];
const sees = () => filterStateFor(buildFullState(S), delege);
const at = (f) => field(modalBox(), f);

beforeEach(() => {
  modalRoot.replaceChildren();
  dom.toasts.replaceChildren();
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  oteki = makeProfile({ username: 'masa2', displayName: 'Masa 2', role: 'admin', passHash: HASH });
  delege = makeProfile({ username: 'bir', displayName: 'Bir', role: 'delegate', passHash: HASH });
  S = newSessionData({ name: 'Y7', admin: masa });
  S.profiles.push(oteki, delege);
  net.sent.length = 0;
  net.answer = (kind, data) => { const r = act(kind, data); sync(); return r || {}; };
});

test('ozet: anahtar sirasindan ve sabitlemeden bagimsiz; gorunurluk, metin ya da gorsel degisince baska', () => {
  const b = { id: 'bn_aaaaaa', text: 'x', visibility: { mode: 'public', allowedProfiles: [], allowedGroups: [] }, media: [{ id: 'md_1' }] };
  const same = { media: [{ id: 'md_1' }], visibility: { allowedGroups: [], mode: 'public', allowedProfiles: [] }, text: 'x', id: 'bn_aaaaaa', pinned: true };
  assert.equal(editStamp(same), editStamp(b));
  for (const o of [{ text: 'y' }, { visibility: { ...b.visibility, mode: 'admin' } }, { media: [] }]) assert.notEqual(editStamp({ ...b, ...o }), editStamp(b));
});

test('sunucu: eski kopyanin ozetiyle gelen bulten ve anlasma kaydi reddedilir, hicbir sey yazilmaz; ozetsiz eski istemci bugunku gibi', () => {
  const { bulletin } = act('bulletin:add', { text: 'Tur 1', visibility: { mode: 'public' } });
  act('pact:sign', { type: 'resolution', text: 'Karar', visibility: { mode: 'public' } });
  const old = pact();
  act('bulletin:update', { id: bulletin.id, visibility: { mode: 'admin' } }, oteki);
  act('pact:update', { id: old.id, visibility: { mode: 'admin' } }, oteki);
  const was = JSON.stringify([S.bulletins, S.settings, S.rev]);
  assert.throws(() => act('bulletin:update', { id: bulletin.id, ifStamp: editStamp(bulletin), text: 'Tur 1.', visibility: { mode: 'public' } }), /öteki masada değişti/);
  assert.throws(() => act('pact:update', { id: old.id, ifStamp: editStamp(old), text: 'Karar.' }), /öteki masada değişti/);
  assert.equal(JSON.stringify([S.bulletins, S.settings, S.rev]), was);
  assert.equal((sees().bulletins || []).length, 0);
  // guncel ozet ve yalniz metin: gorunurluk oldugu gibi kalir
  act('bulletin:update', { id: bulletin.id, ifStamp: editStamp(S.bulletins[0]), text: 'Tur 1.' });
  act('pact:update', { id: old.id, ifStamp: editStamp(pact()), text: 'Karar.' });
  assert.deepEqual([S.bulletins[0].text, S.bulletins[0].visibility.mode, pact().text, pact().visibility.mode], ['Tur 1.', 'admin', 'Karar.', 'admin']);
  act('bulletin:update', { id: bulletin.id, text: 'Tur 2' });
  assert.equal(S.bulletins[0].text, 'Tur 2');
  // sabitlemek duzenlemeyi dusurmez
  const s = editStamp(S.bulletins[0]);
  act('bulletin:pin', { id: bulletin.id }, oteki);
  act('bulletin:update', { id: bulletin.id, ifStamp: s, text: 'Tur 3' });
  assert.deepEqual([S.bulletins[0].text, S.bulletins[0].pinned], ['Tur 3', true]);
});

test('anlasma penceresi: oteki masa gizleyince pencere guncel gorunurlugu gosterir; kaydetmek yalniz degisen metni yollar', async () => {
  act('pact:sign', { type: 'resolution', text: 'Karar', visibility: { mode: 'public' } });
  sync();
  const done = PD.openPactDialog({ edit: store.raw.session.settings.pacts[0] });
  await wait(30);
  assert.equal(at('pact.see.public').getAttribute('aria-pressed'), 'true');
  at('pact.text').value = 'Karar (düzeltildi)';
  act('pact:update', { id: pact().id, visibility: { mode: 'admin' } }, oteki);
  sync();
  await wait(10);
  assert.equal(at('pact.see.admin').getAttribute('aria-pressed'), 'true');
  assert.equal(at('pact.text').value, 'Karar (düzeltildi)', 'masanin yazdigi kalir');
  assert.match(dom.toasts.textContent, /öteki masada değişti/);
  fire(at('pact.ok'), 'click');
  await wait(40);
  const sent = net.sent.filter((x) => x.kind === 'pact:update').at(-1);
  assert.equal('visibility' in sent, false);
  assert.equal('end' in sent, false);
  assert.deepEqual([pact().text, pact().visibility.mode], ['Karar (düzeltildi)', 'admin']);
  await done;
});

test('anlasma penceresi: yama gec kalirsa sunucu reddeder; pencere acik kalir, guncellenir ve ikinci kayit gecer', async () => {
  act('pact:sign', { type: 'resolution', text: 'Karar', visibility: { mode: 'public' } });
  sync();
  const done = PD.openPactDialog({ edit: store.raw.session.settings.pacts[0] });
  await wait(30);
  at('pact.text').value = 'Yeni metin';
  act('pact:update', { id: pact().id, visibility: { mode: 'admin' } }, oteki); // bu masa henuz duymadi
  net.answer = (kind, data) => { try { return act(kind, data) || {}; } finally { sync(); } };
  fire(at('pact.ok'), 'click');
  await wait(60);
  assert.deepEqual([pact().text, pact().visibility.mode], ['Karar', 'admin'], 'eski kopya yazilmadi');
  assert.ok(at('pact.ok'), 'pencere acik');
  assert.equal(at('pact.see.admin').getAttribute('aria-pressed'), 'true');
  fire(at('pact.ok'), 'click');
  await wait(60);
  assert.deepEqual([pact().text, pact().visibility.mode], ['Yeni metin', 'admin']);
  await done;
});

test('v49: anlasma haberi iki dilli; masanin metni sonda bir kez durur, uzunsa da kutuya sigar', () => {
  act('pact:sign', { type: 'resolution', text: 'x'.repeat(500), visibility: { mode: 'public' } });
  sync();
  const n = PD.newsText(pact()).split('\n\n');
  assert.deepEqual(n, ['BM kararı kabul edildi.', 'A UN resolution has been adopted.', 'x'.repeat(500)]);
  assert.deepEqual(PD.newsText({ ...pact(), text: '', end: '2026-05-01' }).split('\n\n'), ['BM kararı kabul edildi. Bitiş: 01/05/2026.', 'A UN resolution has been adopted. Ends: 01/05/2026.']);
});
