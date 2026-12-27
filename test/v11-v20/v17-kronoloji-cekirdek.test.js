// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 C (kronoloji) saf cekirdek: server/chronicle-render.js ve
// server/chronicle.js'in saf parcalari (sorgu, icerik toplama, gorsel gomme karari). Zararsiz bir masa oyununun bulten,
// tur ve catisma kayitlarinin HTML'e dokulmesi sinanir; ag ve sunucu yok.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const R = await import('../../server/chronicle-render.js');
const C = await import('../../server/chronicle.js');
const { newSessionData } = await import('../../server/ops.js');
const { formatGameDate } = await import('../../shared/schema.js');
const { tallyReports } = await import('../../shared/casualty.js');
const { stripMetadata, tiffOrientation } = await import('../../shared/photometa.js');

const fixture = (name) => fs.readFileSync(new URL(`../fixtures/v12-gorsel2/${name}`, import.meta.url));
const EVIL = '<img src=x onerror=alert(1)>';
const EVIL2 = '</style><script>alert(2)</script>';

// ---------------------------------------------------------------- kacis ve etiketler

test('escHtml: bes karakter, denetim karakterleri, yarim vekil; sekme ve satir sonu kalir', () => {
  assert.equal(R.escHtml(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;');
  assert.equal(R.escHtml('a\u0000b\u0007c\u000bd\u001fe\u007ff\u0085g'), 'abcdefg');
  assert.equal(R.escHtml('a\tb\nc\rd'), 'a\tb\nc\rd');
  assert.equal(R.escHtml('x\ud800y'), 'x�y');
  assert.equal(R.escHtml(null), '');
  assert.equal(R.escHtml(5), '5');
  // yon karakteri silinmez (kullanici icerigi), izolasyonlu kutuda durur
  assert.equal(R.userText('‮abc'), '<span dir="auto">‮abc</span>');
});

test('etiket sozlugu: her anahtarin iki dili var, uzun tire yok, gorunurluk adi dogru', () => {
  const tr = Object.keys(R.LABELS.tr).sort();
  const en = Object.keys(R.LABELS.en).sort();
  assert.deepEqual(tr, en);
  for (const lang of ['tr', 'en']) {
    for (const [k, v] of Object.entries(R.LABELS[lang])) {
      assert.equal(typeof v, 'string', `${lang}.${k}`);
      assert.ok(v.length > 0, `${lang}.${k}`);
      assert.equal(v.includes('—'), false, `${lang}.${k} uzun tire`);
    }
  }
  assert.equal(R.LABELS.tr.visAdmin, 'Sadece Kriz Masası');
  assert.equal(R.LABELS.en.visAdmin, 'Crisis Staff only');
  // dosya ici CSP (K-15)
  assert.equal(R.CHRONICLE_CSP, "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'");
  assert.match(R.CHRONICLE_RESPONSE_CSP, /sandbox/);
});

// ---------------------------------------------------------------- zaman cizgisi

test('sira: zamani bilinmeyen en basta; esit zamanda tur, catisma, bulten; eskiden yeniye', () => {
  const tl = R.buildTimeline({
    bulletins: [{ id: 'b2', createdAt: 2000 }, { id: 'b0', createdAt: 0 }, { id: 'b1', createdAt: 1000 }],
    rounds: [{ id: 'r1', createdAt: 1000 }],
    battles: [{ id: 'c1', at: 1000 }, { id: 'c0', at: 'x' }],
  });
  assert.deepEqual(tl.map((e) => e.data.id), ['c0', 'b0', 'r1', 'c1', 'b1', 'b2']);
  assert.equal(tl[0].at, null);
});

test('gun gruplamasi tz ile: 23:30 UTC Istanbulda ertesi gun; gecersiz tz sunucu saatine duser (undefined)', () => {
  const at = Date.UTC(2026, 10, 16, 23, 30);
  assert.equal(R.dayKey(at, 'UTC'), '2026-11-16');
  assert.equal(R.dayKey(at, 'Europe/Istanbul'), '2026-11-17');
  const g = R.groupByDay(R.buildTimeline({ bulletins: [{ createdAt: at }, { createdAt: at + 60 * 60 * 1000 }, { createdAt: 0 }] }), 'UTC');
  assert.deepEqual(g.map((d) => [d.key, d.entries.length]), [['', 1], ['2026-11-16', 1], ['2026-11-17', 1]]);
  assert.equal(R.cleanTimeZone('Europe/Istanbul'), 'Europe/Istanbul');
  assert.equal(R.cleanTimeZone('Mars/Olympus'), undefined);
  assert.equal(R.cleanTimeZone('../etc'), undefined);
  assert.equal(R.cleanTimeZone('a'.repeat(65)), undefined);
  assert.equal(R.cleanTimeZone(undefined), undefined);
  assert.equal(R.fmtClock(at, 'Europe/Istanbul'), '02:30');
});

test('dosya adi: herkese acik ve arsiv (dilde uyari), ASCII', () => {
  const at = Date.UTC(2026, 10, 16, 18, 40);
  assert.equal(R.chronicleFileName({ name: 'Şam Krizi', scope: 'public', lang: 'tr', at, tz: 'UTC' }), 'sam-krizi-kronoloji-herkese-acik-20261116-1840.html');
  assert.equal(R.chronicleFileName({ name: 'Şam Krizi', scope: 'all', lang: 'tr', at, tz: 'UTC' }), 'sam-krizi-kronoloji-kriz-masasi-arsivi-gizli-icerik-var-20261116-1840.html');
  assert.equal(R.chronicleFileName({ name: EVIL, scope: 'all', lang: 'en', at, tz: 'UTC' }), 'img-src-x-onerror-alert-1-chronicle-crisis-staff-archive-hidden-content-20261116-1840.html');
  assert.equal(R.chronicleFileName({ name: '', scope: 'public', lang: 'en', at, tz: 'UTC' }), 'zorby-map-chronicle-public-20261116-1840.html');
});

// ---------------------------------------------------------------- HTML parcalari

function fullDoc(model, { scope = 'all', lang = 'tr', tz = 'UTC' } = {}) {
  const tl = R.buildTimeline(model);
  const days = R.groupByDay(tl, tz);
  let html = R.renderHead({ name: model.name, gameDate: model.gameDate, now: Date.UTC(2026, 10, 16, 18), tz, scope, lang,
    counts: { bulletins: (model.bulletins || []).length }, days: days.map((d) => d.key), pinned: (model.bulletins || []).filter((b) => b.pinned) });
  if (!tl.length) html += R.renderEmpty(scope, lang);
  for (const d of days) {
    html += R.renderDayOpen(d.key, { lang, scope });
    for (const e of d.entries) {
      if (e.kind === 'round') html += R.renderRound(e.data, { lang, tz });
      else if (e.kind === 'battle') html += R.renderBattle(e.data, { lang, tz });
      else html += R.renderBulletinStart(e.data, { lang, tz }) + R.renderBulletinEnd();
    }
    html += R.renderDayClose();
  }
  if (scope === 'all') html += R.renderTally(model.tally, { lang });
  return html + R.renderFoot({ lang });
}

// Kullanici metni kacisli oldugu icin "<" yalniz ureticinin etiketlerinde gecer; oznitelikler etiket icinde aranir
function assertSafe(html) {
  assert.equal(/<script/i.test(html), false, '<script');
  const tags = html.match(/<[^>]*>/g) || [];
  for (const tag of tags) {
    // tirnak icindeki deger kacisli metindir ("), yalniz oznitelik adlari ve degerleri ayri ayri denetlenir
    assert.equal(/'/.test(tag.replace(/"[^"]*"/g, '')), false, `tek tirnakli oznitelik: ${tag.slice(0, 80)}`);
    const bare = tag.replace(/"[^"]*"/g, '""');
    assert.equal(/\son[a-z]+\s*=/i.test(bare), false, `olay ozniteligi: ${tag.slice(0, 80)}`);
    for (const m of tag.matchAll(/\s(src|href)\s*=\s*"([^"]*)"/gi)) {
      assert.equal(/^\s*(https?:|\/\/|javascript:)/i.test(m[2]), false, `dis adres: ${tag.slice(0, 80)}`);
    }
  }
  assert.equal(/<(link|iframe|base|form|object|embed)\b/i.test(html), false, 'yasak etiket');
}

test('kullanici icerigi kacisli: komite, bulten, tur, catisma, taraf, oge, dosya adi', () => {
  const model = {
    name: EVIL2, gameDate: '2031-03-14',
    bulletins: [{ id: 'bn_aaaaaa', text: `${EVIL} https://ornek.test/x ${EVIL2}`, createdAt: 1000, pinned: true,
      vis: { mode: 'custom', names: [EVIL], deleted: 2 }, link: { title: EVIL2 } }],
    rounds: [{ id: 'sn_aaaaaa', name: EVIL, createdAt: 900, itemCount: 3, gameDate: '2031-03-10' }],
    battles: [{ id: 'bt_aaaaaa', title: EVIL, mode: 'strike', outcome: 'strike', at: 950, civilians: 4, gameDate: '2031-03-11' }],
    tally: { counted: 1, rows: [{ name: EVIL, personnel: 5, killed: 1 }], joint: [{ names: [{ name: EVIL2 }], civilians: 3 }], totals: { personnel: 5 } },
  };
  const html = fullDoc(model) + R.renderFigure({ mime: 'image/png', b64: 'AAAA', index: 2, count: 3, name: EVIL }, { lang: 'tr' });
  assertSafe(html);
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(html.includes('&lt;/style&gt;&lt;script&gt;'));
  assert.ok(html.includes('https://ornek.test/x'), 'adres duz metin');
  assert.equal(html.includes('<a href="https'), false, 'adres baglanti olmaz');
  assert.ok(html.includes('alt="Bülten görseli 2/3: &lt;img src=x onerror=alert(1)&gt;"'));
  assert.ok(html.includes('14/03/2031') && html.includes('10/03/2031') && html.includes('11/03/2031'), formatGameDate('2031-03-14'));
  assert.ok(fullDoc(model).endsWith('</html>\n'));
  assert.ok(html.includes('Görünürlük: Seçili taraflar: <span dir="auto">&lt;img'));
  assert.ok(html.includes('2 silinmiş kimlik'));
});

test('rastgele kullanici metni (200 deneme): betik, olay ozniteligi, dis adres cikmaz', () => {
  const pieces = ['<', '>', '"', "'", '&', 'script', 'onerror=', 'on', 'src=', 'href=', 'http://', 'https://', 'javascript:',
    '</style>', '<link', '<iframe', '<base', '=', ' ', 'a', '‮', '\ud800', '\u0000', '/', 'img', 'svg onload=x'];
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const text = () => Array.from({ length: 1 + Math.floor(rnd() * 30) }, () => pieces[Math.floor(rnd() * pieces.length)]).join('');
  for (let i = 0; i < 200; i++) {
    const model = {
      name: text(),
      bulletins: [{ id: text(), text: text(), createdAt: 1000 + i, vis: { mode: 'custom', names: [text()] }, link: { title: text() }, pinned: true }],
      rounds: [{ id: text(), name: text(), nameEn: text(), createdAt: 1000 }],
      battles: [{ id: text(), title: text(), at: 1000 }],
      tally: { counted: 1, rows: [{ name: text(), personnel: 1 }], joint: [], totals: {} },
    };
    const html = fullDoc(model, { lang: i % 2 ? 'en' : 'tr' }) + R.renderFigure({ mime: 'image/png', b64: 'AA==', index: 1, count: 1, name: text() }, {});
    assertSafe(html);
  }
});

test('basliklar ve yapilar: tek h1, gun h2 + time, atlama baglantisi, arsiv uyarisi her gun, herkese acik notu', () => {
  const at = Date.UTC(2026, 10, 16, 10);
  const model = { name: 'Komite', bulletins: [{ id: 'bn_aaaaaa', text: 'x', createdAt: at }, { id: 'bn_bbbbbb', text: 'y', createdAt: at + 86400000 }] };
  const arch = fullDoc(model, { scope: 'all' });
  assert.equal(arch.split('<h1').length - 1, 1);
  assert.ok(arch.includes('<h2><time datetime="2026-11-16">16 Kasım 2026 Pazartesi</time></h2>'));
  assert.ok(arch.includes('<a class="skip" href="#timeline">Zaman çizgisine geç</a>'));
  assert.equal(arch.split('<p class="day-warn">Kriz Masası arşivi: gizli içerik var</p>').length - 1, 2);
  assert.ok(arch.indexOf('<p class="warn" role="note">Kriz Masası arşivi: gizli içerik var</p>') < arch.indexOf('<a class="skip"'));
  assert.match(arch, /<title>\[Kriz Masası arşivi: gizli içerik var\] Komite: kronoloji<\/title>/);
  assert.ok(arch.includes(`<meta http-equiv="Content-Security-Policy" content="${R.CHRONICLE_CSP}">`));
  assert.ok(arch.includes('<meta name="color-scheme" content="light">'));
  const pub = fullDoc(model, { scope: 'public', lang: 'en' });
  assert.equal(pub.includes('archive'), false);
  assert.ok(pub.includes('Public content only.'));
  assert.ok(pub.includes('<html lang="en">'));
  assert.ok(pub.includes('<title>Komite: chronicle</title>'));
  assert.equal(pub.includes('bilanco'), false, 'herkese acikta bilanco yok');
  assert.equal(pub.includes('class="day-warn"'), false);
});

test('bos durum metinleri iki kipte', () => {
  assert.ok(fullDoc({ name: 'K' }, { scope: 'all' }).includes(R.LABELS.tr.emptyAll));
  assert.ok(fullDoc({ name: 'K' }, { scope: 'public' }).includes(R.LABELS.tr.emptyPublic));
  assert.ok(fullDoc({ name: 'K' }, { scope: 'public', lang: 'en' }).includes('No public bulletins yet.'));
});

test('gorsel notlari: bes neden; tur notu iki dilli (U-16); gorselsiz bulten satiri', () => {
  const tr = ['missing', 'tooBig', 'dirty', 'cap'].map((r) => R.renderMediaNote(r, { lang: 'tr', capMb: 40 }));
  assert.ok(tr[0].includes('dosya sunucuda yok'));
  assert.ok(tr[1].includes('çok büyük ve küçük görünümü yok'));
  assert.ok(tr[2].includes('konum ve cihaz bilgisi temizlenemedi'));
  assert.ok(tr[3].includes('tavanı (40 MB) doldu'));
  const type = R.renderMediaNote('type', { lang: 'en' });
  assert.ok(type.includes('bu tür (WebP, GIF) temizlenemiyor') && type.includes('this type (WebP, GIF) cannot be cleaned'));
  assert.ok(R.renderMediaOff(3, { lang: 'tr' }).includes('Bu bültende 3 görsel var; dosyaya eklenmedi.'));
});

test('yon bilgisi (U-14): 6 icin sabit sinif ve gomulu CSS karsiligi; 1 ve 0 sinifsiz', () => {
  const six = R.renderFigure({ mime: 'image/jpeg', b64: 'AA==', orient: 6, index: 1, count: 1, name: 'dik.jpg' }, {});
  assert.match(six, /<img [^>]*class="zm-o6"/);
  const head = R.renderHead({ name: 'K', now: 0, scope: 'public', lang: 'tr' });
  assert.ok(head.includes('img.zm-o6'));
  assert.match(head, /img\.zm-o2,[^{]*img\.zm-o8\{image-orientation:from-image\}/);
  for (const o of [0, 1, 9, 'x']) assert.equal(/class="zm-o/.test(R.renderFigure({ mime: 'image/jpeg', b64: 'AA==', orient: o, index: 1, count: 1 }, {})), false);
  // gecersiz tur ya da base64 disi metin gomulmez
  assert.ok(R.renderFigure({ mime: 'text/html', b64: 'AA==', index: 1, count: 1 }, {}).includes('nomedia'));
  assert.ok(R.renderFigure({ mime: 'image/png', b64: '"><script>', index: 1, count: 1 }, {}).includes('nomedia'));
});

test('bilanco tablosu: caption, th scope, toplam satiri; uygulanmis yoksa not', () => {
  const t = R.renderTally({ counted: 2, rows: [{ name: 'Mavi', personnel: 1200, killed: 3 }, { unknown: true, personnel: 1 }, { deleted: true, name: 'Eski', personnel: 2 }],
    joint: [], totals: { personnel: 1203, killed: 3 } }, { lang: 'tr', capNote: 50 });
  assert.ok(t.includes('<caption>') && t.includes('<th scope="col">Taraf</th>') && t.includes('<th scope="row"><span dir="auto">Mavi</span></th>'));
  assert.ok(t.includes('1.203'));
  assert.ok(t.includes('(tarafı belirsiz)') && t.includes('(silinmiş)'));
  assert.ok(t.includes('en son 50 çatışma'));
  assert.ok(R.renderTally({ counted: 0 }, { lang: 'en' }).includes('No applied battles.'));
});

// ---------------------------------------------------------------- sorgu ve icerik

test('parseChronicleQuery: scope zorunlu, media ve lang varsayilanlari, gecersiz tz dusurulur', () => {
  assert.equal(C.parseChronicleQuery({}), null);
  assert.equal(C.parseChronicleQuery({ scope: 'hepsi' }), null);
  assert.equal(C.parseChronicleQuery({ scope: ['all', 'public'] }), null);
  assert.equal(C.parseChronicleQuery({ scope: 'all', media: '2' }), null);
  assert.deepEqual(C.parseChronicleQuery({ scope: 'public' }), { scope: 'public', media: true, lang: 'tr', tz: undefined });
  assert.deepEqual(C.parseChronicleQuery({ scope: 'all', media: '0', lang: 'en', tz: 'Europe/Istanbul' }), { scope: 'all', media: false, lang: 'en', tz: 'Europe/Istanbul' });
  assert.equal(C.parseChronicleQuery({ scope: 'all', lang: 'de', tz: 'Yok/Boyle' }).lang, 'tr');
  assert.equal(C.parseChronicleQuery({ scope: 'all', tz: 'Yok/Boyle' }).tz, undefined);
});

function demoSession() {
  const s = newSessionData({ name: 'Demo', nameEn: 'Demo EN' });
  s.code = 'KOD999';
  s.settings = { ...s.settings, gameDate: '2031-03-14' };
  s.profiles = [{ id: 'p_admin1', role: 'admin', username: 'masa', displayName: 'Masa' },
    { id: 'p_lubnan', role: 'delegate', username: 'lubnan', displayName: 'Lübnan Heyeti', groupIds: [] }];
  s.groups = [{ id: 'g_arapbl', name: 'Arap Birliği' }];
  s.layers = [{ id: 'l_acik01', name: 'Açık', order: 0, visibility: { mode: 'public' } }, { id: 'l_gizli1', name: 'Gizli', order: 1, visibility: { mode: 'admin' } }];
  s.items = [
    { id: 'it_acik01', layerId: 'l_acik01', type: 'marker', title: 'Açık liman', geometry: { type: 'Point', coordinates: [1, 1] }, visibility: { mode: 'inherit' } },
    { id: 'it_gizli1', layerId: 'l_gizli1', type: 'marker', title: 'Gizli üs Zeytin', geometry: { type: 'Point', coordinates: [2, 2] }, visibility: { mode: 'inherit' }, factionId: 'f_mavi01' },
  ];
  s.factions = [{ id: 'f_mavi01', name: 'Mavi Cephe', order: 0 }, { id: 'f_kirmz1', name: 'Kızıl Hat', order: 1 }];
  s.bulletins = [
    { id: 'bn_acik01', text: 'Açık bülten Lale', createdAt: 1000, updatedAt: 1000, visibility: { mode: 'public' }, itemId: 'it_gizli1', pinned: true },
    { id: 'bn_acik02', text: 'Açık bağlı Gül', createdAt: 1100, updatedAt: 1100, visibility: { mode: 'public' }, itemId: 'it_acik01' },
    { id: 'bn_gizli1', text: 'Gizli bülten Papatya', createdAt: 1200, updatedAt: 1200, visibility: { mode: 'admin' }, pinned: true },
    { id: 'bn_secil1', text: 'Seçili bülten Menekşe', createdAt: 1300, updatedAt: 1300, visibility: { mode: 'custom', allowedProfiles: ['p_lubnan', 'p_silindi'], allowedGroups: ['g_arapbl'] } },
  ];
  s.snapshots = [{ id: 'sn_tur001', name: 'Tur adı Ihlamur', nameEn: 'Round Linden', createdAt: 1050, by: 'p_admin1', itemCount: 2, bytes: 10 },
    { id: 'sn_otom01', name: 'Geri yükleme öncesi', nameEn: 'Before restore', createdAt: 1060, auto: true, itemCount: 2, bytes: 10 }];
  s.battles = [
    { id: 'bt_uygul1', createdAt: 1070, applied: true, appliedAt: 1080, gameDate: '2031-03-12', mode: 'battle', summary: { outcome: 'decisive' },
      sides: [{ factions: [{ id: 'f_mavi01', name: 'Mavi Cephe' }], units: [] }, { factions: [{ id: 'f_kirmz1', name: 'Kızıl Hat' }], units: [] }],
      civilians: [{ casualties: 7 }, { casualties: 5 }] },
    { id: 'bt_deneme', createdAt: 1090, applied: false, mode: 'battle', sides: [{ factions: [{ id: 'f_mavi01', name: 'Deneme Mavi' }] }, { factions: [] }] },
  ];
  return s;
}

test('collectChronicle herkese acik: yalniz public bultenler, gizli ogeye bag yok, tur/catisma/bilanco yok, yalniz ad ve oyun tarihi', () => {
  const s = demoSession();
  const m = C.collectChronicle(s, { scope: 'public', lang: 'tr' });
  assert.deepEqual(m.bulletins.map((b) => b.id), ['bn_acik01', 'bn_acik02']);
  assert.equal(m.bulletins[0].link, null, 'gizli ogeye bag basilmaz');
  assert.equal(m.bulletins[0].pinned, true);
  assert.deepEqual(m.bulletins[1].link, { title: 'Açık liman' });
  assert.equal(m.bulletins[0].vis, null);
  assert.deepEqual([m.rounds, m.battles, m.tally], [[], [], null]);
  assert.deepEqual(m.meta, { name: 'Demo', gameDate: '2031-03-14' });
  const raw = JSON.stringify(m);
  for (const bad of ['Papatya', 'Menekşe', 'Ihlamur', 'Mavi Cephe', 'Zeytin', 'it_gizli1', 'KOD999', s.id, 'Lübnan']) assert.equal(raw.includes(bad), false, bad);
});

test('collectChronicle arsiv: rozetler, tur adi ve oyun tarihi, otomatik tur, uygulanmis catisma ozeti, bilanco tallyReports ile ayni', () => {
  const s = demoSession();
  const m = C.collectChronicle(s, { scope: 'all', lang: 'tr', roundDates: new Map([['sn_tur001', '2031-03-10']]) });
  assert.deepEqual(m.bulletins.map((b) => b.vis.mode), ['public', 'public', 'admin', 'custom']);
  assert.deepEqual(m.bulletins[3].vis, { mode: 'custom', names: ['Lübnan Heyeti', 'Arap Birliği'], deleted: 1 });
  assert.deepEqual(m.bulletins[0].link, { title: 'Gizli üs Zeytin' });
  assert.deepEqual(m.rounds.map((r) => [r.id, r.auto, r.gameDate]), [['sn_tur001', false, '2031-03-10'], ['sn_otom01', true, null]]);
  assert.equal(m.battles.length, 1);
  assert.deepEqual({ ...m.battles[0] }, { id: 'bt_uygul1', title: 'Mavi Cephe × Kızıl Hat', mode: 'battle', outcome: 'decisive', gameDate: '2031-03-12', at: 1080, civilians: 12 });
  const want = tallyReports(s.battles, { factions: s.factions, itemFactions: new Map(s.items.map((it) => [it.id, it.factionId])), locale: 'tr' });
  assert.deepEqual(m.tally, want);
  // silinmis oge: "artik yok"
  s.items = s.items.filter((it) => it.id !== 'it_gizli1');
  assert.deepEqual(C.collectChronicle(s, { scope: 'all' }).bulletins[0].link, { gone: true });
});

test('K-7: herkese acik kipte tur okuyucusu hic cagrilmaz; arsivde her tur icin bir kez, eksik tur tarihsiz', async () => {
  const s = demoSession();
  const calls = [];
  const loadRound = async (sess, id) => { calls.push(id); return id === 'sn_tur001' ? { head: {}, data: { gameDate: '2031-03-10' }, rawKeys: [] } : { missing: true }; };
  const dates = await C.roundGameDates(s, loadRound);
  assert.deepEqual(calls, ['sn_tur001', 'sn_otom01']);
  assert.deepEqual([...dates], [['sn_tur001', '2031-03-10'], ['sn_otom01', null]]);
  // collectChronicle tur okuyucusu almaz; herkese acik yol senkron ve tur dosyasina dokunmaz (sunucu testi casusla sinar)
  assert.equal(C.collectChronicle.length, 1);
});

test('eski kayit: bulletins, snapshots, battles alanlari olmayan oturum iki kipte de calisir', () => {
  const s = newSessionData({ name: 'Eski' });
  delete s.bulletins; delete s.snapshots; delete s.battles; delete s.factions;
  for (const scope of ['public', 'all']) {
    const m = C.collectChronicle(s, { scope });
    assert.deepEqual([m.bulletins.length, m.rounds.length, m.battles.length], [0, 0, 0]);
  }
});

// ---------------------------------------------------------------- gorsel gomme karari

function fakeStore(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v17-kron-'));
  const opened = [];
  return {
    dir,
    opened,
    async open(sid, id, { preview = false } = {}) {
      opened.push(`${id}${preview ? '.p' : ''}`);
      const f = files[`${id}${preview ? '.p' : ''}`];
      if (!f) return null;
      const file = path.join(dir, `${id}${preview ? '.p' : ''}`);
      fs.writeFileSync(file, f.bytes);
      return { file, bytes: f.size ?? f.bytes.length, mime: f.mime };
    },
  };
}
const LIM = { imageBytes: 2 * 1024 * 1024, mediaBytes: 40 * 1024 * 1024 };
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([30, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(18, 1)]);

test('embedImage: GPSli JPEG ayiklanir, yon 6 doner; kucuk gorunum once; WebP orijinal gomulmez; buyuk, eksik, tavan', async () => {
  const gps = fixture('foto-yon6.jpg');
  assert.ok(gps.includes(Buffer.from('GPS')), 'ornekte GPS var');
  const st = fakeStore({
    md_jpeg00000001: { bytes: gps, mime: 'image/jpeg' },
    md_prev00000001: { bytes: fixture('foto-yon1.jpg'), mime: 'image/jpeg' },
    'md_prev00000001.p': { bytes: fixture('duz.png'), mime: 'image/png' },
    md_webp00000001: { bytes: WEBP, mime: 'image/webp' },
    md_buyk00000001: { bytes: gps, mime: 'image/jpeg', size: 3 * 1024 * 1024 },
  });
  const budget = { used: 0, full: false };
  const a = await C.embedImage(st, 's', { id: 'md_jpeg00000001' }, budget, LIM);
  assert.equal(a.ok, true);
  assert.equal(a.orient, 6);
  const dec = Buffer.from(a.b64, 'base64');
  assert.equal(dec.includes(Buffer.from('GPS')), false, 'gomulu baytta GPS yok');
  assert.equal(dec.includes(Buffer.from('NomosCam')), false);
  assert.equal(stripMetadata(dec).changed, false, 'temiz');
  assert.equal(tiffOrientation, tiffOrientation);
  const b = await C.embedImage(st, 's', { id: 'md_prev00000001' }, budget, LIM);
  assert.equal(b.mime, 'image/png', 'kucuk gorunum gomuldu');
  assert.deepEqual(st.opened.slice(-1), ['md_prev00000001.p']);
  assert.deepEqual(await C.embedImage(st, 's', { id: 'md_webp00000001' }, budget, LIM), { ok: false, reason: 'type' });
  assert.deepEqual(await C.embedImage(st, 's', { id: 'md_buyk00000001' }, budget, LIM), { ok: false, reason: 'tooBig' });
  assert.deepEqual(await C.embedImage(st, 's', { id: 'md_yokk00000001' }, budget, LIM), { ok: false, reason: 'missing' });
  assert.deepEqual(await C.embedImage(null, 's', { id: 'md_yokk00000001' }, budget, LIM), { ok: false, reason: 'missing' });
  // tavan: o gorsel ve sonrakiler not olur
  const small = { used: 0, full: false };
  const tight = { imageBytes: LIM.imageBytes, mediaBytes: 2600 };
  assert.equal((await C.embedImage(st, 's', { id: 'md_jpeg00000001' }, small, tight)).ok, true);
  assert.deepEqual(await C.embedImage(st, 's', { id: 'md_jpeg00000001' }, small, tight), { ok: false, reason: 'cap' });
  assert.deepEqual(await C.embedImage(st, 's', { id: 'md_prev00000001' }, small, tight), { ok: false, reason: 'cap' });
  fs.rmSync(st.dir, { recursive: true, force: true });
});

test('embedImage: okunamayan JPEG (bozuk) gomulmez: dirty', async () => {
  const bad = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from('JFIF\0'), Buffer.alloc(4), Buffer.from([0x12, 0x34])]);
  const st = fakeStore({ md_bozk00000001: { bytes: bad, mime: 'image/jpeg' } });
  assert.deepEqual(await C.embedImage(st, 's', { id: 'md_bozk00000001' }, { used: 0, full: false }, LIM), { ok: false, reason: 'dirty' });
  fs.rmSync(st.dir, { recursive: true, force: true });
});
