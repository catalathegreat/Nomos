// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v28 3: sag tik menusunun gruplanmasi.
// Birlik ikonunda grup sirasi (birlik eylemleri, duzen, ayarlar, Diger ›, Sil), en cok 15 gorunen satir, eski her satirin
// (alt menu dahil) erisilebilir kalmasi, tek "Secili {n} birlik" basligi, simgelerin tek anlami, sonuk satirin nedeni,
// rol farklari (delege, gozlemci, gozuyle bakma) ve bos haritanin gruplari. Sahne: v25-komutanlik-ortak.js.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BLUE, ctx, delegateWorld, map, mk, setWorld, store } from '../yardimcilar/v25-komutanlik-ortak.js';

const CA = await import('../../public/js/command-actions.js');
const UA = await import('../../public/js/unit-actions.js');
const AT = await import('../../public/js/attack.js');
const MS = await import('../../public/js/multisel.js');
const CM = await import('../../public/js/contextmenu.js');
const R = await import('../../public/js/render.js');
const P = await import('../../public/js/pick.js');
const DR = await import('../../public/js/draw.js');

const at = { lat: 1, lng: 1 };
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

// En kalabalik durum icin ek savas satirlari: kayit kalici oldugu icin bayrakla acilir. "Ikiye bol" artik Kol A'nin gercek
// satiri (unit-actions.js unitRows, units yuvasinda "Birligi bol…"un hemen altinda; birlesimde sahte kayit kalkti).
const extra = { battle: 0 };

before(() => {
  setWorld();
  const c = ctx();
  R.initRender(c);
  P.initPick(c);
  DR.initDraw(c);
  MS.initMultiSel(c);
  CM.initContextMenu({ ...c, map: { ...map, getContainer: () => ({ addEventListener() {}, parentElement: null }) } });
  UA.initUnitActions(c);
  CA.initCommandActions(c);
  AT.initAttack(c);
  CM.registerItemRows('battle', () => [...Array(extra.battle)].map((_, i) => ({ label: `Ek savaş ${i + 1}…`, icon: 'battle' })));
});

const live = (rows) => rows.filter((r) => r && !r.sep);
// ust duzeyde gorunen satirlar (baslik ve ayrac sayilmaz)
const shown = (rows) => live(rows).filter((r) => !r.head);
const names = (rows) => shown(rows).map((r) => r.label);
// alt menuler dahil butun satir adlari
const flat = (rows) => shown(rows).flatMap((r) => [r.label, ...(r.sub ? flat(r.sub) : [])]);
const row = (rows, label) => shown(rows).find((r) => r.label === label);
const more = (rows) => row(rows, 'Diğer');
const sequence = (rows) => rows.filter(Boolean).map((r) => (r.sep ? '-' : r.head ? `#${r.head}` : r.label));

// Bugunku (v27) menulerin butun satirlari; ad birligi (SPEC-v28 6) ve sonuk satir nedeni (3.2) disinda ayni
const V27 = {
  unit: ['Düzenle', 'Kopyala', 'Kes', 'Çoğalt', 'Katmana taşı', 'Kimler görebilir?', 'Durum', 'Çatışma başlat…', 'Birliği böl…',
    'Bu tarafın bütün birliklerini seç', 'Komutanlığa bağla…', 'Bu ikonu komutanlık yap…', 'Bültene iliştir', 'Koordinatları kopyala',
    'Buraya yakınlaş', 'Sil', 'Seçime ekle'],
  command: ['Düzenle', 'Kopyala', 'Kes', 'Çoğalt', 'Katmana taşı', 'Kimler görebilir?', 'Durum', 'Çatışma başlat… (Bu ikonda savaşacak birlik yok)',
    'Bu tarafın bütün birliklerini seç', 'Seçili 2 birliği buna bağla', 'Komutanlığın bütün birliklerini seç', 'Birlik bağla…', 'Komutanlığa bağla…',
    'Komutanlığı kaldır…', 'Bültene iliştir', 'Koordinatları kopyala', 'Buraya yakınlaş', 'Sil', 'Seçime ekle'],
  inSelection: ['Düzenle', 'Kopyala', 'Kes', 'Çoğalt', 'Katmana taşı', 'Kimler görebilir?', 'Durum', 'Saldır…', 'Öteki saldırı seçenekleri',
    'Çatışma başlat…', 'Birlikleri birleştir…', 'Bu tarafın bütün birliklerini seç', 'Komutanlığa bağla…', 'Bu birliklerden komutanlık kur…',
    'Bültene iliştir', 'Koordinatları kopyala', 'Buraya yakınlaş', 'Sil', 'Seçimden çıkar'],
};
const missing = (rows, want) => want.filter((x) => !flat(rows).includes(x));

