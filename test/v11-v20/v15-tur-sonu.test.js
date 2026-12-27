// SPEC-v15 3 (kol A): tur sonu penceresinin saf yardimcilari. Kurgusal Model BM kriz haritasi oyunu; zararsiz arayuz
// kodu. Burada DOM yok: gun ekleme, gun sayisi, ad onerisi, adim plani, adim durum makinesi (sira, ilk hatada durma,
// "Kalanlari uygula", zaman asiminda kimlik kumesiyle esleme, belirsiz durum) ve bulten ozeti. Sunucu cagrilari sahte
// op ile enjekte edilir; gercek sunucuyla akis test/v15-tur-sonu-akis.test.js icinde.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
globalThis.localStorage = memoryStorage();
globalThis.localStorage.setItem('nomos.lang', 'tr');
globalThis.sessionStorage = memoryStorage();
globalThis.window = globalThis;
globalThis.addEventListener ||= () => {};
globalThis.removeEventListener ||= () => {};

const RE = await import('../../public/js/roundend.js');
const { compareBulletinText } = await import('../../public/js/updates.js');
const { BULLETIN_TEXT_MAX } = await import('../../shared/bulletins.js');
const { SNAPSHOT_MAX } = await import('../../server/ops.js');
const { addGameDays } = await import('../../shared/schema.js');

const codedErr = (msg, code) => Object.assign(new Error(msg), code ? { code } : {});

// ================================================================ addDaysIso ve parseDays

test('addDaysIso: UTC, ay ve yil sonu, artik yil, 365 gun, 9999 sonrasi ve gecersiz girdi null', () => {
  const { addDaysIso } = RE;
  assert.equal(addDaysIso('2026-11-16', 1), '2026-11-17');
  assert.equal(addDaysIso('2026-11-30', 1), '2026-12-01', 'ay sonu');
  assert.equal(addDaysIso('2026-12-31', 1), '2027-01-01', 'yil sonu');
  assert.equal(addDaysIso('2028-02-28', 1), '2028-02-29', 'artik yil');
  assert.equal(addDaysIso('2028-02-29', 1), '2028-03-01');
  assert.equal(addDaysIso('2027-02-28', 1), '2027-03-01', 'artik olmayan yil');
  assert.equal(addDaysIso('2100-02-28', 1), '2100-03-01', '100e bolunen yil artik degil');
  assert.equal(addDaysIso('2000-02-28', 1), '2000-02-29', '400e bolunen yil artik');
  assert.equal(addDaysIso('2026-01-01', 365), '2027-01-01');
  assert.equal(addDaysIso('2028-01-01', 365), '2028-12-31', 'artik yilda 365 gun');
  assert.equal(addDaysIso('9999-12-30', 1), '9999-12-31');
  assert.equal(addDaysIso('9999-12-31', 1), null, '9999 yilini asan sonuc null (sunucu da reddederdi)');
  assert.equal(addDaysIso('0099-03-01', 1), '0099-03-02', 'iki haneli yil Date tuzagina dusmez');
  for (const bad of ['', null, undefined, '2026-02-30', '2026-13-01', '16/11/2026', '2026-1-1', 5]) {
    assert.equal(addDaysIso(bad, 1), null, String(bad));
  }
  for (const n of [0, -1, 2.5, NaN, '1', 366]) assert.equal(addDaysIso('2026-11-16', n), null, `gun ${n}`);
  // sunucunun ayni isi yapan yardimcisiyla (shared/schema.js addGameDays) ayni sonuc
  for (const [iso, n] of [['2026-11-16', 1], ['2028-02-28', 2], ['2026-12-31', 365], ['1999-12-31', 1]]) {
    assert.equal(addDaysIso(iso, n), addGameDays(iso, n), `${iso} + ${n}`);
  }
});

test('parseDays: 1-365 tam sayi; bosluk kirpilir; digerleri null', () => {
  const { parseDays } = RE;
  assert.equal(parseDays('1'), 1);
  assert.equal(parseDays(' 7 '), 7);
  assert.equal(parseDays('365'), 365);
  assert.equal(parseDays(3), 3);
  for (const bad of ['0', '-1', '2.5', '400', 'abc', '', ' ', '1e2', '0x10', '+3', null, undefined, 366, 1.5]) {
    assert.equal(parseDays(bad), null, String(bad));
  }
});

// ================================================================ ad onerisi ve tur secenekleri

