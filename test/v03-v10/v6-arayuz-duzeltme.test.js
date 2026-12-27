// SPEC-v6 arayuz duzeltmeleri (docs/denetim/v6-arayuz.md, docs/build/v6-duzeltme-arayuz.md). Kurgusal Model BM kriz
// haritasi oyunu; savas mekanigi oyun dengesidir.
// Istemci modulleri tarayici icin yazilmis: '/shared/...' yolunu proje klasorune ceviren bir cozumleme kancasi ve
// window/localStorage taslagiyla Node'da yuklenir. DOM gerektiren cizim yerine cizimin kullandigi saf yardimcilar sinanir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const memory = new Map();
const SESSION_TAG = [['s1|1700000000000|p_admin|session:update', { date: 'set', cond: false, gameDate: '2027-01-15', conditions: { time: 'day', weather: 'clear' } }]];
memory.set('nomos.lang', 'tr');
memory.set('nomos.logSettingsTags', JSON.stringify(SESSION_TAG));
globalThis.localStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => { memory.set(k, String(v)); },
  removeItem: (k) => { memory.delete(k); },
};
globalThis.window = globalThis;
// colorpicker My Maps katalogunu yuklemeye calisir; ag yok, bos katalog donsun
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });

const i18n = await import('../../shared/i18n.js');
const units = await import('../../shared/units.js');
const gd = await import('../../public/js/gamedate.js');
const battle = await import('../../public/js/battle.js');
const war = await import('../../public/js/panels/war.js');
const forces = await import('../../public/js/panels/forces.js');
const log = await import('../../public/js/panels/log.js');
const { store } = await import('../../public/js/store.js');

function inLang(lang, fn) {
  const prev = i18n.getLang();
  i18n.setLang(lang, { reload: false });
  try { return fn(); } finally { i18n.setLang(prev, { reload: false }); }
}

const src = (rel) => readFileSync(new URL(rel, ROOT), 'utf8');

// ---------------------------------------------------------------- 1. oyun tarihi

test('tarih: tek haneli gun ve ay, her ayirac ve sekiz rakam kabul edilir', () => {
  const cases = {
    '1/1/2026': '2026-01-01', '1.1.2026': '2026-01-01', '01-01-2026': '2026-01-01', '1 1 2026': '2026-01-01',
    '1,1,2026': '2026-01-01', '5/3/2027': '2027-03-05', ' 15/01/2027 ': '2027-01-15', '08112026': '2026-11-08',
    '29/02/2028': '2028-02-29', '01.03.2027': '2027-03-01', '1/12-2026': '2026-12-01',
  };
  for (const [text, iso] of Object.entries(cases)) assert.equal(gd.parseGameDate(text), iso, text);
  for (const bad of ['', '1/1/26', '29/02/2027', '00/01/2026', '32/01/2026', '15/13/2026', '31/12/0999', '1//1/2026', '0811202', 'abc', '1/1/2026x']) {
    assert.equal(gd.parseGameDate(bad), null, bad);
  }
});

// Klavyeden tek tek yazmayi taklit eder: her karakterden sonra oninput'un yaptigi gibi temizler
function typeInto(chars) {
  let value = '';
  for (const ch of chars) value = gd.cleanDateInput(value + ch, { typing: true });
  return value;
}

test('tarih: yazarken tek haneli gun ve ay silinmez, iki hane bitince ayirac kendiliginden gelir', () => {
  assert.equal(typeInto('1/1/2026'), '1/1/2026');
  assert.equal(gd.parseGameDate(typeInto('1/1/2026')), '2026-01-01');
  assert.equal(typeInto('1.1.2026'), '1.1.2026');
  assert.equal(typeInto('08112026'), '08/11/2026');
  assert.equal(typeInto('15/01/2027'), '15/01/2027', 'kendiliginden gelen ayiracin ustune yazilan ayirac ikilenmez');
  assert.equal(typeInto('1/12'), '1/12/');
  assert.equal(typeInto('5.03'), '5.03.', 'kullanicinin ayiraci surer');
  assert.equal(typeInto('1'), '1', 'tek hane beklenir');
  // yapistirma ya da imlec ortada: kendiliginden ayirac yok, yalniz temizlik
  assert.equal(gd.cleanDateInput('ab1/x1/2026'), '1/1/2026');
  assert.equal(gd.cleanDateInput('1//1'), '1/1');
  assert.equal(gd.cleanDateInput('/1/1/2026'), '1/1/2026');
  assert.equal(gd.cleanDateInput('08'), '08');
  assert.equal(gd.cleanDateInput('12345678901'), '1234567890');
});