test('3.1: birlik ikonunda grup sirasi: birlik eylemleri, duzen, ayarlar, Diger ›, en altta Sil', () => {
  setWorld();
  const rows = CM.itemRows('a1', at);
  const seq = sequence(rows);
  assert.deepEqual(seq.filter((x) => x !== '-').slice(0, 1), ['#Alfa 10'], 'baslik basta');
  const pos = (x) => names(rows).indexOf(x);
  assert.ok(pos('Çatışma başlat…') < pos('Birliği böl…'), 'battle yuvasi units yuvasindan once');
  assert.ok(pos('Bu ikonu komutanlık yap…') < pos('Düzenle'), 'yuvalar duzen grubunun onunde');
  assert.deepEqual(names(rows).slice(pos('Düzenle'), pos('Düzenle') + 4), ['Düzenle', 'Kopyala', 'Kes', 'Çoğalt']);
  assert.deepEqual(names(rows).slice(pos('Katmana taşı'), pos('Katmana taşı') + 3), ['Katmana taşı', 'Kimler görebilir?', 'Durum']);
  assert.ok(pos('Çoğalt') < pos('Katmana taşı') && pos('Durum') < pos('Diğer') && pos('Diğer') < pos('Sil'));
  assert.equal(names(rows).at(-1), 'Sil', 'Sil en altta');
  assert.equal(seq[seq.lastIndexOf('Sil') - 1], '-', 'Sil ayri grupta');
  assert.deepEqual(flat(more(rows).sub), ['Bültene iliştir', 'Koordinatları kopyala', 'Buraya yakınlaş', 'Seçime ekle']);
  assert.ok(more(rows).sub.every((r) => !r || !r.sub), 'tek duzey alt menu');
  for (const x of ['Katmana taşı', 'Kimler görebilir?', 'Durum', 'Diğer']) assert.ok(row(rows, x).sub, `${x} ›`);
  assert.deepEqual(missing(rows, V27.unit), [], 'eski her satir erisilebilir');
});

test('3.1: komutanlikta ve secimin icinde ayni sira; eski satirlar erisilebilir; tek "Secili {n} birlik" basligi (6)', () => {
  setWorld();
  store.selectMany(['a1', 'a2']);
  const cmd = CM.itemRows('kol', at);
  assert.deepEqual(missing(cmd, V27.command), []);
  assert.ok(names(cmd).indexOf('Komutanlığı kaldır…') < names(cmd).indexOf('Düzenle'));
  const inSel = CM.itemRows('a1', at);
  assert.deepEqual(missing(inSel, V27.inSelection), []);
  const heads = live(inSel).filter((r) => r.head).map((r) => r.head);
  assert.deepEqual(heads, ['Alfa 10', 'Seçili 2 birlik'], 'ikinci "Secili {n} birlik" basligi yok');
  assert.ok(names(inSel).indexOf('Birlikleri birleştir…') < names(inSel).indexOf('Düzenle'));
  store.select(null);
});

