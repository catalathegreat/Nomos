// Nomos: kurgusal Model BM kriz haritasi (zararsiz masa oyunu). SPEC-v48 A2: uygulamanin verdigi ad iki dilde okunur, kullanicinin yazdigi
// ad hic cevrilmez, yeniden adlandirinca eski Ingilizce ad kalmaz. Eski kayda dokunulmaz, gorunuste tamamlanir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { store } from '../yardimcilar/v25-komutanlik-ortak.js'; // sahte DOM ve /shared/ yolu
import { applyOp, makeProfile, newSessionData } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { autoUnitName } from '../../shared/unit-names.js';
import { splitItem, unitStamp } from '../../shared/units-split.js';
import { mergePlan } from '../../shared/units-merge.js';
import { savePointNames, nextRoundNumber } from '../../public/js/rounds.js';
import { commandNamePair, nextCommandName } from '../../shared/command.js';
import { simulateBattle } from '../../shared/combat.js';
import { withPairedNames } from '../../shared/paired-names.js';
import { copyName, givenPair, rangeName, typedName, typedTypeName, withGivenName, withTypeName } from '../../shared/given-names.js';
const { fmtKm } = await import('../../public/js/render.js');
const { getIconDef } = await import('../../public/js/icons.js'); // ikon adlarini kaydeder
const { planSteps } = await import('../../public/js/roundend.js');
const { splitRequest } = await import('../../public/js/split-dialog.js');

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const point = { type: 'Point', coordinates: [35, 39] };
const marker = (title, key = 'zm:artillery', extra = {}) => ({ id: 'i1', type: 'marker', title, titleEn: '', icon: { key }, geometry: point, ...extra });
const names = (it) => [it.title, it.titleEn];
const CAT_GUN = JSON.parse(fs.readFileSync(new URL('../../public/data/katalog.json', import.meta.url), 'utf8')).records.find((r) => r.category === 'artillery' && r.name !== r.nameEn);
const TOP = ['Çekili Topçu', 'Towed artillery'];

test('eski kayit: ad ogenin kendi ikonunun, tesisin ya da cizim aracinin adiysa gorunuste iki dilli; baska hicbir ad cevrilmez', () => {
  assert.deepEqual([getIconDef('zm:artillery').label, getIconDef('zm:artillery').labelEn], TOP);
  for (const t of TOP) assert.deepEqual(names(withGivenName(marker(t))), TOP, 'hangi dilde yazildiysa');
  assert.deepEqual(names(withGivenName(marker('Çekili Topçu (kopya) (copy)'))), ['Çekili Topçu (kopya) (kopya)', 'Towed artillery (copy) (copy)']);
  assert.deepEqual(names(withGivenName(marker('Maden', 'zm:pin', { economy: { kind: 'mine' } }))), ['Maden', 'Mine']);
  assert.deepEqual(names(withGivenName({ type: 'polygon', title: 'New area', titleEn: '' })), ['Yeni alan', 'New area']);
  assert.deepEqual(names(withGivenName({ type: 'circle', radiusKm: 1250, title: 'Menzil 1.250 km', titleEn: '' })), ['Menzil 1.250 km', 'Range 1,250 km']);
  // ayni sozcuk baska ikonda, etikette ya da baska yaricapta kullanicinindir; numarali ve ozel adlar da
  for (const it of [marker('Çekili Topçu', 'zm:infantry'), { type: 'label', title: 'Yeni alan', titleEn: '' }, { type: 'circle', radiusKm: 100, title: 'Menzil 300 km', titleEn: '' },
    marker('Topçu 3'), marker('çekili topçu'), marker('3. Topçu Alayı (kopya)'), marker('Çekili Topçu', 'zm:artillery', { titleEn: 'Çekili Topçu' }), marker('')]) {
    assert.equal(withGivenName(it), it, it.title);
  }
});

test('kullanici uygulamanin adinin aynisini yazarsa ad onundur, cevrilmez', () => {
  const typed = typedName(marker('Eski'), 'Çekili Topçu');
  assert.deepEqual(names(typed), ['Çekili Topçu', 'Çekili Topçu']);
  assert.equal(givenPair(marker('x'), 'Doğu Bataryası'), null);
  assert.deepEqual(typedName(marker('Eski'), 'Doğu Bataryası'), { title: 'Doğu Bataryası', titleEn: '' });
  assert.deepEqual(typedTypeName({ category: 'infantry' }, 'Piyade'), { name: 'Piyade', nameEn: 'Piyade' });
  assert.deepEqual(typedTypeName({ category: 'infantry' }, 'Komando'), { name: 'Komando', nameEn: '' });
});