test('tarih: bos kutu tarihi silmez, gecersiz tarih hata verir, ayni tarih op gondermez', () => {
  assert.deepEqual(gd.dateCommit('', '2026-11-08'), { action: 'keep', iso: '2026-11-08', text: '08/11/2026' });
  assert.deepEqual(gd.dateCommit('   ', ''), { action: 'keep', iso: '', text: '' });
  assert.deepEqual(gd.dateCommit('1/1/2026', '2026-11-08'), { action: 'set', iso: '2026-01-01', text: '01/01/2026' });
  assert.deepEqual(gd.dateCommit('08112026', ''), { action: 'set', iso: '2026-11-08', text: '08/11/2026' });
  assert.equal(gd.dateCommit('8/11/2026', '2026-11-08').action, 'keep');
  const bad = gd.dateCommit('31/02/2027', '2026-11-08');
  assert.equal(bad.action, 'invalid');
  assert.equal(bad.iso, '2026-11-08');
});

test('tarih: hata metni iki dilli', () => {
  assert.match(inLang('tr', () => gd.dateErrorText()), /^Geçerli bir tarih yazın: GG\/AA\/YYYY/);
  assert.match(inLang('en', () => gd.dateErrorText()), /^Enter a valid date: DD\/MM\/YYYY/);
});