test('roundNumberFor: elle kaydedilmis tur sayisi + 1, otomatik turlar sayilmaz; liste yoksa null', () => {
  const { roundNumberFor } = RE;
  assert.equal(roundNumberFor([]), 1);
  assert.equal(roundNumberFor([
    { id: 'n_a', name: 'Tur 1 sonu', createdAt: 1 },
    { id: 'n_b', name: 'Geri yükleme öncesi (x)', createdAt: 2, auto: true },
    { id: 'n_c', name: 'x', nameEn: 'Before restore (x)', createdAt: 3 },
    { id: 'n_d', name: 'Tur 2 sonu', createdAt: 4, missing: true },
  ]), 3, 'dosyasi olmayan tur da sayilir (log.js createSnapshot ile ayni)');
  assert.equal(roundNumberFor(null), null);
  assert.equal(roundNumberFor(undefined), null);
});

test('compareChoices: elle kaydedilenler yeniden eskiye, sonra otomatikler; dosyasi olmayan yok; varsayilan onceki tur', () => {
  const list = [
    { id: 'n_a', name: 'Tur 1 sonu', createdAt: 10 },
    { id: 'n_b', name: 'Geri yükleme öncesi (x)', createdAt: 30, auto: true },
    { id: 'n_c', name: 'Tur 2 sonu', createdAt: 20 },
    { id: 'n_d', name: 'Tur 3 sonu', createdAt: 40, missing: true },
  ];
  const c = RE.compareChoices(list);
  assert.deepEqual(c.options.map((o) => [o.id, o.auto]), [['n_c', false], ['n_a', false], ['n_b', true]]);
  assert.equal(c.defaultId, 'n_c', 'en yeni, elle kaydedilmis, dosyasi duran tur');
  assert.deepEqual(RE.compareChoices([{ id: 'n_b', name: 'Before restore', createdAt: 1, auto: true }]).defaultId, null,
    'yalniz otomatik tur varsa onceki tur yok: adim pasif');
  assert.equal(RE.compareChoices(null).defaultId, null);
  assert.deepEqual(RE.compareChoices(null).options, []);
});

test('ROUNDS_MAX sunucunun SNAPSHOT_MAX degeriyle ayni; dolu listede silinecek en eski tur', () => {
  assert.equal(RE.ROUNDS_MAX, SNAPSHOT_MAX);
  const full = Array.from({ length: SNAPSHOT_MAX }, (_, i) => ({ id: `n_${i}`, name: `T${i}`, createdAt: 1000 - i }));
  // sunucu (addRound) listenin basindakini dusurur
  assert.equal(RE.roundToDrop(full).id, 'n_0');
  assert.equal(RE.roundToDrop(full.slice(1)), null);
  assert.equal(RE.roundToDrop(null), null);
});

// ================================================================ plan

const baseForm = () => ({
  save: { on: true, name: 'Tur 3 sonu' },
  date: { on: true, days: '1' },
  cond: { on: false, time: 'day', weather: 'clear' },
  compare: { on: true, fromId: 'n_prev' },
});
const ctx0 = { gameDate: '2026-11-16' };

test('planSteps: varsayilanlarda sira tur kaydi, karsilastirma, tek session:update, bulten; to yeni turun yer tutucusu', () => {
  const p = RE.planSteps(baseForm(), ctx0, RE.initialState());
  assert.equal(p.error, null);
  assert.deepEqual(p.tasks.map((x) => x.key), ['save', 'compare', 'settings', 'compose']);
  assert.deepEqual(p.tasks[0], { key: 'save', steps: [1], kind: 'snapshot:create', payload: { name: 'Tur 3 sonu', nameEn: '' } });
  assert.deepEqual(p.tasks[1].payload, { from: 'n_prev', to: RE.SAVED_ROUND });
  assert.deepEqual(p.tasks[2], { key: 'settings', steps: [2], kind: 'session:update', payload: { patch: { settings: { gameDate: '2026-11-17' } } } });
  assert.deepEqual(p.tasks[3].steps, [4]);
});