test('istemci durumu: ham kayit degismez, yama ve tam durum ayni kurali izler; birlik turunun kategori adi da', () => {
  const old = Object.freeze(marker('Çekili Topçu'));
  const type = Object.freeze({ id: 'u1', name: 'Infantry', category: 'infantry' });
  const me = { id: 'p', role: 'admin' };
  store.setState({ session: { id: 's', settings: {} }, me, profiles: [me], items: [old], unitTypes: [type] });
  assert.deepEqual(names(store.rawItem('i1')), TOP);
  assert.deepEqual([store.raw.unitTypes[0].name, store.raw.unitTypes[0].nameEn], ['Piyade', 'Infantry']);
  assert.equal(old.titleEn, '');
  store.applyPatch({ items: { upsert: [{ ...old, title: 'Towed artillery' }] } });
  assert.deepEqual(names(store.rawItem('i1')), TOP);
  store.applyPatch({ items: { upsert: [{ ...old, title: 'Doğu Bataryası' }] } });
  assert.deepEqual(names(store.rawItem('i1')), ['Doğu Bataryası', '']);
  const same = [marker('A')];
  store.setState({ session: { id: 's', settings: {} }, me, profiles: [me], items: same, unitTypes: [] });
  assert.equal(store.raw.items, same, 'cevrilecek ad yoksa durum oldugu gibi');
  assert.equal(withTypeName(type).nameEn, 'Infantry');
});

function scene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Masa', role: 'admin', passHash: HASH });
  const s = newSessionData({ name: 'K', admin });
  const act = (kind, p = {}) => applyOp(s, admin, { kind, ...p }, { passHash: HASH, simulate: simulateBattle }).data;
  const layerId = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).layer.id;
  for (const name of ['Türkiye', 'Suriye']) act('party:create', { name, color: '#2563eb', account: { username: name.toLowerCase().replace(/[^a-z]/g, 'x'), password: 'sifre-123456' }, faction: {} });
  const [tr, sy] = s.factions.map((f) => f.id);
  const who = (fid) => s.profiles.find((p) => s.factions.find((f) => f.id === fid).parties.profiles.includes(p.id));
  const put = (item) => act('item:create', { item: { type: 'marker', layerId, icon: { key: 'zm:artillery' }, geometry: point, ...item } }).item;
  const unit = () => put({ factionId: tr, ...autoUnitName(s, { factionId: tr, layerId, label: TOP[0], labelEn: TOP[1] }) });
  const seen = (p, id) => filterStateFor(buildFullState(s), p).items.find((i) => i.id === id);
  return { s, act, tr, sy, who, put, unit, seen, layerId };
}