test('3.1, 8.10: en cok 15 gorunen satir; tasan satir Diger ›e gider, hicbiri kaybolmaz; alt menuyu tasiyan satir tasinmaz', () => {
  setWorld();
  extra.battle = 2;
  try {
    for (const [id, sel] of [['a1', []], ['kol', ['a1', 'a2']], ['a1', ['a1', 'a2']], ['r1', ['a1', 'a2']], ['b1', []]]) {
      if (sel.length) store.selectMany(sel); else store.select(null);
      const rows = CM.itemRows(id, at);
      assert.ok(shown(rows).length <= 15, `${id}: ${shown(rows).length} satir: ${names(rows).join(' | ')}`);
      assert.ok(flat(rows).includes('Ek savaş 2…'), `${id}: tasan satir Diger altinda`);
      assert.ok(!more(rows).sub.some((r) => r && r.sub), `${id}: ic ice alt menu yok`);
      // SPEC-v28 1.1: "Ikiye bol" her durumda "Birligi bol…"un hemen altinda (tasma ikisini ayirmaz)
      const n = names(rows);
      if (n.includes('Birliği böl…')) assert.equal(n[n.indexOf('Birliği böl…') + 1], 'İkiye böl', `${id}: ${n.join(' | ')}`);
    }
    store.select(null);
    const rows = CM.itemRows('a1', at);
    assert.deepEqual(missing(rows, [...V27.unit, 'İkiye böl']), []);
    // units yuvasinin icerigi oldugu gibi tasinir: Kol A'nin gercek satiri "Birligi bol…"un hemen altinda, duzen grubundan once
    const n = names(rows);
    assert.equal(n[n.indexOf('Birliği böl…') + 1], 'İkiye böl', n.join(' | '));
    assert.ok(n.indexOf('İkiye böl') < n.indexOf('Düzenle'), n.join(' | '));
    const half = row(rows, 'İkiye böl');
    assert.equal(half.icon, 'split');
    assert.equal(half.hint, 'Shift+D');
    assert.equal(typeof half.onClick, 'function');
    assert.ok(names(rows).includes('Düzenle') && names(rows).includes('Sil') && names(rows).includes('Diğer'));
  } finally {
    extra.battle = 0;
    store.select(null);
  }
  setWorld();
  assert.ok(shown(CM.itemRows('a1', at)).length <= 15);
});

test('3.1: birlik olmayan ikonda (alan, tarafsiz isaret) duzen grubu basta kalir', () => {
  setWorld({ items: [mk('n1', 1, { factionId: '' }), { id: 'p1', layerId: 'l1', type: 'polygon', title: 'Alan', geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } }] });
  for (const id of ['n1', 'p1']) {
    const rows = CM.itemRows(id, at);
    assert.equal(names(rows)[0], 'Düzenle', id);
    assert.equal(names(rows).at(-1), 'Sil', id);
    assert.ok(more(rows), `${id}: Diger ›`);
  }
  const n1 = CM.itemRows('n1', at);
  assert.ok(names(n1).indexOf('Durum') < names(n1).indexOf('Bu ikonu komutanlık yap (önce taraf seçin)'));
});

test('3.2: sonuk satir nedenini parantezde soyler', () => {
  setWorld({ items: [mk('n1', 1, { factionId: '' }), mk('hq', 2, { factionId: '', command: { level: 'army' } })] });
  const dim = (id) => shown(CM.itemRows(id, at)).flatMap((r) => [r, ...(r.sub || [])]).filter((r) => r && r.disabled && r.icon);
  for (const id of ['n1', 'hq']) {
    const list = dim(id);
    assert.ok(list.length, id);
    for (const r of list) assert.match(r.label, /\(.+\)$/, `${id}: ${r.label}`);
  }
});

test('3.3: simgeler tek anlam: baglama link, komutanlik satirlari tek simge, select yalniz secme satirlarinda', () => {
  setWorld();
  store.selectMany(['a1', 'a2']);
  const all = [...shown(CM.itemRows('kol', at)), ...shown(CM.itemRows('a1', at))].flatMap((r) => [r, ...(r.sub || [])]).filter(Boolean);
  store.select(null);
  all.push(...shown(CM.itemRows('a1', at)));
  const iconOf = (label) => (all.find((r) => r.label === label) || {}).icon;
  for (const x of ['Komutanlığa bağla…', 'Birlik bağla…', 'Seçili 2 birliği buna bağla']) assert.equal(iconOf(x), 'link', x);
  for (const x of ['Bu ikonu komutanlık yap…', 'Bu birliklerden komutanlık kur…', 'Komutanlığı kaldır…']) assert.equal(iconOf(x), 'command', x);
  assert.equal(iconOf('Katmana taşı'), 'layers');
  for (const r of all) if (r.icon === 'select') assert.match(r.label, /seç|Seçim/, r.label);
  assert.deepEqual(shown(CM.mapRows(at)).filter((r) => /komutanlık koy/.test(r.label || '')).map((r) => r.icon), ['command']);
  // simgenin cizimi var
  const src = read('public/js/contextmenu.js');
  for (const k of ['link', 'command', 'strike']) assert.match(src, new RegExp(`\\n  ${k}: '<`), `${k} simgesi`);
});