test('planSteps: 2+3 tek session:update; yalniz 3 yalniz conditions; yalniz 4 iken to current; ad bossa oneri', () => {
  const f = baseForm();
  f.cond = { on: true, time: 'night', weather: 'rain' };
  f.date.days = ' 3 ';
  let p = RE.planSteps(f, ctx0, RE.initialState());
  const upd = p.tasks.filter((x) => x.kind === 'session:update');
  assert.equal(upd.length, 1, 'tek yayin, tek geri al adimi');
  assert.deepEqual(upd[0].steps, [2, 3]);
  assert.deepEqual(upd[0].payload.patch.settings, { gameDate: '2026-11-19', conditions: { time: 'night', weather: 'rain' } });

  const only3 = { save: { on: false, name: '' }, date: { on: false, days: '1' }, cond: { on: true, time: 'night', weather: 'fog' }, compare: { on: false, fromId: null } };
  p = RE.planSteps(only3, ctx0, RE.initialState());
  assert.deepEqual(p.tasks.map((x) => x.key), ['settings']);
  assert.deepEqual(p.tasks[0].payload.patch.settings, { conditions: { time: 'night', weather: 'fog' } });

  const only4 = { ...only3, cond: { on: false, time: 'day', weather: 'clear' }, compare: { on: true, fromId: 'n_prev' } };
  p = RE.planSteps(only4, ctx0, RE.initialState());
  assert.deepEqual(p.tasks.map((x) => x.key), ['compare', 'compose']);
  assert.deepEqual(p.tasks[0].payload, { from: 'n_prev', to: 'current' });

  const blank = baseForm();
  blank.save.name = '   ';
  p = RE.planSteps(blank, { ...ctx0, suggestedName: 'Tur 3 sonu' }, RE.initialState());
  assert.equal(p.tasks[0].payload.name, 'Tur 3 sonu');
  blank.save.name = 'x'.repeat(200);
  assert.equal(RE.planSteps(blank, ctx0, RE.initialState()).tasks[0].payload.name.length, 120, 'ad 120 karakterle sinirli');
});

test('planSteps: hatalar adim numarasiyla ve iki dilli; hicbir is gitmez', () => {
  const none = { save: { on: false, name: '' }, date: { on: false, days: '1' }, cond: { on: false, time: 'day', weather: 'clear' }, compare: { on: false, fromId: null } };
  let p = RE.planSteps(none, ctx0, RE.initialState());
  assert.deepEqual(p.tasks, []);
  assert.equal(p.error.step, 0);
  assert.ok(p.error.tr.includes('En az bir adım seçin') && p.error.en.includes('Choose at least one step'));
  for (const days of ['0', '-1', '2.5', '400', 'abc', '']) {
    const f = baseForm(); f.date.days = days;
    p = RE.planSteps(f, ctx0, RE.initialState());
    assert.equal(p.error.step, 2, days);
    assert.deepEqual(p.tasks, [], 'gecersiz gun sayisinda hicbir islem gitmez');
    assert.match(p.error.en, /1 to 365/);
  }
  p = RE.planSteps(baseForm(), { gameDate: '' }, RE.initialState());
  assert.equal(p.error.step, 2, 'tarih yokken tarih adimi calismaz');
  p = RE.planSteps(baseForm(), { gameDate: '9999-12-31' }, RE.initialState());
  assert.equal(p.error.step, 2);
  assert.match(p.error.tr, /geçerli bir gün değil/);
  const f = baseForm(); f.compare.fromId = null;
  p = RE.planSteps(f, ctx0, RE.initialState());
  assert.equal(p.error.step, 4);
});

test('planSteps: yapilmis adimlar plana girmez; tur yapildiysa karsilastirma yeni kimligi kullanir', () => {
  const st = { ...RE.initialState(), done: { 1: true }, savedId: 'n_new' };
  const p = RE.planSteps(baseForm(), ctx0, st);
  assert.deepEqual(p.tasks.map((x) => x.key), ['compare', 'settings', 'compose']);
  assert.deepEqual(p.tasks[0].payload, { from: 'n_prev', to: 'n_new' });
  const st2 = { ...st, done: { 1: true, 2: true }, cmp: { items: {} } };
  assert.deepEqual(RE.planSteps(baseForm(), ctx0, st2).tasks.map((x) => x.key), ['compose'], 'karsilastirma alinmissa yeniden istenmez');
  // her sey yapildiysa ve 4 de isaretsizse "En az bir adim" degil: yapilacak is kalmadi
  const f = baseForm(); f.compare.on = false;
  const st3 = { ...RE.initialState(), done: { 1: true, 2: true }, savedId: 'n_new' };
  const p3 = RE.planSteps(f, ctx0, st3);
  assert.deepEqual(p3.tasks, []);
  assert.equal(p3.error.step, 0);
});

