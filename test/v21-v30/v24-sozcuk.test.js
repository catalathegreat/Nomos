// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v24 sozcuk gecisi: gorunen metinde "faction" yok.
// Kullanicinin gordugu tek nesne "Taraf" (EN Party); hesap "giriş" (sign-in), tarafin ordusu "ordu" (army).
// Sozlesme: docs/tasarim-v24/taraf-tasarim.md bolum 2 (KARAR.md 2). SPEC-v10 karar 3 ve SPEC-v5 satir 117 degisti.
// Degismeyenler (bolum 2.2): kayit alanlari, islem adlari, dosya bicimi, seciciler, siniflar, kaynak ici adlar, bos ad yedegi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';
import { setLang } from '../../shared/i18n.js';
import { RELATIONS } from '../../shared/units.js';

// Istemci modulleri icin: '/shared/...' yolu proje klasorune, kucuk sahte tarayici ortami (cizim yok)
registerHooks({
  resolve(specifier, context, next) {
    return next(specifier.startsWith('/shared/') ? new URL(`..${specifier}`, import.meta.url).href : specifier, context);
  },
});
const fakeEl = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, append() {}, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.sessionStorage = globalThis.localStorage;
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.document = { documentElement: fakeEl(), body: fakeEl(), createElement: fakeEl, createTextNode: fakeEl, getElementById: () => null, addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
// Turkce buyuk harf: 'FACTİON' (noktali I) ve 'factıon' da yakalanir; ceviri kacamagi (fraksiyon) da
const WORD = /fact[iıİI]on|fraksiyon/iu;

// ---------- Kaynaktan metin parcalari ----------
// Kucuk bir JS ayiklayici: yorum ve duzenli ifadeyi atlar; dizgileri ve sablon dizgisinin duz parcalarini dondurur.
// ${...} icindeki kod ayri taranir (icindeki dizgiler metindir, degisken adlari degil).
// Parca: { text, line, before } ; before = parcadan onceki kodun son karakterleri (bosluklari kirpilmis)
export function textParts(src) {
  const out = [];
  let i = 0;
  let line = 1;
  let prev = '';          // son anlamli karakter (duzenli ifade ayrimi)
  let word = '';          // son sozcuk (return, typeof ... ardindan / duzenli ifadedir)
  let code = '';          // yorumsuz kod kuyrugu
  const KEY = /^(return|typeof|case|in|of|do|else|void|delete|instanceof|new|throw|yield|await)$/;
  const push = (text, at) => out.push({ text, line: at, before: code.trimEnd().slice(-60) });
  const escape = () => {
    // kacis dizisi metne cevrilir (\u00e7 gibi yazimlar saklanmasin)
    const c = src[i + 1];
    if (c === 'u' && src[i + 2] === '{') { const e = src.indexOf('}', i); const s = String.fromCodePoint(parseInt(src.slice(i + 3, e), 16)); i = e + 1; return s; }
    if (c === 'u') { const s = String.fromCharCode(parseInt(src.slice(i + 2, i + 6), 16)); i += 6; return s; }
    if (c === 'x') { const s = String.fromCharCode(parseInt(src.slice(i + 2, i + 4), 16)); i += 4; return s; }
    i += 2;
    if (c === '\n') { line++; return ''; }
    return c === 'n' || c === 't' || c === 'r' ? ' ' : c;
  };
  const scan = (until) => {
    let depth = 0;
    while (i < src.length) {
      const c = src[i];
      if (c === '\n') { line++; i++; code += '\n'; continue; }
      if (/\s/.test(c)) { i++; code += c; continue; }
      if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') {
        i += 2;
        while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') line++; i++; }
        i += 2; continue;
      }
      if (c === '/' && (prev === '' || '(,=:[!&|?{};+-*%<>~^'.includes(prev) || (word && KEY.test(word)))) {
        i++;
        let cls = false;
        while (i < src.length && (cls || src[i] !== '/')) {
          if (src[i] === '\\') { i += 2; continue; }
          if (src[i] === '[') cls = true; else if (src[i] === ']') cls = false;
          i++;
        }
        i++;
        while (/[a-z]/.test(src[i] || '')) i++;
        prev = ')'; word = ''; code += '/./'; continue;
      }
      if (c === "'" || c === '"') {
        const at = line;
        i++;
        let s = '';
        while (i < src.length && src[i] !== c) { if (src[i] === '\\') s += escape(); else { s += src[i]; i++; } }
        i++;
        push(s, at);
        prev = ')'; word = ''; code += "''"; continue;
      }
      if (c === '`') {
        i++;
        let s = '';
        let at = line;
        const before = code;
        while (i < src.length && src[i] !== '`') {
          if (src[i] === '\\') { s += escape(); continue; }
          if (src[i] === '$' && src[i + 1] === '{') {
            out.push({ text: s, line: at, before: before.trimEnd().slice(-60) });
            s = '';
            i += 2;
            prev = ''; word = ''; code += '(';
            scan('}');
            at = line;
            continue;
          }
          if (src[i] === '\n') line++;
          s += src[i]; i++;
        }
        i++;
        out.push({ text: s, line: at, before: before.trimEnd().slice(-60) });
        code = `${before}''`;
        prev = ')'; word = ''; continue;
      }
      if (c === '{') depth++;
      if (c === '}') { if (until === '}' && depth === 0) { i++; code += ')'; prev = ')'; word = ''; return; } depth--; }
      if (/[\p{L}\p{N}_$]/u.test(c)) {
        let w = '';
        while (i < src.length && /[\p{L}\p{N}_$]/u.test(src[i])) { w += src[i]; i++; }
        word = w; prev = 'a'; code += w; continue;
      }
      prev = c; word = ''; code += c; i++;
      if (code.length > 4000) code = code.slice(-400);
    }
  };
  scan(null);
  return out;
}

