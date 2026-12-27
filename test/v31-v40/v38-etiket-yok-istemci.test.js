// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi testi). v38: "renk etiketi" kavrami arayuzden tamamen kalkti.
// Renk yalniz tarafin kimligidir; kullaniciya renk degil taraf sorulur. Veri modeli (state.palette, paletteId, palette:* islemleri,
// faction.tagId) ve sunucu degismez; eski bir etikete bagli oge haritada ayni renkte cizilir (resolveColors). Bu test istemci kaynagini
// sinar: public/js altindaki hicbir gorunur dizgide (yorumlar haric) "renk etiket" / "color tag" yok; panel kaydinda palette yok;
// renk secicide etiket satiri ve "Etiketten ayir" yok; katman ve coklu secim menulerinde etikete baglama yok. Sahte DOM'da renk
// secici: etikete bagli eski spec rengini gosterir, herhangi bir renk secilince paletteId '' olur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { dom, modalBox, setWorld, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const ROOT = new URL('../../', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const ROOT_DIR = fileURLToPath(ROOT);
const JS_DIR = fileURLToPath(new URL('public/js/', ROOT));

function jsFiles(dir0) {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.js')) out.push(p);
    }
  };
  walk(dir0);
  return out;
}

// Kaba ama yeterli JS tarayicisi: yorumlari atlar, dizgi sabitlerinin (tek, cift tirnak, sablon) icerigini doner. Duzenli ifade
// sabitleri onceki anlamli karaktere gore taninir. Sablonun ${...} kismi kod olarak taranir.
function stringLiterals(src) {
  const out = [];
  let i = 0;
  let prev = '';
  const stack = []; // sablon icindeki ${ derinligi
  let braces = 0;
  const n = src.length;
  function readTemplate() {
    let buf = '';
    while (i < n) {
      const c = src[i];
      if (c === '\\') { buf += src.slice(i, i + 2); i += 2; continue; }
      if (c === '`') { i++; out.push(buf); return; }
      if (c === '$' && src[i + 1] === '{') { out.push(buf); buf = ''; i += 2; stack.push(braces); braces = 0; return; }
      buf += c; i++;
    }
    out.push(buf);
  }
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') { const e = src.indexOf('\n', i); i = e < 0 ? n : e; continue; }
    if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
    if (c === '\'' || c === '"') {
      let j = i + 1;
      let buf = '';
      while (j < n && src[j] !== c && src[j] !== '\n') { if (src[j] === '\\') { buf += src.slice(j, j + 2); j += 2; } else buf += src[j++]; }
      out.push(buf);
      i = j + 1; prev = 'x'; continue;
    }
    if (c === '`') { i++; readTemplate(); prev = 'x'; continue; }
    if (c === '{') { braces++; i++; prev = c; continue; }
    if (c === '}') {
      if (stack.length && braces === 0) { braces = stack.pop(); i++; readTemplate(); prev = 'x'; continue; }
      braces--; i++; prev = c; continue;
    }
    if (c === '/') {
      if (!prev || '(,=:[!&|?{};+-*%<>~^'.includes(prev) || /\b(return|typeof|case|in|of|delete|void|new|throw)$/.test(src.slice(Math.max(0, i - 8), i).trimEnd())) {
        let j = i + 1;
        let cls = false;
        while (j < n && src[j] !== '\n') {
          if (src[j] === '\\') { j += 2; continue; }
          if (src[j] === '[') cls = true;
          else if (src[j] === ']') cls = false;
          else if (src[j] === '/' && !cls) break;
          j++;
        }
        i = j + 1; prev = 'x'; continue;
      }
    }
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return out;
}

const BANNED = /renk etiket|color tag|etiketten ayır|unlink tag|etikete bağla|link to a color/i;

test('tarayici kendisi: yorum atlanir, dizgi ve sablon icerigi doner', () => {
  const s = stringLiterals("// renk etiketi yorumu\nconst a = t('Taraf', 'Party'); /* color tag */ const r = /a'b/; const b = `x${t('renk', 'color')}y`;");
  assert.deepEqual(s.filter(Boolean), ['Taraf', 'Party', 'x', 'renk', 'color', 'y']);
});

test('public/js altinda hicbir gorunur dizgide "renk etiketi" / "color tag" yok (yorumlar haric)', () => {
  const hits = [];
  for (const file of jsFiles(JS_DIR)) {
    const src = fs.readFileSync(file, 'utf8');
    for (const s of stringLiterals(src)) if (BANNED.test(s)) hits.push(`${path.relative(ROOT_DIR, file)}: ${s.slice(0, 90)}`);
  }
  assert.deepEqual(hits, []);
});