// ================================================================ durum makinesi

function fakeOp(script) {
  const calls = [];
  const fn = async (kind, payload) => {
    calls.push({ kind, payload });
    const h = script[kind];
    if (typeof h === 'function') return h(payload, calls);
    if (h instanceof Error) throw h;
    return h;
  };
  fn.calls = calls;
  return fn;
}
const CMP = { from: { id: 'n_prev', name: 'Tur 2 sonu' }, to: { id: 'n_new', name: 'Tur 3 sonu' }, items: { added: { total: 2 } } };

test('runSteps: varsayilanlar sirayla calisir; karsilastirma yeni tur kimligini alir; bulten adimi istemciye kalir', async () => {
  const op = fakeOp({
    'snapshot:create': { snapshot: { id: 'n_new', name: 'Tur 3 sonu', createdAt: 5 } },
    'snapshot:compare': { compare: CMP },
    'session:update': {},
  });
  const plan = RE.planSteps(baseForm(), ctx0, RE.initialState());
  const st = await RE.runSteps(plan.tasks, RE.initialState(), { op, listRounds: async () => [], knownIds: new Set() });
  assert.deepEqual(op.calls.map((c) => c.kind), ['snapshot:create', 'snapshot:compare', 'session:update']);
  assert.deepEqual(op.calls[1].payload, { from: 'n_prev', to: 'n_new' });
  assert.equal(st.finished, true);
  assert.equal(st.error, null);
  assert.equal(st.savedId, 'n_new');
  assert.deepEqual(st.cmp, CMP);
  assert.deepEqual(st.done, { 1: true, 2: true });
  assert.equal(st.composePending, true, 'bulten taslagi pencere kapaninca konur');
});

test('nextStep ve applyResult: saf; hata durdurur, yapilan isaretlenir, durum kopyalanir', () => {
  const plan = RE.planSteps(baseForm(), ctx0, RE.initialState());
  let st = RE.initialState();
  assert.equal(RE.nextStep(plan.tasks, st).key, 'save');
  const st1 = RE.applyResult(st, plan.tasks[0], { ok: true, data: { snapshot: { id: 'n_new' } } });
  assert.notEqual(st1, st, 'yeni nesne');
  assert.deepEqual(st.done, {}, 'eski durum degismez');
  assert.equal(st1.savedId, 'n_new');
  assert.equal(RE.nextStep(plan.tasks, st1).key, 'compare');
  const st2 = RE.applyResult(st1, plan.tasks[1], { ok: false, error: new Error('Kriz turu bulunamadı') });
  assert.equal(st2.error.step, 4);
  assert.equal(st2.error.message, 'Kriz turu bulunamadı');
  assert.equal(RE.nextStep(plan.tasks, st2), null, 'hata varken sonraki adim yok');
  st = RE.clearError(st2);
  assert.equal(RE.nextStep(plan.tasks, st).key, 'compare');
});

test('runSteps: ilk hatada durur; tarih ilerlemez; "Kalanlari uygula" yalniz kalanlari calistirir', async () => {
  let fail = true;
  const op = fakeOp({
    'snapshot:create': { snapshot: { id: 'n_new', name: 'Tur 3 sonu', createdAt: 5 } },
    'snapshot:compare': () => { if (fail) throw new Error('Bu kriz turunun dosyası yok'); return { compare: CMP }; },
    'session:update': {},
  });
  let st = await RE.runSteps(RE.planSteps(baseForm(), ctx0, RE.initialState()).tasks, RE.initialState(), { op, listRounds: async () => [], knownIds: new Set() });
  assert.deepEqual(op.calls.map((c) => c.kind), ['snapshot:create', 'snapshot:compare']);
  assert.equal(st.finished, false);
  assert.equal(st.error.step, 4);
  assert.deepEqual(st.done, { 1: true });
  assert.equal(RE.applyLabel(st).en, 'Apply the rest');
  assert.equal(RE.applyLabel(RE.initialState()).en, 'Apply');
  fail = false;
  st = RE.clearError(st);
  st = await RE.runSteps(RE.planSteps(baseForm(), ctx0, st).tasks, st, { op, listRounds: async () => [], knownIds: new Set() });
  assert.deepEqual(op.calls.map((c) => c.kind), ['snapshot:create', 'snapshot:compare', 'snapshot:compare', 'session:update'], 'tur ikinci kez kaydedilmez');
  assert.deepEqual(op.calls[2].payload, { from: 'n_prev', to: 'n_new' });
  assert.equal(st.finished, true);
});