test('8.14: delege, gozlemci ve gozuyle bakma menusu degismez; yuvalar ve Diger yalniz masada', () => {
  delegateWorld();
  assert.deepEqual(sequence(CM.itemRows('a1', at)), ['#Alfa 10', 'Ayrıntıları göster', '-', 'Koordinatları kopyala', 'Buradan ölç', 'Buraya yakınlaş']);
  assert.deepEqual(sequence(CM.mapRows(at)).filter((x) => x !== '-'), ['Koordinatları kopyala', 'Buradan ölç', 'Buraya yakınlaş']);
  const own = { id: 'd1', layerId: 'l1', type: 'marker', title: 'Benim', icon: { key: 'zm:infantry' }, geometry: { type: 'Point', coordinates: [1, 1] }, canEdit: true };
  setWorld({ me: { ...BLUE, canEdit: true }, items: [own] });
  assert.deepEqual(sequence(CM.itemRows('d1', at)).filter((x) => x !== '-'), ['#Benim', 'Düzenle', 'Kopyala', 'Durum', 'Koordinatları kopyala', 'Buraya yakınlaş']);
  assert.deepEqual(sequence(CM.mapRows(at)).filter((x) => x !== '-'),
    ['Buraya işaret ekle', 'Buraya metin ekle', 'Buradan menzil çemberi', 'Alan çiz', 'Çizgi çiz', 'Cephe oku çiz', 'Koordinatları kopyala', 'Buradan ölç', 'Buraya yakınlaş']);
  setWorld();
  store.setViewAs('p_blue');
  assert.deepEqual(sequence(CM.itemRows('a1', at)), ['#Alfa 10', 'Ayrıntıları göster', '-', 'Koordinatları kopyala', 'Buradan ölç', 'Buraya yakınlaş']);
  store.setViewAs(null);
});

test('3.5: bos haritada masada gruplar: ekle, ulke, gorunum, Diger ›; eski satirlar erisilebilir', () => {
  setWorld();
  const rows = CM.mapRows(at);
  const n = names(rows);
  assert.ok(n.indexOf('Buraya işaret ekle') < n.indexOf('Buraya komutanlık koy…'));
  assert.ok(n.indexOf('Buraya komutanlık koy…') < n.indexOf('Buraya yakınlaş'));
  assert.ok(n.indexOf('Buraya yakınlaş') < n.indexOf('Diğer'));
  assert.equal(n.at(-1), 'Diğer');
  assert.deepEqual(flat(more(rows).sub), ['Bültene iliştir', 'Koordinatları kopyala']);
  for (const x of ['Buraya işaret ekle', 'Buraya metin ekle', 'Buradan menzil çemberi', 'Alan çiz', 'Çizgi çiz', 'Cephe oku çiz', 'Buraya komutanlık koy…',
    'Bültene iliştir', 'Koordinatları kopyala', 'Buradan ölç', 'Buraya yakınlaş']) assert.ok(flat(rows).includes(x), x);
  assert.ok(shown(rows).length <= 15);
});

test('SPEC-v28 3.4: sag tik kisayol rozetleri kisayol tablosundan (shortcuts.js tek kaynak); elle yazilmis harf ya da Ctrl kalmadi', async () => {
  const src = read('public/js/contextmenu.js');
  assert.match(src, /import \{ hintOf \} from '\.\/shortcuts\.js';/);
  assert.doesNotMatch(src, /modLabel\(\)/, 'Ctrl/Cmd rozeti elle kurulmuyor');
  // tek elle kalan: Sil satirinin kisa gosterimi (Del / ⌫), tabloda 'Delete'
  const literal = [...src.matchAll(/hint: '([^']*)'/g)].map((m) => m[1]);
  assert.deepEqual(literal, [], 'duz harfli rozet yok');
  // tablodaki tus eski harfle ayni (rozet gorunumu degismedi)
  const { hintOf } = await import('../../public/js/shortcuts.js');
  for (const [id, want] of [['tool.ruler', 'R'], ['tool.marker', 'M'], ['tool.label', 'T'], ['tool.circle', 'C'], ['tool.polygon', 'P'], ['tool.line', 'L'],
    ['tool.arrow', 'A'], ['tool.transfer', 'X'], ['tool.editBorders', 'B'], ['tool.split', 'S'], ['tool.merge', 'G']]) assert.equal(hintOf(id), want, id);
  for (const id of ['copy', 'cut', 'paste', 'duplicate']) assert.match(hintOf(id), /^(Ctrl\+|⌘)[CXVD]$/, id);
});