test('panel kaydinda palette yok; palette.js silindi; Harita sekmesinde #panel-palette ve openColors yonlendirmesi yok', () => {
  const panels = read('public/js/main-panels.js');
  assert.doesNotMatch(panels, /key: 'palette'/);
  assert.doesNotMatch(panels, /panels\/palette\.js/);
  assert.ok(!fs.existsSync(new URL('public/js/panels/palette.js', ROOT)), 'palette.js kaldirildi');
  const app = read('public/js/main-app.js');
  assert.doesNotMatch(app, /panel-palette/);
  assert.doesNotMatch(app, /openColors/);
  assert.doesNotMatch(app, /key === 'palette'/);
  for (const css of ['public/css/sections.css', 'public/css/shell.css', 'public/css/base.css']) {
    assert.doesNotMatch(read(css), /#panel-palette|\.pal-card|\.pal-editor|\.pal-pick/, css);
  }
});

test('renk secicide etiket satiri, "Etiketten ayir" dugmesi ve etiket secme yolu yok', () => {
  const cp = read('public/js/colorpicker.js');
  assert.doesNotMatch(cp, /zm-cf-chip|zm-cf-tags|zm-cf-detach|choosePalette|renderLabels|editingTag/);
  const css = read('public/css/icons-io.css');
  assert.doesNotMatch(css, /zm-cf-chip|zm-cf-tags|zm-cf-detach/);
});

test('katman menusunde ve coklu secimde etikete baglama yok; toplu menude yalniz Taraf', () => {
  const layers = read('public/js/panels/layers.js');
  assert.doesNotMatch(layers, /linkLayerToPalette|pal-pick|openLeftTab', 'palette'/);
  const ms = read('public/js/panels/multisel-panel.js');
  assert.doesNotMatch(ms, /paletteRows|paletteId/);
  const menu = ms.slice(ms.indexOf('function partyMenu('), ms.indexOf('function layerMenu('));
  assert.doesNotMatch(menu, /more:/, 'Taraf menusunde Gelismis alt grubu yok');
});

test('etikete bagli eski spec: secici rengi gosterir, etiket adi yazmaz; renk secilince paletteId bos olur', async () => {
  const CP = await import('../../public/js/colorpicker.js');
  setWorld({ palette: [{ id: 'c_eskimavi01', name: 'Eski Mavi', nameEn: 'Old Blue', color: '#2563eb', color2: '', pattern: 'solid', fg: '', public: true }] });
  const seen = [];
  const field = CP.colorField({ paletteId: 'c_eskimavi01', color: '#000000' }, (s) => seen.push(s), { kind: 'icon' });
  dom.body.append(field);
  await wait(10);
  assert.equal(field.querySelectorAll('.zm-cf-chip').length, 0, 'etiket cipi yok');
  assert.doesNotMatch(field.textContent, /Eski Mavi|etiket/i, 'etiket adi ya da kavrami gorunmez');
  assert.match(field.querySelector('.zm-cf-preview').innerHTML, /#2563eb/i, 'onizleme etiketin rengini gosterir');
  const sw = field.querySelectorAll('.zm-cf-sw').find((b) => b.dataset.target === 'main' && b.dataset.hex !== '#2563eb');
  fire(sw, 'click');
  assert.equal(seen.at(-1).paletteId, '', 'secilen renk etiketten ayirir');
  assert.equal(seen.at(-1).color, sw.dataset.hex);
  // dugme metni de etiket adini yazmaz
  const btn = CP.colorButton({ paletteId: 'c_eskimavi01' }, () => {}, { kind: 'icon' });
  assert.doesNotMatch(btn.el.textContent + (btn.el.title || ''), /Eski Mavi/);
  field.remove();
});

// Bagimsiz inceleme (v38): ikon secicinin onizleme yazisi etikete bagli eski ikonda etiketin adini yaziyordu (icons.js refresh)
test('ikon secici: etikete bagli eski ikonun onizleme yazisinda etiket adi yok, renk etiketin rengi', async () => {
  const I = await import('../../public/js/icons.js');
  // sahte DOM'da belge parcasi yok: ikon izgarasi parcayla eklenir (v37-taraf-ikon ile ayni ara katman, test sonunda geri alinir)
  const fragAppend = FakeEl.prototype.append;
  const hadFrag = document.createDocumentFragment;
  FakeEl.prototype.append = function append(...nodes) { return fragAppend.apply(this, nodes.flatMap((n) => (n && n.isFrag ? [...n.childNodes] : [n]))); };
  document.createDocumentFragment = () => { const f = new FakeEl('div'); f.isFrag = true; return f; };
  try {
    setWorld({ palette: [{ id: 'c_eskimavi01', name: 'Eski Mavi', nameEn: 'Old Blue', color: '#2563eb', color2: '', pattern: 'solid', fg: '', public: true }] });
    // Kriz Masasinin panelden "Degistir" yolu: secenek yok (party-place.js changePicker undefined)
    const pr = I.openIconPicker({ key: 'zm:armor', paletteId: 'c_eskimavi01', color: '#000000' });
    await wait(10);
    const box = modalBox();
    const label = box.querySelector('.zm-pick-preview-label');
    assert.ok(label, 'onizleme yazisi var');
    assert.doesNotMatch(label.textContent + (label.title || ''), /Eski Mavi|Old Blue/, 'etiket adi yazmaz');
    assert.match(box.querySelector('.zm-pick-preview-icon').innerHTML, /#2563eb/i, 'ikon etiketin cozulmus renginde');
    const cancel = box.querySelectorAll('.modal-foot button').find((b) => /Vazgeç|Cancel/.test(b.textContent));
    fire(cancel, 'click');
    assert.equal(await pr, null);
  } finally {
    FakeEl.prototype.append = fragAppend;
    document.createDocumentFragment = hadFrag;
  }
});