test('runSteps: tur kaydi reddedilince (dosya yazilamadi) hicbir sey calismaz', async () => {
  const op = fakeOp({ 'snapshot:create': new Error('Kriz turu diske yazılamadı'), 'snapshot:compare': { compare: CMP }, 'session:update': {} });
  const st = await RE.runSteps(RE.planSteps(baseForm(), ctx0, RE.initialState()).tasks, RE.initialState(), { op, listRounds: async () => [], knownIds: new Set() });
  assert.deepEqual(op.calls.map((c) => c.kind), ['snapshot:create']);
  assert.equal(st.error.step, 1);
  assert.deepEqual(st.done, {});
});

test('runSteps zaman asimi: kimlik kumesinde olmayan ve adi ayni tur varsa yapilmis sayilir; saat okunmaz', async () => {
  const known = new Set(['n_prev', 'n_old']);
  const op = fakeOp({ 'snapshot:create': codedErr('Sunucu yanıt vermedi', 'timeout'), 'snapshot:compare': { compare: CMP }, 'session:update': {} });
  // sunucu saati istemciden geride: createdAt eski gorunur; karar yine dogru
  const list = [
    { id: 'n_old', name: 'Tur 3 sonu', createdAt: 1 }, // adi ayni ama pencere acilmadan vardi
    { id: 'n_prev', name: 'Tur 2 sonu', createdAt: 2 },
    { id: 'n_late', name: 'Tur 3 sonu', createdAt: 0 },
  ];
  let lists = 0;
  const st = await RE.runSteps(RE.planSteps(baseForm(), ctx0, RE.initialState()).tasks, RE.initialState(),
    { op, listRounds: async () => { lists++; return list; }, knownIds: known });
  assert.equal(lists, 1);
  assert.equal(st.savedId, 'n_late');
  assert.deepEqual(op.calls.map((c) => c.kind), ['snapshot:create', 'snapshot:compare', 'session:update'], 'tur yeniden gonderilmez');
  assert.deepEqual(op.calls[1].payload.to, 'n_late');
  assert.equal(st.finished, true);
});

test('runSteps zaman asimi: eslesen tur yoksa adim hatali, tarih calismaz; ikinci basista tur yeniden gonderilir', async () => {
  let timeout = true;
  const op = fakeOp({
    'snapshot:create': () => { if (timeout) throw codedErr('Sunucu yanıt vermedi', 'timeout'); return { snapshot: { id: 'n_new' } }; },
    'snapshot:compare': { compare: CMP },
    'session:update': {},
  });
  const deps = { op, listRounds: async () => [{ id: 'n_prev', name: 'Tur 2 sonu' }], knownIds: new Set(['n_prev']) };
  let st = await RE.runSteps(RE.planSteps(baseForm(), ctx0, RE.initialState()).tasks, RE.initialState(), deps);
  assert.equal(st.error.step, 1);
  assert.equal(st.unknown, false);
  assert.deepEqual(op.calls.map((c) => c.kind), ['snapshot:create']);
  timeout = false;
  st = RE.clearError(st);
  st = await RE.runSteps(RE.planSteps(baseForm(), ctx0, st).tasks, st, deps);
  assert.deepEqual(op.calls.map((c) => c.kind), ['snapshot:create', 'snapshot:create', 'snapshot:compare', 'session:update']);
});

