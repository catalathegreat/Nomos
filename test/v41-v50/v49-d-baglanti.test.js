// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol D, D-11: bultendeki internet adresi dokunulabilir; metin
// HTML diye yorumlanmaz, yalniz http ve https, sondaki noktalama adrese girmez.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../yardimcilar/v25-komutanlik-ortak.js'; // sahte DOM ve /shared/ yolu
const { linkNodes, linkParts } = await import('../../public/js/linktext.js');

const links = (s) => linkParts(s).filter((p) => p.href).map((p) => p.text);
const whole = (s) => linkParts(s).map((p) => p.text).join('');

test('adres bulunur, metin aynen kalir', () => {
  const s = 'Ayrıntı: https://example.org/a?b=1&c=2#d ve\nhttp://tr.example.org\nson';
  assert.deepEqual(links(s), ['https://example.org/a?b=1&c=2#d', 'http://tr.example.org']);
  for (const x of [s, '', 'adres yok', 'https://', 'https:// a', null]) assert.equal(whole(x), String(x ?? ''));
  assert.deepEqual(links('HTTPS://Example.org/Yol'), ['HTTPS://Example.org/Yol']);
});

test('sondaki noktalama ve kapanan ayrac adrese girmez; adresin kendi ayraci kalir', () => {
  for (const [s, want] of [['(https://a.org/x).', 'https://a.org/x'], ['https://a.org/x, sonra', 'https://a.org/x'], ['https://a.org/x?!…', 'https://a.org/x'],
    ['"https://a.org/x"', 'https://a.org/x'], ['«https://a.org/x»;', 'https://a.org/x'], ['https://a.org/Ankara_(il).', 'https://a.org/Ankara_(il)'], ['[https://a.org/x/]', 'https://a.org/x/']]) {
    assert.deepEqual(links(s), [want], s);
    assert.equal(whole(s), s);
  }
});

test('XSS: baska sema, HTML, olay niteligi ve yaniltici adres baglanti olmaz; isaretleme metin kalir', () => {
  for (const s of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:x', 'file:///c:/x', 'ftp://a.org', 'xhttps://a.org', '//a.org', 'www.a.org',
    'https://banka.example@kotu.example/', 'https://u:p@kotu.example/', 'https://[', 'javascript:https']) assert.deepEqual(links(s), [], s);
  assert.deepEqual(links('https://a.org/"onmouseover="alert(1)'), ['https://a.org/']);
  assert.deepEqual(links('https://a.org/<img src=x onerror=alert(1)>'), ['https://a.org/']);
  assert.deepEqual(links('https://a.org/\u202egnp.exe'), ['https://a.org/'], 'yon degistiren karakter adresi uzatmaz');
  const evil = '<img src=x onerror=alert(1)> https://a.org/<b>x</b>';
  const nodes = linkNodes(evil);
  const a = nodes.filter((n) => typeof n !== 'string');
  assert.equal(a.length, 1);
  assert.equal(a[0].tagName, 'A');
  assert.deepEqual([a[0].getAttribute('href'), a[0].getAttribute('target'), a[0].getAttribute('rel')], ['https://a.org/', '_blank', 'noopener noreferrer']);
  assert.equal(nodes.map((n) => (typeof n === 'string' ? n : n.textContent)).join(''), evil);
});

test('uzun metinde sure dogrusal kalir', () => {
  const t0 = performance.now();
  linkParts(`https://a.org/${')'.repeat(4000)} ${'https://a.org/x). '.repeat(250)}`);
  assert.ok(performance.now() - t0 < 300);
});