// ---------- Izin listesi (bolum 2.2) ----------
// Gorunur baglam: t(...) argumani, hata metni, gunluk etiketi, baslik. Orada hicbir bicim izinli degildir; kayit adina
// benzese de ("factions") ekrana cikar.
const VISIBLE_BEFORE = [
  /(^|[^\w.])t\((''\s*,\s*)?$/,
  /\b(error|errorEn|label|labelEn|title|titleEn|placeholder|hint|text|tr|en)\s*:\s*\(?$/,
  /\b(fail|OpError|toast|confirmBox|promptText|setTitle)\((''\s*,\s*)?$/,
  /\bHttpError\(\s*\w+\s*,\s*(''\s*,\s*)?$/,
];
// Kayit alani, islem adi, nesne turu, neden kodu, odak anahtari: tam metin olarak
const TECH = new Set([
  'factions', 'factionId', 'faction', 'unitFactions', 'no_faction', 'act.addFaction', 'faction:',
  'command:setFaction', // SPEC-v25 5.1 islem adi
  'faction:create', 'faction:update', 'faction:delete', 'faction:relation', 'faction:relations', 'faction:prisoners',
  'command:setFaction', // SPEC-v25 5.1 islem adi
]);
// el('div.war-faction-box'): yalniz el( ilk argumani, etiket ve siniflar
const SELECTOR = /^[a-z][a-z0-9]*(\.[a-z][\w-]*)+$/;

export function offendersIn(rel, src) {
  return textParts(src).filter((p) => {
    if (!WORD.test(p.text)) return false;
    if (VISIBLE_BEFORE.some((re) => re.test(p.before))) return true;
    if (TECH.has(p.text)) return false;
    return !(/\bel\($/.test(p.before) && SELECTOR.test(p.text));
  }).map((p) => `${rel}:${p.line}  "${p.text}"`);
}

// HTML: yorum, betik ve bicem disinda kalan metin ile ekrana ya da ekran okuyucuya cikan nitelikler
export function htmlText(src) {
  const body = src.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ');
  const attrs = [...body.matchAll(/\b(title|alt|aria-label|placeholder|content|value|label)\s*=\s*("([^"]*)"|'([^']*)')/gi)].map((m) => m[3] ?? m[4]);
  return [body.replace(/<[^>]*>/g, ' '), ...attrs].join('\n');
}

// CSS: yalniz content: "..." ekrana cikar
export const cssText = (src) => [...src.replace(/\/\*[\s\S]*?\*\//g, ' ').matchAll(/content\s*:\s*("[^"]*"|'[^']*')/gi)].map((m) => m[1]).join('\n');

// Belge: kod parcalari (`faction:create`, ``` bloklari) teknik addir, gerisi okuyucunun metni
export const docText = (src) => src.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ');

// ---------- Dosyalar ----------
function walk(dir, ext, out = []) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) { if (!['vendor', 'node_modules', 'admin1'].includes(e.name)) walk(rel, ext, out); } else if (ext.test(e.name)) out.push(rel);
  }
  return out;
}
const SOURCES = ['public', 'shared', 'server', 'tools'].flatMap((d) => walk(d, /\.(js|mjs|cjs)$/));

test('kaynakta gorunen hicbir metin parcasinda "faction" yok (istemci, ortak, sunucu, araclar)', () => {
  assert.ok(SOURCES.length > 120, `dosya sayisi ${SOURCES.length}`);
  const all = SOURCES.map((rel) => [rel, read(rel)]);
  // ayiklayici gercekten metin buluyor mu (bozulup bos donerse tarama bosuna yesil kalmasin)
  const total = all.reduce((n, [, src]) => n + textParts(src).length, 0);
  assert.ok(total > 20000, `metin parcasi ${total}`);
  const war = textParts(read('public/js/panels/war.js')).map((p) => p.text);
  for (const s of ['İlişkiler', 'Relations']) assert.ok(war.some((x) => x.includes(s)), s);
  // kayit alanlari ve islem adlari yerinde: gecis yalniz metinde
  assert.ok(war.includes('faction:update') && war.includes('act.addFaction') && war.includes('div.war-faction'));
  assert.deepEqual(all.flatMap(([rel, src]) => offendersIn(rel, src)), []);
});

test('sayfa, bicem, veri dosyalari ve baslatma betikleri', () => {
  for (const rel of walk('public', /\.html$/)) assert.doesNotMatch(htmlText(read(rel)), WORD, rel);
  for (const rel of walk('public', /\.css$/)) assert.doesNotMatch(cssText(read(rel)), WORD, rel);
  for (const rel of walk('public', /\.(json|webmanifest)$/)) assert.doesNotMatch(read(rel), WORD, rel);
  const root = fs.readdirSync(ROOT).filter((n) => /\.(bat|command|sh|txt)$/i.test(n));
  assert.ok(root.length >= 6, root.join(', '));
  for (const rel of [...root, ...walk('deploy', /./)]) assert.doesNotMatch(read(rel), WORD, rel);
});

test('kullanici belgeleri: README, kilavuz, BENI OKU, YAYIN', () => {
  const docs = ['README.md', 'docs/tr/KILAVUZ.md', 'docs/en/MANUAL.md', 'docs/tr/ORTAM-DEGISKENLERI.md', 'docs/en/ENVIRONMENT.md', 'docs/YAYIN.md'];
  if (fs.existsSync(path.join(ROOT, 'BENİ OKU.txt'))) docs.push('BENİ OKU.txt');
  for (const rel of docs) {
    const src = read(rel);
    assert.ok(src.length > (rel === 'README.md' ? 1500 : 3000), rel);
    const bad = docText(src).split('\n').filter((l) => WORD.test(l));
    assert.deepEqual(bad, [], rel);
  }
  assert.match(read('docs/tr/KILAVUZ.md'), /Taraflar ve ilişkileri/);
  assert.match(read('docs/en/MANUAL.md'), /Parties and relations/);
});

// ---------- Tarama kendi basina sinanir (mutasyon) ----------
test('tarama mutasyonu: sozcuk nereye yazilirsa yazilsin yakalanir, teknik adlar yakalanmaz', () => {
  const bad = [
    "t('Faction ekle', 'Add party')",
    "t('Taraf ekle', 'Add faction')",
    't(`${n} faction var`, `${n} parties`)',
    't(`a ${t(`b ${c} faction`, `d`)} e`, `f`)',
    "t('factions', 'x')",                                   // kayit adina benzeyen metin
    "t('x', 'factionId')",
    'const s = `Önce ${a ? "faction seçin" : ""}`;',
    "el('div', {}, 'Faction')",
    "el('span.war-faction', { title: 'Faction' })",
    "fail('Faction bulunamadı', 'Party not found')",
    "fail('Taraf bulunamadı', 'faction')",
    "throw new HttpError(404, 'x', 'factions')",
    "const L = { error: 'factions' }",
    "const L = { labelEn: 'faction' }",
    "const L = ['FACTİON', 'x']",
    "const L = ['factıon']",
    "const L = ['fraksiyon']",
    "const L = ['\\u0046action ekle']",
    "const L = ['\\x66action\\u{20}x']",
    'const L = "bu faction\'ın"',
    "/* yorum */ const re = /a'b/; const s = 'bir faction';",
    "const a = b / c; const s = 'bir faction'; const d = e / f;",
    'return /x`y/.test(s) ? `bir faction` : 0;',
    "el('div.faction sözcüğü')",
    "f('div.war-faction')",                                 // el( disinda sinif gibi gorunen metin izinli degil
  ];
  for (const src of bad) assert.equal(offendersIn('x.js', src).length, 1, src);
  const ok = [
    "op('faction:create', { faction: { name } })",
    '// faction yorumu\nconst a = 1; /* faction */',
    "const list = store.raw.factions; const id = it['factionId'];",
    "el('div.war-faction-box', {}, el('span.war-intel-faction', {}, name))",
    "el('button.btn.sm', { dataset: { field: 'act.addFaction' } })",
    'const key = `faction:${f.id}:name`;',
    'const s = `${faction.name} / ${factionName(f)}`;',
    "t('{party} girişleri', '{party} sign-ins', { party: factionName(f) })",
    "const re = /faction bulunamadı/; const x = a.replace(/[`'\"]faction/g, '');",
    "const n = [1]\nconst d = n.length / 2; const s = factions / 3; // 'faction'",
  ];
  for (const src of ok) assert.deepEqual(offendersIn('x.js', src), [], src);
  // bos ad yedegi de gorunen veridir (V-4): hicbir dosyada izinli degil
  for (const rel of ['server/ops-war.js', 'server/ops.js']) assert.equal(offendersIn(rel, 'f.name = `Faction ${n}`;').length, 1, rel);
  // gercek dosyada bozma: her kaynaktan birine sozcuk eklenince dusuyor
  for (const [rel, from, to] of [
    ['public/js/panels/war.js', "t('Taraf ekle', 'Add party')", "t('Taraf ekle', 'Add faction')"],
    ['public/js/battle.js', 'Birbirine düşman taraflar', 'Birbirine düşman factionlar'],
    ['server/ops-war.js', "'Taraf bulunamadı'", "'Faction bulunamadı'"],
    ['shared/casualty.js', "'(no party)'", "'(no faction)'"],
  ]) {
    const src = read(rel);
    assert.ok(src.includes(from), `${rel}: ${from}`);
    assert.ok(offendersIn(rel, src.replace(from, to)).length >= 1, rel);
  }
  // sayfa, bicem ve belge ayiklayicilari
  assert.match(htmlText('<b title="Faction">x</b>'), WORD);
  assert.match(htmlText('<p>bir faction</p>'), WORD);
  assert.doesNotMatch(htmlText('<!-- faction --><div class="war-faction" id="faction"></div><script>faction</script>'), WORD);
  assert.match(cssText('.a::before { content: "Faction"; }'), WORD);
  assert.doesNotMatch(cssText('/* faction */ .war-faction { color: red; content: ""; }'), WORD);
  assert.match(docText('Bir faction açın.'), WORD);
  assert.doesNotMatch(docText('`faction:create` ve\n```\nfaction\n```\n'), WORD);
});

// ---------- Ada bitisen ek ----------
// Ad kullanicinindir: sonuna gelen "de/da", "mi/mı" ya da kesme isaretli ek unlu uyumunu bilemez ("Irak de"). Cumle ek
// gerektirmeden kurulur. Ingilizce iyelik ('s) sayilmaz. Parca: t() yer tutucusundan ya da ${...}'den sonra gelen metin.
const SUFFIX = /\}["'\u2019\u201d]? (?:de|da|te|ta|mi|mı|mu|mü)(?!\p{L})|\}["\u201d)]?['\u2019](?!s(?!\p{L}))\p{Ll}/u;
const SUFFIX_HEAD = /^["\u201d)]? (?:de|da|te|ta|mi|mı|mu|mü)(?!\p{L})|^['\u2019](?!s(?!\p{L}))\p{Ll}/u;
export const suffixesIn = (rel, src) => textParts(src).filter((p) => SUFFIX.test(p.text) || SUFFIX_HEAD.test(p.text))
  .map((p) => `${rel}:${p.line}  "${p.text}"`);

test('gorunen metinde ada bitisen ek yok (de/da, mi, kesme isaretli ek)', () => {
  const rels = ['public', 'shared', 'server'].flatMap((d) => walk(d, /\.js$/));
  assert.ok(rels.length > 100, `dosya sayisi ${rels.length}`);
  assert.deepEqual(rels.flatMap((rel) => suffixesIn(rel, read(rel))), []);
  for (const bad of ["t('{n} de görür', 'x')", "t('Kapatınca {p} da kaybeder.', 'x')", "t('\"{n}\" de var', 'x')", "t('{n}\\'nin ordusu', 'x')",
    "t('{n} mi?', 'x')", 'const s = `${name} de kullanıyor`;', "const s = name + ' da görür';"]) assert.equal(suffixesIn('x.js', bad).length, 1, bad);
  for (const ok of ["t('x', '{name}\\'s province')", "t('{a} ile {b}', '{a} and {b}')", "t('{n} ya da {m}', 'x')", "t('{list} tarafı da kaybeder', 'x')"]) {
    assert.deepEqual(suffixesIn('x.js', ok), [], ok);
  }
});

// ---------- Tasarim tablosu ve tuzaklar ----------
// kacissiz okuma: dizgi parcalari dosya basina tek metin
const textOf = (rel) => textParts(read(rel)).map((p) => p.text).join('\n');

test('bolum 2.4: degisen baslica metinler iki dilde yerinde', () => {
  const rows = [
    ['public/js/panels/war.js', 'Taraflar ve ilişkileri', 'Parties and relations'],
    ['public/js/panels/war.js', 'Taraf ekle', 'Add party'],
    ['public/js/panels/forces.js', 'Taraf', 'Party'],
    ['public/js/panels/forces.js', 'Taraf seçilmedi', 'No party'],
    ['public/js/panels/forces.js', 'Önce bir taraf seçin', 'Pick a party first'],
    ['public/js/panels/war.js', 'Bu tarafın girişleri. İstihbaratla açılan ikonu bunlar görür; birlik sayısı tahmini görünür.',
      "This party's sign-ins. They see icons revealed by intelligence, with estimated unit counts."],
    ['public/js/panels/war.js', 'Bu tarafın girişi yok; ikonu kimseye gösteremezsiniz.', 'This party has no sign-in, so the icon cannot be shown to anyone.'],
    ['public/js/panels/war.js', '"{item}" ikonu {party} girişlerine açılacak', '"{item}" will be revealed to the sign-ins of {party}'],
    ['public/js/panels/war.js', 'Çatışma, ordusu olan iki taraf arasında olur.', 'A battle is fought between two parties that have an army.'],
    ['public/js/battle.js', 'Birbirine düşman taraflar aynı vuruşta yer alamaz.', 'Parties hostile to each other cannot strike together.'],
    ['public/js/panels/war-tally.js', '(tarafı belirsiz)', '(no party)'],
    ['public/js/panels/war-tally.js', '(silinmiş taraf)', '(deleted party)'],
    ['shared/casualty.js', '(tarafı belirsiz)', '(no party)'],
    ['server/ops.js', 'Taraf bulunamadı', 'Party not found'],
    ['server/ops-war.js', 'Taraf bulunamadı', 'Party not found'],
    ['server/ops-war-depth.js', 'Taraf bulunamadı', 'Party not found'],
    ['public/js/io/template.js', 'Taraflar (ordu ve ilişki, giriş hariç)', 'Parties (army and relations, no sign-ins)'],
    ['public/js/panels/log.js', 'taraf ordusu ekledi', 'added a party army'],
  ];
  for (const [rel, tr, en] of rows) {
    const text = textOf(rel);
    assert.ok(text.includes(tr), `${rel}: ${tr}`);
    assert.ok(text.includes(en), `${rel}: ${en}`);
  }
});

test('belirsiz cumle yok: hesap "giriş", taraf kendi adiyla; "tarafsız" yalniz iliski adi', () => {
  const stale = [
    /Taraflarına göster/, /Show to its parties/, /taraflarına açıl/, /revealed to the parties of/,
    /tarafın tarafı/i, /taraflarını seçin/, /this party's parties/i, /party has no part/i, /parties of this party/i,
    /Parties: none selected/, /Taraflar: seçilmedi/,
  ];
  for (const rel of SOURCES) {
    const text = textOf(rel);
    for (const re of stale) assert.doesNotMatch(text, re, `${rel} ${re}`);
  }
  const userDocs = ['README.md', 'docs/tr/KILAVUZ.md', 'docs/en/MANUAL.md'];
  if (fs.existsSync(path.join(ROOT, 'BENİ OKU.txt'))) userDocs.push('BENİ OKU.txt');
  for (const rel of userDocs) {
    for (const re of stale.slice(0, 2)) assert.doesNotMatch(read(rel), re, `${rel} ${re}`);
  }
  // "Faction yok" hicbir yerde "tarafsız" diye cevrilmedi: EN'i "no party" olan metnin TR'sinde tarafsiz yok
  for (const rel of SOURCES) {
    const parts = textParts(read(rel));
    parts.forEach((p, i) => {
      if (/\bno part(y|ies)\b/i.test(p.text) && i > 0) assert.doesNotMatch(parts[i - 1].text, /tarafs[ıi]z/i, `${rel}:${p.line} ${parts[i - 1].text}`);
    });
  }
  // iliski adinin kendisi degismedi
  assert.deepEqual(RELATIONS.map((r) => [r.key, r.label, r.labelEn]).find((r) => r[0] === 'neutral').slice(1), ['Tarafsız', 'Neutral']);
});

test('sablon penceresi kendiyle celismez: taraflar (ordu, iliski) gelir, girisler gelmez', async () => {
  const { comingRows, notComingRows } = await import('../../public/js/io/template.js');
  const stats = { layers: 1, items: 2, countries: 0, palette: 0, unitTypes: 1, factions: 3, views: 0, prepared: 0, partyItems: 4 };
  for (const lang of ['tr', 'en']) {
    setLang(lang, { reload: false });
    const come = comingRows(stats).map((r) => r.label).join('\n');
    const not = notComingRows(stats).map((r) => (typeof r === 'string' ? r : r.label)).join('\n');
    if (lang === 'tr') {
      assert.match(come, /Taraflar \(ordu ve ilişki, giriş hariç\)/);
      assert.match(not, /girişleri ve şifreleri/);
      assert.match(not, /^Yalnız girişi olan taraflar/m, 'yalniz girisli taraf sablona hic gelmez');
      assert.doesNotMatch(not, /^Taraflar$/m);
    } else {
      assert.match(come, /Parties \(army and relations, no sign-ins\)/);
      assert.match(not, /Sign-ins and passwords/);
      assert.match(not, /^Parties that only have a sign-in/m);
    }
  }
  setLang('tr', { reload: false });
  const text = textOf('public/js/io/template.js');
  assert.doesNotMatch(text, /taraflar ve geçmiş boş başlar|parties and history start empty/);
  assert.match(text, /girişler ve geçmiş boş başlar/);
  assert.match(text, /sign-ins and history start empty/);
});

test('gunluk suzgeci: faction:* ve party:* "Taraflar" suzgecinde; etiketler iki dilde', async () => {
  const { categoryOf, stepText } = await import('../../public/js/panels/log.js');
  for (const a of ['faction:create', 'faction:update', 'faction:delete', 'faction:relation', 'faction:relations', 'faction:prisoners',
    'party:create', 'party:update', 'party:link', 'profile:create', 'group:update']) assert.equal(categoryOf(a), 'profile', a);
  for (const a of ['unitType:create', 'battle:apply', 'intel:reveal', 'item:repair', 'session:balance']) assert.equal(categoryOf(a), 'war', a);
  const say = (kind) => ['tr', 'en'].map((lang) => { setLang(lang, { reload: false }); return stepText({ action: kind, title: 'Kuzey', titleEn: 'North' }); });
  try {
    assert.deepEqual(say('faction:create'), ['Kuzey tarafının ordusu eklendi', 'Army of North added']);
    assert.deepEqual(say('faction:delete'), ['Kuzey tarafının ordusu silindi', 'Army of North deleted']);
  } finally { setLang('tr', { reload: false }); }
});

test('"Bu öğeyi N taraf görüyor" kart sayar: ayni tarafin uc girisi tek taraftir', async () => {
  const { viewerParties } = await import('../../public/js/party-count.js');
  const factions = [
    { id: 'f_b', name: 'Güney', order: 2, parties: { profiles: ['g1', 'ortak'], groups: [] } },
    { id: 'f_a', name: 'Kuzey', order: 1, parties: { profiles: ['k1', 'k2', 'k3', 'ortak'], groups: ['kabine'] } },
  ];
  const p = (id) => ({ id, displayName: `ad ${id}`, username: id, groupIds: ['kabine'] });
  const names = (list, f = factions) => viewerParties(list, f).map((x) => x.name);
  assert.deepEqual(names([p('k1'), p('k2'), p('k3')]), ['Kuzey']);
  assert.deepEqual(names([p('k1'), p('g1'), p('basin')]), ['Kuzey', 'Güney', 'ad basin']);
  // koalisyon girisi order'i kucuk olan tarafta sayilir; grup bagi tek basina karta baglamaz
  assert.deepEqual(names([p('ortak')]), ['Kuzey']);
  assert.deepEqual(names([p('ortak'), p('g1')]), ['Kuzey', 'Güney']);
  assert.deepEqual(names([p('kabineci')]), ['ad kabineci']);
  // faction yoksa (delege, sablon, eski komite) eski sayim: her giris kendi basina
  assert.deepEqual(names([p('k1'), p('k2')], []), ['ad k1', 'ad k2']);
  assert.deepEqual(viewerParties([p('k1'), p('k2')], undefined).map((x) => x.name), ['ad k1', 'ad k2']);
  assert.deepEqual(names([]), []);
  // adsiz ya da bozuk kayit
  assert.deepEqual(names([p('x')], [null, { id: 'f', parties: null }, { id: 'h', name: '', parties: { profiles: ['x'] } }]), ['ad x']);
  // ozet satiri kart sayisini yazar, title giris adlarini
  const src = read('public/js/panels/inspector.js');
  assert.match(src, /const parties = viewerParties\(viewers, store\.raw\.factions\);\r?\n\s*const n = parties\.length;/);
  assert.match(src, /summary\.title = viewers\.map/);
});

test('taraf sayan oteki metinler de kart sayar: hazir guncelleme, bulten uyarisi, okundu ozeti, katman rozeti', async () => {
  const { partyReads, partyLinkSig, partyNames } = await import('../../public/js/party-count.js');
  const factions = [{ id: 'f_a', name: 'Kuzey', order: 1, parties: { profiles: ['k1', 'k2'], groups: [] } }];
  const prof = (id) => ({ id, role: 'delegate', displayName: `ad ${id}`, username: id, groupIds: [] });
  const profiles = [prof('k1'), prof('k2'), prof('basin')];
  // okundu: bir girisi okuyan taraf okumustur; okuyan yoksa onceki surumu okuyan sayilir
  const rows = (a, b, c) => [a, b, c].map((state, i) => ({ id: profiles[i].id, profile: profiles[i], at: 0, state }));
  assert.deepEqual(partyReads(rows('unread', 'read', 'unread'), factions), { total: 2, read: 1, stale: 0 });
  assert.deepEqual(partyReads(rows('read', 'stale', 'stale'), factions), { total: 2, read: 1, stale: 1 });
  assert.deepEqual(partyReads(rows('stale', 'unread', 'read'), factions), { total: 2, read: 1, stale: 1 });
  assert.deepEqual(partyReads(rows('read', 'read', 'read'), []), { total: 3, read: 3, stale: 0 });
  assert.deepEqual(partyReads(undefined, factions), { total: 0, read: 0, stale: 0 });
  // imza yalniz sayimi etkileyen alanlarla degisir (esir defteri, renk gibi savas yamalari panelleri yeniden cizdirmez)
  const sig = partyLinkSig(factions);
  assert.equal(partyLinkSig([{ ...factions[0], color: '#123456', prisoners: { x: 1 } }]), sig);
  for (const x of [{ name: 'G' }, { order: 2 }, { parties: { profiles: ['k1'] } }]) assert.notEqual(partyLinkSig([{ ...factions[0], ...x }]), sig);
  assert.equal(partyLinkSig(undefined), partyLinkSig([]));
  assert.equal(partyLinkSig([...factions, { id: 'f_g', name: 'girişsiz', order: 2, parties: { profiles: [] } }, { id: 'f_h', name: 'x' }]), sig);
  // tarafin girislerinin bir kismi goruyorsa ad bunu soyler (bir girise acilan sey butun tarafa acilmis sanilmasin)
  assert.deepEqual(partyNames([profiles[0], profiles[2]], profiles, factions), ['Kuzey (1/2 giriş)', 'ad basin']);
  assert.deepEqual(partyNames(profiles, profiles, factions), ['Kuzey', 'ad basin']);
  assert.deepEqual(partyNames(profiles, profiles, []), ['ad k1', 'ad k2', 'ad basin']);
  // hazir guncelleme
  const { audienceText } = await import('../../public/js/panels/prepared.js');
  const custom = { mode: 'custom', allowedProfiles: ['k1', 'k2', 'basin'], allowedGroups: [] };
  assert.equal(audienceText(custom, profiles, [], factions), 'Kuzey, ad basin');
  assert.equal(audienceText(custom, profiles, []), 'ad k1, ad k2, ad basin');
  assert.equal(audienceText({ ...custom, allowedProfiles: ['k2'] }, profiles, [], factions), 'Kuzey (1/2 giriş)');
  // bulten uyarisi
  const { hiddenParties, placeWarnings } = await import('../../public/js/bulletin-place.js');
  const pub = { mode: 'public', allowedProfiles: [], allowedGroups: [] };
  assert.deepEqual(hiddenParties(pub, null, null, profiles, null, factions), { readers: 2, hidden: 2, isPublic: true, seenByPublic: false });
  assert.equal(hiddenParties(pub, null, null, profiles, null).hidden, 3);
  const item = { id: 'it_1', layerId: 'l', visibility: { mode: 'admin' } };
  const layer = { id: 'l', isPublic: true };
  assert.match(placeWarnings({ vis: pub, itemId: 'it_1', item, layer, profiles, factions })[0], /gören 2 taraf bağlı öğeyi/);
  // cizim yollari ayni yardimcidan gecer
  for (const [rel, re] of [
    ['public/js/panels/layers.js', /nParties\(viewerParties\(who, store\.raw\.factions\)\.length\)/],
    ['public/js/panels/layers.js', /const n = viewerParties\(who, store\.raw\.factions\)\.length;[\s\S]{0,200}Bu katmanı \{n\} taraf görecek/],
    ['public/js/panels/layers.js', /panelNeedsRender\(d\) \|\| was !== linkSig/],
    ['public/js/panels/updates.js', /const customCount = \(v\) => viewerParties\(/],
    ['public/js/panels/updates-reads.js', /readSummaryText\(partyReads\(sum\.rows, store\.raw\.factions\)\)/],
    ['public/js/panels/prepared.js', /shortVis\(v, profiles, store\.raw\.factions\)/],
    ['public/js/panels/prepared.js', /audienceText\(target, profiles, s\.groups, s\.factions\)/],
    ['public/js/panels/inspector.js', /partyNames\(viewers, participants, store\.raw\.factions\)\.slice\(0, 8\)/],
    ['public/js/countries-splitmerge.js', /göremeyen \{n\} giriş birleşik sınırı görecek/],
  ]) assert.match(read(rel), re, rel);
});

test('hesap sozcugu: taraflarin kaydi "giriş" (sign-in), Kriz Masasinin kaydi "hesap"; gorunen metinde "profil" yok', () => {
  // event-limit: yalniz sunucu gunlugu, yanindaki p_... kimligiyle teknik kayittir (masa ve delege gormez)
  const skip = new Set(['server/event-limit.js', 'shared/photometa.js']);
  const bad = [];
  for (const rel of SOURCES) {
    if (skip.has(rel)) continue;
    for (const p of textParts(read(rel))) {
      if (/(?<![\p{L}])profil(?!e)|(?<![\p{L}/#.-])profiles?(?=[ ,.']|$)/iu.test(p.text) && /\s/.test(p.text)) bad.push(`${rel}:${p.line} ${p.text}`);
      else if (/taraf hesab|party accounts?\b|grubuna taraf|Profil /i.test(p.text)) bad.push(`${rel}:${p.line} ${p.text}`);
    }
  }
  assert.deepEqual(bad, []);
  const userDocs = ['README.md', 'docs/tr/KILAVUZ.md', 'docs/en/MANUAL.md', 'docs/YAYIN.md'];
  if (fs.existsSync(path.join(ROOT, 'BENİ OKU.txt'))) userDocs.push('BENİ OKU.txt');
  for (const rel of userDocs) assert.doesNotMatch(read(rel), /taraf hesab|party accounts?\b|party's account/i, rel);
  // bir girisi silmek tarafi silmek degildir: ordu kalir, metin bunu soyler (pencere panels/party-delete.js, v24 K3a)
  const text = textOf('public/js/panels/party-delete.js');
  assert.match(text, /girişi silinsin mi\?/);
  assert.match(text, /Tarafın son girişi: kart ve ordusu kalır/);
  assert.match(text, /The last sign-in of the party: the card and its army stay/);
  assert.doesNotMatch(textOf('public/js/panels/profiles.js'), /tarafı silinsin mi/);
});