test('runSteps zaman asimi: liste de alinamazsa belirsiz; tarih calismaz; bildirim iki dilli; sonra liste gelirse cozulur', async () => {
  let listOk = false;
  const op = fakeOp({ 'snapshot:create': codedErr('Sunucu yanıt vermedi', 'timeout'), 'snapshot:compare': { compare: CMP }, 'session:update': {} });
  const deps = {
    op,
    listRounds: async () => { if (!listOk) throw codedErr('Sunucu yanıt vermedi', 'timeout'); return [{ id: 'n_prev' }, { id: 'n_x', name: 'Tur 3 sonu' }]; },
    knownIds: new Set(['n_prev']),
  };
  let st = await RE.runSteps(RE.planSteps(baseForm(), ctx0, RE.initialState()).tasks, RE.initialState(), deps);
  assert.equal(st.unknown, true);
  assert.equal(st.error.step, 1);
  assert.equal(st.error.message, RE.UNKNOWN_TEXT.tr);
  assert.equal(RE.UNKNOWN_TEXT.tr, 'Kayıt noktasının alınıp alınmadığı anlaşılamadı; Geçmiş panelinden bakın.');
  assert.equal(RE.UNKNOWN_TEXT.en, 'Could not tell whether the save point was taken; check the History panel.');
  assert.deepEqual(op.calls.map((c) => c.kind), ['snapshot:create'], 'tarih adimi calismaz');
  // ikinci basis: liste hala yoksa tur yeniden GONDERILMEZ (yinelenen tur olmasin), belirsiz kalir
  st = await RE.runSteps(RE.planSteps(baseForm(), ctx0, RE.clearError(st)).tasks, RE.clearError(st), deps);
  assert.equal(st.unknown, true);
  assert.deepEqual(op.calls.map((c) => c.kind), ['snapshot:create']);
  // liste gelince: tur bulunur, yeniden gonderilmeden devam edilir
  listOk = true;
  st = await RE.runSteps(RE.planSteps(baseForm(), ctx0, RE.clearError(st)).tasks, RE.clearError(st), deps);
  assert.equal(st.unknown, false);
  assert.equal(st.savedId, 'n_x');
  assert.deepEqual(op.calls.map((c) => c.kind), ['snapshot:create', 'snapshot:compare', 'session:update']);
});

test('runSteps: pencere acilirken liste alinamadiysa (kimlik kumesi yok) zaman asimi belirsizdir', async () => {
  const op = fakeOp({ 'snapshot:create': codedErr('Sunucu yanıt vermedi', 'timeout') });
  const st = await RE.runSteps(RE.planSteps(baseForm(), ctx0, RE.initialState()).tasks, RE.initialState(),
    { op, listRounds: async () => [{ id: 'n_x', name: 'Tur 3 sonu' }], knownIds: null });
  assert.equal(st.unknown, true);
});

test('runSteps: baglanti yok (offline) zaman asimi degildir; listeye bakilmaz', async () => {
  let lists = 0;
  const op = fakeOp({ 'snapshot:create': codedErr('Sunucuya bağlı değil', 'offline') });
  const st = await RE.runSteps(RE.planSteps(baseForm(), ctx0, RE.initialState()).tasks, RE.initialState(),
    { op, listRounds: async () => { lists++; return []; }, knownIds: new Set() });
  assert.equal(lists, 0);
  assert.equal(st.unknown, false);
  assert.equal(st.error.step, 1);
});

test('runSteps: tarih adimi zaman asiminda yeniden denenmez, hata olarak durur (tek session:update)', async () => {
  const op = fakeOp({ 'snapshot:create': { snapshot: { id: 'n_new' } }, 'snapshot:compare': { compare: CMP }, 'session:update': codedErr('Sunucu yanıt vermedi', 'timeout') });
  const st = await RE.runSteps(RE.planSteps(baseForm(), ctx0, RE.initialState()).tasks, RE.initialState(), { op, listRounds: async () => [], knownIds: new Set() });
  assert.equal(st.error.step, 2);
  assert.deepEqual(st.done, { 1: true });
  assert.equal(op.calls.filter((c) => c.kind === 'session:update').length, 1);
});

test('matchSavedRound: kumede olmayan, adi ayni (kirpilmis, 120 karakter) en yeni tur', () => {
  const known = new Set(['n_a']);
  assert.equal(RE.matchSavedRound([{ id: 'n_a', name: 'X' }], known, 'X'), null);
  assert.equal(RE.matchSavedRound([{ id: 'n_b', name: 'X' }], known, '  X  ').id, 'n_b');
  assert.equal(RE.matchSavedRound([{ id: 'n_b', name: 'Y' }], known, 'X'), null);
  assert.equal(RE.matchSavedRound([{ id: 'n_b', name: 'x'.repeat(120) }], known, 'x'.repeat(130)).id, 'n_b');
  assert.equal(RE.matchSavedRound([{ id: 'n_b', name: 'X', createdAt: 1 }, { id: 'n_c', name: 'X', createdAt: 2 }], known, 'X').id, 'n_c');
  assert.equal(RE.matchSavedRound(null, known, 'X'), null);
});

// ================================================================ bulten ozeti