test('kendiliginden birlik adi: masa, kendi tarafi ve oteki taraf iki dilde okur; taraf adi ve numara sizmaz', () => {
  const x = scene();
  x.unit();
  const it = x.unit();
  assert.deepEqual(names(it), ['Türkiye Çekili Topçu 2', 'Türkiye Towed artillery 2']);
  assert.deepEqual(names(x.seen(x.who(x.tr), it.id)), ['Çekili Topçu 2', 'Towed artillery 2']);
  const foe = x.seen(x.who(x.sy), it.id);
  assert.deepEqual(names(foe), TOP);
  assert.ok(!/Türkiye|cover|autoName| 2"/.test(JSON.stringify(foe)), JSON.stringify(foe));
});

test('eski kendiliginden ad: numara iki dilde surer; kendi tarafi isaretten cevirir, isaret oteki tarafa gitmez', () => {
  const x = scene();
  const old = x.put({ factionId: x.tr, title: 'Türkiye Towed artillery 1', cover: { name: TOP[1], party: 'Türkiye', f: x.tr } }); // masa o gun Ingilizceydi
  assert.equal(x.unit().title, 'Türkiye Çekili Topçu 2');
  assert.deepEqual(names(withGivenName(old)), ['Türkiye Çekili Topçu 1', 'Türkiye Towed artillery 1'], 'masada');
  const own = x.seen(x.who(x.tr), old.id);
  assert.deepEqual([names(own), own.autoName], [['Towed artillery 1', ''], true]);
  assert.deepEqual(names(withGivenName(own)), ['Çekili Topçu 1', 'Towed artillery 1']);
  const foe = x.seen(x.who(x.sy), old.id);
  assert.deepEqual([names(foe), 'autoName' in foe], [['Towed artillery', ''], false]);
});

test('yeniden adlandirma: eski Ingilizce ad kalmaz (ikon ve birlik turu), bos alan kayda yazilmaz', () => {
  const x = scene();
  const it = x.unit();
  const next = x.act('item:update', { id: it.id, patch: { title: 'Doğu Bataryası' } }).item;
  assert.deepEqual([names(next), next.cover], [['Doğu Bataryası', ''], undefined]);
  assert.deepEqual(names(x.act('item:update', { id: it.id, patch: { description: 'x' } }).item), ['Doğu Bataryası', '']);
  const u = x.act('unitType:create', { unitType: { name: 'Çekili top', nameEn: 'Towed gun', category: 'artillery' } }).unitType;
  x.act('item:update', { id: it.id, patch: { forces: [{ typeId: u.id, count: 10 }] } });
  assert.deepEqual(x.seen(x.who(x.sy), it.id).forcesView.map((r) => [r.name, r.nameEn]), [['Çekili top', 'Towed gun']]);
  x.act('unitType:update', { id: u.id, patch: { name: 'Benim topum' } });
  assert.equal('nameEn' in x.s.unitTypes.find((y) => y.id === u.id), false);
});

test('kopya ve bolme eki iki dilde; elle yazilan kalip tek dildir', () => {
  assert.deepEqual(copyName({ title: 'Çekili Topçu', titleEn: 'Towed artillery' }), { title: 'Çekili Topçu (kopya)', titleEn: 'Towed artillery (copy)' });
  assert.deepEqual(copyName({ title: '3. Tugay', titleEn: '' }), { title: '3. Tugay (kopya)', titleEn: '3. Tugay (copy)' });
  const x = scene();
  const type = x.act('unitType:create', { unitType: { name: 'T', category: 'tank' } }).unitType.id;
  const cut = (title, titleEn, row) => {
    const it = x.put({ factionId: x.tr, title, titleEn, forces: [{ typeId: type, count: 30 }] });
    return splitItem(x.s.items.find((y) => y.id === it.id), { rows: [{ mode: 'equal', value: 0, count: 2, ...row }], keep: 'first', spreadKm: 5 }, x.s.unitTypes).parts.map(names);
  };
  assert.deepEqual(cut(...TOP, {})[1], ['Çekili Topçu 2', 'Towed artillery 2']);
  assert.deepEqual(cut('3. Kolordu', '', {})[1], ['3. Kolordu 2', '']);
  for (const pattern of ['{n}. Tabur ({ad})', '{n}. Battalion ({name})']) assert.deepEqual(cut('3. Kolordu', '', { echelon: 'battalion', pattern })[0], ['1. Tabur (3. Kolordu)', '1. Battalion (3. Kolordu)']);
  assert.deepEqual(cut('3. Kolordu', '', { echelon: 'battalion', pattern: 'Demir {n}' })[0], ['Demir 1', '']);
});

test('eski tek dilli ikon bolununce parcalar onizlemedeki iki adla dogar; kullanicinin adi tek kalir', () => {
  const x = scene();
  const type = x.act('unitType:create', { unitType: { name: 'T', category: 'tank' } }).unitType.id;
  const cut = (title) => {
    const { id } = x.put({ factionId: x.tr, title, titleEn: '', forces: [{ typeId: type, count: 30 }] });
    const raw = x.s.items.find((y) => y.id === id);
    const item = withGivenName(raw); // masanin gordugu
    const st = { item, rest: 'main', keep: 'first', spreadKm: 5, rows: [{ mode: 'equal', count: 2, pattern: '{name} {n}' }] };
    const res = x.act('unit:split', { ...splitRequest(st), expect: unitStamp(raw, x.s.layers.find((l) => l.id === x.layerId)) });
    return res.ids.map((i) => names(x.s.items.find((y) => y.id === i)));
  };
  assert.deepEqual(cut('Çekili Topçu'), [['Çekili Topçu 1', 'Towed artillery 1'], ['Çekili Topçu 2', 'Towed artillery 2']]);
  assert.deepEqual(cut('3. Kolordu')[1], ['3. Kolordu 2', '']);
  // tur adli parcalar ve rapor: eski kayitta tek dilde duran kategori adi da cift
  x.s.unitTypes.push({ id: 'u_old00001', name: 'Infantry', category: 'infantry', scores: {}, multiplier: 1, rangeKm: 1, targets: null, notes: '' });
  const it = x.put({ factionId: x.tr, title: 'Kale', forces: [{ typeId: type, count: 3 }, { typeId: 'u_old00001', count: 9 }] });
  const { ids } = x.act('unit:split', { id: it.id, byType: true, pattern: '{type}', rest: 'main', keep: 'first', spreadKm: 5, expect: unitStamp(x.s.items.find((y) => y.id === it.id), x.s.layers.find((l) => l.id === x.layerId)) });
  assert.deepEqual(ids.map((i) => names(x.s.items.find((y) => y.id === i))), [['T', ''], ['Piyade', 'Infantry']]);
  const foe = x.put({ factionId: x.sy, title: 'B', forces: [{ typeId: type, count: 5 }] });
  const rep = x.act('battle:simulate', { sideA: [ids[1]], sideB: [foe.id], force: true }).battle;
  assert.deepEqual([rep.sides[0].units[0].titleEn, rep.sides[0].units[0].lines[0].name, rep.sides[0].units[0].lines[0].nameEn], ['Infantry', 'Piyade', 'Infantry']);
});

test('eski kayitta hazir katalogdan gelen tur: masa, delege ve rapor iki dilde okur, kayit degismez; elle yazilan ad cevrilmez', () => {
  const x = scene();
  const REC = ["ABD 75. Ranger Alayı (2000'ler)", 'US 75th Ranger Regiment (2000s)'];
  const type = x.act('unitType:create', { unitType: { name: REC[0], category: 'infantry', catalogId: 'infantry-abd-75-ranger-2001' } }).unitType; // eski surum: nameEn yok
  const own = x.act('unitType:create', { unitType: { name: '7. Alay', category: 'infantry', catalogId: 'infantry-abd-75-ranger-2001' } }).unitType;
  const put = (factionId, typeId) => x.put({ title: 'A', factionId, forces: [{ typeId, count: 20 }] });
  const [a, b] = [put(x.tr, type.id), put(x.sy, own.id)];
  const desk = buildFullState(x.s).unitTypes;
  assert.deepEqual(desk.map((u) => [u.name, u.nameEn]), [REC, ['7. Alay', undefined]]);
  assert.deepEqual(x.seen(x.who(x.sy), a.id).forcesView.map((r) => [r.name, r.nameEn]), [REC]);
  const rep = x.act('battle:simulate', { sideA: [a.id], sideB: [b.id], force: true }).battle;
  assert.deepEqual(rep.sides.map((z) => [z.units[0].lines[0].name, z.units[0].lines[0].nameEn]), [REC, ['7. Alay', undefined]]);
  assert.equal('nameEn' in x.s.unitTypes[0], false, 'kayit aynen');
  const port = x.put({ title: 'Liman', icon: { key: 'zm:factory' }, economy: { kind: 'port' } });
  const gun = x.act('unitType:create', { unitType: { name: CAT_GUN.name, category: 'artillery', catalogId: CAT_GUN.id } }).unitType;
  const shot = x.act('battle:strike', { shooters: [put(x.tr, gun.id).id], target: port.id, force: true }).battle;
  assert.deepEqual([shot.sides[0].units[0].lines[0].name, shot.sides[0].units[0].lines[0].nameEn], [CAT_GUN.name, CAT_GUN.nameEn], 'uzaktan vurusta da');
  x.act('unitType:update', { id: own.id, patch: { name: REC[1] } });
  assert.deepEqual([x.s.unitTypes[1].name, x.s.unitTypes[1].nameEn], [REC[1], REC[1]]);
});

test('kayit noktasinin onerilen adi iki dilde, yazilan ad tek; birlestirme siniri tur adini dile gore soyler', () => {
  for (const n of ['Kayıt 3', 'Save point 3']) assert.deepEqual(savePointNames(n), { name: 'Kayıt 3', nameEn: 'Save point 3' });
  assert.deepEqual(savePointNames('Kayıt 3 ateşkes'), { name: 'Kayıt 3 ateşkes', nameEn: '' });
  assert.equal(nextRoundNumber([{ id: 'a', ...savePointNames('Kayıt 3') }]), 4);
  assert.deepEqual(planSteps({ save: { on: true, name: '' } }, { suggestedName: 'Save point 3' }).tasks[0].payload, { name: 'Kayıt 3', nameEn: 'Save point 3' });
  assert.equal(fs.readFileSync(new URL('../../public/js/panels/log.js', import.meta.url), 'utf8').match(/op\('snapshot:(?:create|update)', .*savePointNames\(/g).length, 2, 'Geçmiş sekmesi de');
  const unit = (id) => ({ id, type: 'marker', layerId: 'l', factionId: 'f', title: id, icon: {}, geometry: point, visibility: { mode: 'admin' }, forces: [{ typeId: 'u', count: 6000000 }] });
  const items = [unit('a'), unit('b')];
  const { error } = mergePlan({ items, layers: [{ id: 'l', visibility: { mode: 'admin' } }], profiles: [], factions: [{ id: 'f' }], unitTypes: [{ id: 'u', name: 'Çekili top', nameEn: 'Towed gun', category: 'artillery' }] }, ['a', 'b'], 'a');
  assert.match(error.tr, /^Çekili top: /);
  assert.match(error.en, /^Towed gun: /);
});

test('komutanlik onerisi ayni numarayla iki dilde; bir dilde kullanilan numara atlanir', () => {
  const cmd = (title, titleEn = '') => ({ id: title, type: 'marker', title, titleEn, factionId: 'f', command: { level: 'corps' } });
  assert.deepEqual(commandNamePair([], 'f', 'corps'), { title: '1. Kolordu Komutanlığı', titleEn: 'Corps Command 1' });
  assert.deepEqual(commandNamePair([cmd('Corps Command 2')], 'f', 'corps'), { title: '3. Kolordu Komutanlığı', titleEn: 'Corps Command 3' });
  assert.equal(nextCommandName([cmd('Corps Command 2')], 'f', 'corps', 'tr'), '3. Kolordu Komutanlığı');
});

const strike = (pair) => ({
  mode: 'strike', approach: 'standoff', seed: 7, rounds: 2,
  sides: [{ key: 'A', posture: 'attack', units: [{ itemId: 'a', title: 'Üs', factionId: 'fa', lat: 0, lng: 0, lines: [{ typeId: 'how', count: 200 }] }] },
    { key: 'B', posture: 'defend', units: [{ itemId: 't', title: 'Rafineri', ...(pair ? { titleEn: 'Refinery' } : {}), lat: 0, lng: 0.18, lines: [{ typeId: 'inf', count: 300 }] }] }],
  unitTypes: [{ id: 'how', name: 'Çekili top', ...(pair ? { nameEn: 'Towed gun' } : {}), category: 'artillery', multiplier: 1, rangeKm: 30, scores: { damage: 70, accuracy: 70, health: 40, defense: 20, concealment: 30 } },
    { id: 'inf', name: 'Piyade', category: 'infantry', multiplier: 1, rangeKm: 1, scores: { health: 40, damage: 40, speed: 40, defense: 30, morale: 60, concealment: 50 } }],
  factions: [{ id: 'fa', name: 'Kuzey' }],
});

test('rapor: Turkce metinde Turkce, Ingilizce metinde Ingilizce ad; cift yoksa rapor bayt bayt ayni', () => {
  const r = simulateBattle(strike(true));
  const [text, en] = [[], []];
  const walk = (v, isEn) => {
    if (typeof v === 'string') (isEn ? en : text).push(v);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, isEn || k === 'en' || k.endsWith('En'));
  };
  walk(r, false);
  assert.ok(text.some((s) => s.includes('Rafineri')) && en.some((s) => s.includes('Refinery')));
  assert.ok(!text.some((s) => /Refinery|Towed gun/.test(s)), 'Turkce metinde Ingilizce ad yok');
  assert.ok(!en.some((s) => /Rafineri|Çekili top/.test(s)), en.filter((s) => /Rafineri|Çekili/.test(s)).join(' | '));
  // eslint-disable-next-line no-control-regex
  assert.doesNotMatch(JSON.stringify(r), /\\u000[12]/, 'ic isaret raporda kalmaz');
  const t = r.sides[1].units[0];
  assert.deepEqual([t.title, t.titleEn, r.sides[0].units[0].lines[0].nameEn, r.sides[1].label, r.sides[1].labelEn], ['Rafineri', 'Refinery', 'Towed gun', 'Rafineri', 'Refinery']);
  // sayilar ayni; cift olmayan girdi motora aynen gider
  const plain = simulateBattle(strike(false));
  assert.deepEqual(plain.replay, r.replay);
  assert.deepEqual(plain.sides.map((x) => x.lossPct), r.sides.map((x) => x.lossPct));
  assert.ok(!/(title|name|label)En"/.test(JSON.stringify(plain)));
  const input = strike(false);
  withPairedNames(input, (got) => assert.equal(got, input));
});

test('menzil adi iki yerel bicimde, haritadaki km yazimiyla ayni', () => {
  assert.deepEqual(rangeName(1250), { title: 'Menzil 1.250 km', titleEn: 'Range 1,250 km' });
  assert.equal(rangeName(7.5).title, `Menzil ${fmtKm(7.5)}`);
});