test('tarih: cip ve Kosullar kutusu ayni ayristiriciyi ve ayni onay kuralini kullanir; silme yalniz dugmeyle', () => {
  const chip = src('public/js/gamedate.js');
  const panel = src('public/js/panels/war.js');
  assert.ok(!/function maskDate/.test(chip), 'rakam disini silen eski maske kalmadi');
  assert.match(chip, /dateCommit\(text\.value, gameDateOf\(\)\)/);
  assert.match(panel, /dateCommit\(date\.value, gameDateOf\(\)\)/);
  assert.match(panel, /cleanDateInput\(date\.value\)/);
  // setGameDate('') yalniz "Tarihi kaldir" dugmelerinde
  const clearsChip = chip.split("setGameDate('')").length - 1;
  const clearsPanel = panel.split("setGameDate('')").length - 1;
  assert.equal(clearsChip, 1);
  assert.equal(clearsPanel, 1);
  assert.match(chip, /onclick: \(\) => \{\s+text\.value = '';[\s\S]{0,120}setGameDate\(''\);/);
  assert.match(panel, /onclick: \(\) => \{ date\.value = ''; setGameDate\(''\); \}/);
});

// ---------------------------------------------------------------- 2. sivil kayip

const sides = [
  { key: 'A', label: 'Alfa', factions: [{ id: 'f_a', name: 'Alfa' }], units: [{ itemId: 'i_a', title: 'A Ordusu' }] },
  { key: 'B', label: 'Bravo', factions: [{ id: 'f_b', name: 'Bravo' }], units: [{ itemId: 'i_b', title: 'B Ordusu' }] },
];

test('sivil: vuran yan satirdaki alandan okunur, alan yoksa hedefin karsi yani', () => {
  const report = { mode: 'battle', sides };
  assert.equal(battle.civilianShooter(report, { itemId: 'i_b', casualties: 2 }), 'Alfa', 'eski rapor: B hedefini A vurdu');
  assert.equal(battle.civilianShooter(report, { itemId: 'i_a', casualties: 1 }), 'Bravo');
  assert.equal(battle.civilianShooter(report, { itemId: 'i_b', by: 'B' }), 'Bravo', 'motorun yazdigi by alani onde');
  assert.equal(battle.civilianShooter(report, { itemId: 'i_a', by: 'B' }), 'Bravo');
  assert.equal(battle.civilianShooter(report, { itemId: 'i_b', by: 'Z' }), 'Alfa', 'bilinmeyen anahtar: turetilen yan');
  assert.equal(battle.civilianShooter(report, { by: 'A' }), 'Alfa', 'hedefi raporda olmasa da by yeter');
  assert.equal(battle.civilianShooter(report, { itemId: 'i_yok' }), '', 'raporda olmayan hedef');
  assert.equal(battle.civilianShooter(report, null), '');
  assert.equal(battle.civilianShooter({ sides: [] }, { itemId: 'i_b' }), '');
  // uzaktan vurus: vuran hep A yani
  assert.equal(battle.civilianShooter({ mode: 'strike', sides }, { itemId: 'i_b' }), 'Alfa');
});

test('sivil: kayip yokken cumle notr, neden uydurmaz', () => {
  const tr = inLang('tr', () => battle.civiliansNoneText());
  const en = inLang('en', () => battle.civiliansNoneText());
  assert.equal(tr, 'Tahmini sivil kayıp yok.');
  assert.equal(en, 'No estimated civilian casualties.');
  const body = src('public/js/battle.js');
  assert.ok(!body.includes('Yerleşim yakınında vuruş olmadı'));
  assert.ok(!body.includes('No strikes near a settlement'));
  assert.match(body, /civilianShooter\(report, c\)/, 'rapor satiri vuran yani gosterir');
});

// ---------------------------------------------------------------- 3. taraflarina goster

test('istihbarat: tarafi olmayan faction icin gorunur neden, tarafi varsa bos', () => {
  const tr = inLang('tr', () => war.revealBlockedReason({ profiles: [], groups: [] }));
  const en = inLang('en', () => war.revealBlockedReason({}));
  assert.match(tr, /^Bu tarafın girişi yok; .*"Taraflar ve ilişkileri" bölümünde/);
  assert.match(en, /^This party has no sign-in, .*"Parties and relations" section/);
  assert.equal(war.revealBlockedReason({ profiles: ['p1'], groups: [] }), '');
  assert.equal(war.revealBlockedReason({ profiles: [], groups: ['g1'] }), '');
  const panel = src('public/js/panels/war.js');
  assert.match(panel, /el\('p\.war-intel-why', \{ id: reasonId\(f\) \}, blocked\)/, 'neden title disinda gorunur metin');
  assert.match(panel, /'aria-describedby': noParties \? reasonId\(f\) : undefined/);
});

// ---------------------------------------------------------------- 4. rapor zamanlari

test('rapor: gercek saat ve oyun tarihi etiketli', () => {
  const at = Date.UTC(2026, 10, 7, 23, 17);
  const time = inLang('tr', () => {
    const d = new Date(at);
    return d.toLocaleString('tr-TR', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
  });
  const tr = inLang('tr', () => battle.reportStamp({ createdAt: at, gameDate: '2027-01-15' }));
  assert.equal(tr, `Simülasyon ${time} · Oyun tarihi 15/01/2027`);
  const en = inLang('en', () => battle.reportStamp({ createdAt: at, gameDate: '2027-01-15' }));
  assert.match(en, /^Simulated .+ · Game date 15\/01\/2027$/);
  assert.equal(inLang('tr', () => battle.reportStamp({ createdAt: at })), `Simülasyon ${time}`);
  assert.equal(inLang('tr', () => battle.reportStamp({ createdAt: at, gameDate: '2027-02-30' })), `Simülasyon ${time}`);
  assert.equal(inLang('tr', () => battle.reportStamp({ gameDate: '2027-01-15' })), 'Oyun tarihi 15/01/2027');
  assert.equal(battle.reportStamp({}), '');
  assert.equal(battle.reportStamp(null), '');
});

// ---------------------------------------------------------------- 5. durus ve tahkimat

test('durus: "Mevzide" / "Dug in", tahkimat aciklamasi durustan ayri oldugunu soyler', () => {
  const dug = units.POSTURES.find((p) => p.key === 'dug_in');
  assert.equal(dug.label, 'Mevzide');
  assert.equal(dug.labelEn, 'Dug in');
  assert.ok(!units.POSTURES.some((p) => /Tahkim/i.test(p.label)), 'durus adi tahkimatla karismaz');
  assert.deepEqual(units.POSTURES.map((p) => p.key), ['attack', 'defend', 'dug_in'], 'anahtarlar (motor ve kayit) degismedi');
  const tr = inLang('tr', () => forces.fortHint());
  const en = inLang('en', () => forces.fortHint());
  assert.match(tr, /"Mevzide"/);
  assert.match(tr, /ikisi birlikte işler/);
  assert.match(en, /"Dug in"/);
  assert.match(en, /the two stack/);
  // salt okunur siper metni EN'de durus adiyla ayni olmasin
  assert.ok(!src('public/js/panels/forces.js').includes("t('Siperde', 'Dug in')"));
});

// ---------------------------------------------------------------- 6. erisilebilirlik ve gecmis

test('aria-label "Haritada göster: X" biciminde', () => {
  assert.equal(inLang('tr', () => war.showOnMapLabel('B Ordusu')), 'Haritada göster: B Ordusu');
  assert.equal(inLang('en', () => war.showOnMapLabel('Army B')), 'Show on map: Army B');
  const panel = src('public/js/panels/war.js');
  assert.ok(!panel.includes("'{name} haritada göster'"));
  assert.match(panel, /'aria-label': showOnMapLabel\(itemTitle\(item\)\)/);
});

test('gecmis: oturum ayari degisikliginin turu', () => {
  const day = { time: 'day', weather: 'clear' };
  assert.equal(log.settingsChange({ gameDate: '', conditions: day }, { gameDate: '', conditions: day }), null);
  assert.equal(log.settingsChange({ gameDate: '2027-01-15' }, { gameDate: '2027-01-15', conditions: {} }), null, 'eksik kosul varsayilan sayilir');
  assert.deepEqual(log.settingsChange({ gameDate: '' }, { gameDate: '2027-01-15' }),
    { date: 'set', cond: false, gameDate: '2027-01-15', conditions: day });
  assert.equal(log.settingsChange({ gameDate: '2027-01-15' }, { gameDate: '' }).date, 'removed');
  const both = log.settingsChange({ gameDate: '2027-01-15', conditions: day }, { gameDate: '2027-01-16', conditions: { time: 'night', weather: 'rain' } });
  assert.equal(both.date, 'set');
  assert.equal(both.cond, true);
  const pairs = [
    [{ date: 'set', cond: false }, 'oyun tarihini değiştirdi', 'changed the game date'],
    [{ date: 'removed', cond: false }, 'oyun tarihini kaldırdı', 'removed the game date'],
    [{ date: '', cond: true }, 'saat ve hava koşullarını değiştirdi', 'changed the time of day and weather'],
    [{ date: 'set', cond: true }, 'oyun tarihini ve koşulları değiştirdi', 'changed the game date and conditions'],
    [{ date: 'removed', cond: true }, 'oyun tarihini kaldırdı ve koşulları değiştirdi', 'removed the game date and changed the conditions'],
  ];
  for (const [change, tr, en] of pairs) assert.deepEqual(log.settingsChangePair(change), [tr, en]);
  assert.equal(log.settingsChangePair(null), null);
  assert.equal(inLang('tr', () => log.settingsChangeDetail(both)), '16/01/2027 · Gece · Yağmurlu');
  assert.equal(inLang('en', () => log.settingsChangeDetail(both)), '16/01/2027 · Night · Rain');
  assert.equal(inLang('tr', () => log.settingsChangeDetail({ date: '', cond: true, conditions: day })), 'Gündüz · Açık', 'varsayilana donus de yazilir');
});

test('gecmis: yalniz tek session:update kaydi ve ayni oturumda isaretlenir', () => {
  const tagged = [];
  const tag = (e, c) => tagged.push([e, c]);
  const entry = { t: 1, by: 'p', action: 'session:update' };
  const before = { id: 's1', gameDate: '', conditions: null };
  const after = { id: 's1', gameDate: '2027-01-15', conditions: null };
  assert.equal(log.tagSettingsEntries([{ t: 1, action: 'item:update' }, entry], before, after, tag), 1);
  assert.equal(tagged[0][0], entry);
  assert.equal(tagged[0][1].date, 'set');
  assert.equal(log.tagSettingsEntries([entry, { ...entry, t: 2 }], before, after, tag), 0, 'iki kayit: hangisi bilinmez');
  assert.equal(log.tagSettingsEntries([entry], before, { ...after, id: 's2' }, tag), 0, 'baska oturum');
  assert.equal(log.tagSettingsEntries([entry], null, after, tag), 0, 'onceki durum yok (ilk yukleme)');
  assert.equal(log.tagSettingsEntries([entry], before, { ...before }, tag), 0, 'yalniz ad degisti');
  assert.equal(tagged.length, 1);
});

test('gecmis: isaretli kayit "oyun tarihini değiştirdi", isaretsiz kayit eski etiket', () => {
  store.raw.session = { id: 's1', settings: {} };
  const e = { t: 1700000000000, by: 'p_admin', action: 'session:update' };
  assert.equal(inLang('tr', () => log.actionLabel(e.action, e)), 'oyun tarihini değiştirdi');
  assert.equal(inLang('en', () => log.actionLabel(e.action, e)), 'changed the game date');
  assert.equal(inLang('tr', () => log.actionLabel(e.action, { ...e, t: 5 })), 'oturum ayarlarını değiştirdi');
  assert.equal(inLang('tr', () => log.actionLabel('item:repair', { t: 1, action: 'item:repair' })), 'araçları onardı');
  assert.equal(inLang('tr', () => log.actionLabel('bilinmeyen:op')), 'bilinmeyen:op');
  store.raw.session = { id: 's2', settings: {} };
  assert.equal(inLang('tr', () => log.actionLabel(e.action, e)), 'oturum ayarlarını değiştirdi', 'isaret oturuma bagli');
  store.raw.session = null;
});