test('roundEndBulletinText: compareBulletinText sayilari, tarih ve kosul satiri iki dilde; ad yok; 2000 karakter', () => {
  const cmp = { from: { name: 'Tur 2 sonu' }, to: { name: 'Tur 3 sonu' }, items: { added: { total: 2 }, removed: { total: 1 }, changed: { total: 3 } }, countries: { added: { total: 1 } }, battles: { total: 1 } };
  const base = compareBulletinText(cmp);
  const [trBase, enBase] = base.split('\n\n');
  const text = RE.roundEndBulletinText(cmp, { gameDate: '2026-11-17', conditions: { time: 'night', weather: 'rain' } });
  const [tr, en] = text.split('\n\n');
  assert.equal(tr, `Oyun tarihi: 17/11/2026 · Gece · Yağmurlu\n${trBase}`);
  assert.equal(en, `Game date: 17/11/2026 · Night · Rain\n${enBase}`);
  // varsayilan kosullar da yazilir (Gunduz, Acik)
  const t2 = RE.roundEndBulletinText(cmp, { gameDate: '2026-11-17', conditions: { time: 'day', weather: 'clear' } });
  assert.ok(t2.startsWith('Oyun tarihi: 17/11/2026 · Gündüz · Açık\n'));
  // tarih yoksa yalniz kosullar
  const t3 = RE.roundEndBulletinText(cmp, { conditions: { time: 'night', weather: 'fog' } });
  assert.ok(t3.startsWith('Koşullar: Gece · Sisli\n'));
  assert.ok(t3.includes('\n\nConditions: Night · Fog\n'));
  // ikisi de yoksa satir yok: duz karsilastirma metni
  assert.equal(RE.roundEndBulletinText(cmp, {}), base);
  assert.equal(RE.roundEndBulletinText(cmp), base);
  // uzun tur adlari: toplam BULLETIN_TEXT_MAX'i asmaz
  const long = { ...cmp, from: { name: 'Ş'.repeat(900) }, to: { name: 'Ğ'.repeat(900) } };
  assert.ok(Array.from(RE.roundEndBulletinText(long, { gameDate: '2026-11-17' })).length <= BULLETIN_TEXT_MAX);
  // oge, ulke ve taraf adi tasimaz (cmp'de olsa bile)
  const leaky = { ...cmp, items: { added: { total: 1, rows: [{ name: 'Gizli Birlik' }] } } };
  assert.ok(!RE.roundEndBulletinText(leaky, { gameDate: '2026-11-17' }).includes('Gizli Birlik'));
});

// ================================================================ kaynak denetimleri (iki dil, sahiplik)

test('roundend.js: her t( iki argumanli; em dash yok; promptText kullanilmaz; Enter dinlenmez', () => {
  const src = read('public/js/roundend.js');
  assert.ok(!src.includes('—'), 'em dash yok');
  assert.ok(!/promptText/.test(src));
  // t('...') tek argumanli cagri yok
  const singles = [...src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*\)/g)].map((m) => m[1]);
  assert.deepEqual(singles, []);
  assert.ok(/autoFocusInput:\s*false/.test(src));
  assert.ok(!/key\s*===\s*'Enter'/.test(src), 'Enter Uygula yapmaz');
  const css = read('public/css/roundend.css');
  for (const m of css.matchAll(/^\s*([^@{}\n][^{}\n]*)\{/gm)) {
    for (const sel of m[1].split(',')) {
      const s = sel.trim();
      if (!s || /^(from|to|\d+%)$/.test(s)) continue;
      assert.match(s, /\.re-/, `CSS secicisi .re- onekli olmali: ${s}`);
    }
  }
});

test('log.js: Kriz turlari basliginda tembel "Tur sonu…" dugmesi, baglanti yokken pasif (markWrite)', () => {
  const src = read('public/js/panels/log.js');
  assert.ok(src.includes("t('Tarihi ilerlet…', 'Advance the date…')"));
  assert.ok(/markWrite\(el\('button[^']*re-open/.test(src), 'markWrite ile isaretli');
  assert.ok(src.includes("import('../roundend.js')"));
  assert.ok(!/^import .*roundend\.js/m.test(src), 'tembel yukleme: ust duzey ice aktarim yok');
  const raw = fs.readFileSync(new URL('public/js/panels/log.js', ROOT), 'utf8');
  assert.equal(raw.split('\n').length - 1, raw.split('\r\n').length - 1, 'log.js CRLF kalir');
});
