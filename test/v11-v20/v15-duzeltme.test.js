// SPEC-v15 inceleme duzeltmeleri (docs/denetim/paket2-2026-11-15/inceleme-r1..r4.md; rapor v15-duzeltme.md).
// Kurgusal Model BM kriz haritasi ve masa oyunu; zararsiz egitim ve oyun yazilimi. "Kayip", "esir" oyunun soyut
// puanlaridir. Bu dosyada sunucu ve ortak (DOM'suz) duzeltmeler: R1-1/R4-2 (Kriz Masasi profilinde acilis gorunumu),
// R1-2 (cok buyuk boylam), R1-3 (gorunum adinda yon ve sifir genislikli karakterler), R4-4 (bilanco bulteninde iki dil
// ayni sayida taraf), R4-3 M14 (killed'siz satirda olu negatif olmaz). Arayuz duzeltmelerinin testleri ilgili v15
// dosyalarinda (tur-sonu-akis, bilanco-arayuz, gorunum-istemci, bulten-konum-istemci, alt-sekme).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile, upgradeSession } from '../../server/ops.js';
import { publicProfile } from '../../shared/schema.js';
import { parseView, cleanViewName, normalizeViews, VIEW_LNG_RAW_MAX } from '../../shared/views.js';
import { tallyReports, tallyText } from '../../shared/casualty.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const HV = { lat: 33.8938, lng: 35.5018, zoom: 9 };
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function session() {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Duzeltme', admin });
  const del = makeProfile({ username: 'lubnan', role: 'delegate', passHash: FAKE_HASH });
  const obs = makeProfile({ username: 'basin', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(del, obs);
  return { s, admin, del, obs };
}
const prof = (s, id) => s.profiles.find((p) => p.id === id);

// ---------------------------------------------------------------- R1-1 / R4-2

test('R1-1/R4-2: rol Kriz Masasina gecince acilis gorunumu duser; rol geri donunce kendiliginden geri gelmez', () => {
  const { s, admin, obs } = session();
  applyOp(s, admin, { kind: 'profile:homeView', profileId: obs.id, view: HV });
  assert.deepEqual(prof(s, obs.id).homeView, HV);
  const r = applyOp(s, admin, { kind: 'profile:update', id: obs.id, patch: { role: 'admin' } });
  assert.equal(prof(s, obs.id).role, 'admin');
  assert.equal(has(prof(s, obs.id), 'homeView'), false, 'Kriz Masasi profilinde alan yok');
  assert.equal(has(r.data.profile, 'homeView'), false, 'yanit da tasimaz');
  assert.ok(r.changed.profiles.has(obs.id));
  applyOp(s, admin, { kind: 'profile:update', id: obs.id, patch: { role: 'observer' } });
  assert.equal(has(prof(s, obs.id), 'homeView'), false, 'eski acilis geri gelmez');
  assert.equal(has(publicProfile(prof(s, obs.id)), 'homeView'), false);
});

test('R1-1/R4-2: Kriz Masasi profilinde null ile kaldirma kabul edilir (kalmis alan silinir); atama yine reddedilir', () => {
  const { s, admin } = session();
  // elle bozulmus ya da eski surumden kalmis alan
  const i = s.profiles.findIndex((p) => p.id === admin.id);
  s.profiles[i] = { ...s.profiles[i], homeView: HV };
  const r = applyOp(s, admin, { kind: 'profile:homeView', profileId: admin.id, view: null });
  assert.notEqual(r.readOnly, true);
  assert.equal(has(prof(s, admin.id), 'homeView'), false);
  // alan yokken null: degisiklik yok
  assert.equal(applyOp(s, admin, { kind: 'profile:homeView', profileId: admin.id, view: null }).readOnly, true);
  // atama: iki dilli hata (SPEC-v15 5), oturum degismez
  const before = JSON.stringify(s);
  assert.throws(() => applyOp(s, admin, { kind: 'profile:homeView', profileId: admin.id, view: HV }),
    (e) => e.message === 'Kriz Masası hesabına açılış görünümü atanmaz' && e.messageEn === 'An opening view cannot be set for a Crisis Staff account');
  assert.equal(JSON.stringify(s), before);
});

test('R1-1/R4-2: yuklemede (upgradeSession) Kriz Masasi profilindeki acilis duser, delegeninki kalir (ice aktarimla ayni kural)', () => {
  const { s, admin, del } = session();
  const raw = JSON.parse(JSON.stringify(s));
  raw.profiles = raw.profiles.map((p) => (p.id === admin.id || p.id === del.id ? { ...p, homeView: HV } : p));
  const up = upgradeSession(raw);
  assert.equal(has(up.profiles.find((p) => p.id === admin.id), 'homeView'), false);
  assert.deepEqual(up.profiles.find((p) => p.id === del.id).homeView, HV);
  // alani olmayan oturum: degismez (geriye uyum)
  const plain = JSON.parse(JSON.stringify(s));
  assert.equal(JSON.stringify(upgradeSession(JSON.parse(JSON.stringify(plain))).profiles), JSON.stringify(plain.profiles));
});

// ---------------------------------------------------------------- R1-2

test('R1-2: cok buyuk boylam sarilmaz, reddedilir; dunya kopyalarinin makul degerleri sarilir', () => {
  assert.equal(VIEW_LNG_RAW_MAX, 3600);
  for (const lng of [1e308, -1e308, 1e300, 1e20, 3600.0001, -3601]) {
    assert.equal(parseView({ lat: 10, lng, zoom: 5 }), null, String(lng));
  }
  assert.equal(parseView({ lat: 10, lng: 3600, zoom: 5 }).lng, 0);
  assert.equal(parseView({ lat: 10, lng: -3590, zoom: 5 }).lng, 10);
  assert.equal(parseView({ lat: 0, lng: 190, zoom: 5 }).lng, -170);
  // sunucu islemleri ayni kurali kullanir: iki dilli "Geçersiz konum"
  const { s, admin, del } = session();
  for (const op of [
    { kind: 'view:save', name: 'x', view: { lat: 10, lng: 1e308, zoom: 5 } },
    { kind: 'profile:homeView', profileId: del.id, view: { lat: 10, lng: 1e20, zoom: 5 } },
    { kind: 'bulletin:add', text: 'Konumlu', visibility: { mode: 'admin' }, place: { lat: 10, lng: 1e300 } },
  ]) {
    const before = JSON.stringify(s);
    assert.throws(() => applyOp(s, admin, op), (e) => e.message === 'Geçersiz konum' && e.messageEn === 'Invalid location', op.kind);
    assert.equal(JSON.stringify(s), before, op.kind);
  }
});

// ---------------------------------------------------------------- R1-3

test('R1-3: gorunum adinda yon degistirme, sifir genislikli ve C1 denetim karakterleri silinir; NBSP kalir', () => {
  assert.equal(cleanViewName('ad\u202eters\u200b'), 'adters');
  assert.equal(cleanViewName('\u2066Beyrut\u2069 1\u200d'), 'Beyrut 1');
  // dogrulama Y-2: birlestirme denetimleri (U+200C, U+200D) sozcuk icinde kalir (Farsca yarim bosluk, emoji dizisi);
  // yalniz bas ve sondakiler kirpilir, yalniz onlardan olusan ad bostur
  assert.equal(cleanViewName('\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645'), '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645');
  assert.equal(Array.from(cleanViewName('\u{1F468}\u200d\u{1F469}\u200d\u{1F467} us')).length, 8);
  assert.equal(cleanViewName('\u200d\u200c \u200d'), '');
  assert.equal(cleanViewName('\u200cKuzey\u200d'), 'Kuzey');
  assert.equal(cleanViewName('A\u0085B\u009FC\u200e\u200f\ufeff\u2060'), 'ABC');
  assert.equal(cleanViewName('Güney\u00a0Lübnan'), 'Güney\u00a0Lübnan', 'NBSP korunur');
  assert.equal(cleanViewName('\u202e\u200b'), '', 'yalniz gorunmez karakter: bos');
  const { s, admin } = session();
  const r = applyOp(s, admin, { kind: 'view:save', name: 'ad\u202eters\u200b', view: HV });
  assert.equal(r.data.view.name, 'adters');
  assert.throws(() => applyOp(s, admin, { kind: 'view:save', name: '\u202e\u200b\u2066', view: HV }),
    (e) => e.message === 'Görünüm adı boş olamaz' && e.messageEn === 'The view name cannot be empty');
  // kayittan yuklenen liste de temizlenir
  assert.equal(normalizeViews([{ id: 'v_abcdefabcdef', name: 'X\u202ey', ...HV }])[0].name, 'Xy');
});

// ---------------------------------------------------------------- R4-4, M14

const inf = (lost, extra = {}) => ({ typeId: 't_inf001', name: 'Piyade', category: 'infantry', before: 100, after: 100 - lost, lost, ...extra });
function report(units, unitFactions, factions = []) {
  return {
    id: 'b_aaaaaa', createdAt: 500, applied: true, appliedAt: 1000, conditions: { time: 'day', weather: 'clear' },
    sides: [{ key: 'A', factions, units }, { key: 'B', factions: [], units: [] }],
    basis: units.map((u) => ({ itemId: u.itemId, lat: 0, lng: 0, lines: [] })),
    ...(unitFactions ? { unitFactions } : {}),
  };
}

test('R4-4: bilanco bulteninde Turkce ve Ingilizce paragraf ayni sayida taraf gosterir', () => {
  const counts = [];
  for (const n of [30, 45, 60]) {
    const factions = Array.from({ length: n }, (_, i) => ({ id: `f_${String(i).padStart(6, '0')}`, name: `Kurgusal uzun adli komutanlik birligi numarasi ${i}`, order: i }));
    const units = factions.map((f, i) => ({ itemId: `i_${String(i).padStart(6, '0')}`, lines: [inf(10 + i, { killed: 4, wounded: 3 + i, captured: 3 })] }));
    const tally = tallyReports([report(units, Object.fromEntries(units.map((u, i) => [u.itemId, factions[i].id])))], { factions });
    const [tr, en] = tallyText(tally).split('\n\n');
    const mTr = /ve (\d+) taraf daha$/.exec(tr);
    const mEn = /and (\d+) more parties$/.exec(en);
    assert.ok(mTr && mEn, `${n}: iki paragrafta da kirpma notu`);
    assert.equal(mTr[1], mEn[1], `${n} taraf: "ve N taraf daha" ile "and N more parties" ayni N`);
    assert.equal(tr.split('\n').length, en.split('\n').length, `${n} taraf: ayni satir sayisi`);
    counts.push(Number(mTr[1]));
  }
  assert.ok(counts.every((c) => c > 0));
});

test('R4-3 M14: killed alani olmayan satirda yarali + esir kayiptan fazlaysa olu 0 (negatif degil)', () => {
  const FA = { id: 'f_aaaaaa', name: 'A', order: 0 };
  const t = tallyReports([report([{ itemId: 'i_aaaaa1', lines: [inf(3, { wounded: 4, captured: 2 })] }], null, [FA])], { factions: [FA] });
  const row = t.rows.find((r) => r.factionId === FA.id);
  assert.equal(row.killed, 0);
  assert.equal(t.totals.killed, 0);
  assert.equal(row.personnel, 3);
});
