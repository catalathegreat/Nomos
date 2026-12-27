// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 C (kronoloji) gizlilik testleri: GERCEK sunucu, gercek delege,
// gozlemci ve Kriz Masasi jetonlari ve soketleri. Zararsiz bir masa oyununun bulten ve tur kayitlari. Sinananlar:
// yetki (403 her kimlikte ayni, jetonsuz 401, 400), herkese acik dosyada yasak degerlerin hicbiri yok (SPEC 5 sonu,
// U-13), bulten kimlikleri PUBLIC_VIEWER tam durumu ve gercek bir delege soketiyle ayni kume, K-7 (tur dosyasi hic
// okunmaz, casus), yan etki yok (soket iletisi, rev, gunluk, disk), yanit basliklari.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withServer, setupCommittee, embedded, W } from '../yardimcilar/v17-kronoloji-ortak.js';
import { bariyer } from '../yardimcilar/bekle.js';

const { filterStateFor } = await import('../../shared/visibility.js');
const { PUBLIC_VIEWER } = await import('../../shared/public-viewer.js');
const { buildFullState } = await import('../../server/realtime.js');

const FORBIDDEN_403 = { error: 'Kronolojiyi yalnız bu komitenin Kriz Masası indirebilir', errorEn: 'Only the Crisis Staff of this committee can download the chronicle' };
const ids = (html) => [...html.matchAll(/<article class="bulletin" id="b-([a-z0-9_]+)"/g)].map((m) => m[1]).sort();

function listFiles(dir) {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (!/\.tmp$/.test(e.name)) out.push(p); } }; // suren kaydin gecici dosyasi sayilmaz
  walk(dir);
  return out.sort();
}

test('yetki: delege ve gozlemci her kimlikte ve her kipte ayni 403; jetonsuz 401; baska komitenin Kriz Masasi 403; gecersiz secenek 400', async () => {
  await withServer({}, async (api) => {
    const { created, sid, tD1, tO } = await setupCommittee(api);
    const other = (await api.http('POST', '/api/sessions', { name: 'Öteki', adminUsername: 'oteki', adminPassword: 'baska-sifre-17c' })).data;
    for (const tok of [tD1, tO]) {
      for (const q of ['scope=public', 'scope=all', 'scope=yanlis', '']) {
        for (const id of [sid, other.sessionId, 's_yokboyle1']) {
          const r = await api.chronicle(id, tok, q);
          assert.equal(r.status, 403, `${q} ${id}`);
          assert.deepEqual(r.data, FORBIDDEN_403);
        }
      }
    }
    const r2 = await api.chronicle(sid, other.token, 'scope=public');
    assert.equal(r2.status, 403);
    assert.deepEqual(r2.data, FORBIDDEN_403);
    const none = await api.chronicle(sid, null, 'scope=public');
    assert.equal(none.status, 401);
    assert.deepEqual(none.data, { error: 'Giriş gerekli', errorEn: 'Sign-in required' });
    const bad = await api.chronicle(sid, 'sahte-jeton', 'scope=all');
    assert.equal(bad.status, 401);
    for (const q of ['', 'scope=hepsi', 'scope=all&media=2', 'scope=public&scope=all']) {
      const r = await api.chronicle(sid, created.token, q);
      assert.equal(r.status, 400, q);
      assert.deepEqual(r.data, { error: 'Geçersiz kronoloji seçeneği', errorEn: 'Invalid chronicle option' });
    }
  });
});

test('herkese acik dosya: yasak degerlerin hicbiri yok; bulten kimlikleri PUBLIC_VIEWER ve gercek delege soketiyle ayni; tur dosyasi okunmaz (K-7); yan etki yok', async () => {
  await withServer({}, async (api) => {
    const ctx = await setupCommittee(api);
    const { created, sid, A, s, tD2 } = ctx;
    const D2 = await api.connect(tD2); // custom listesinde olmayan delege
    const D1 = await api.connect(ctx.tD1);
    await bariyer(D2); await bariyer(D1);
    const before = { rev: s.rev, log: s.log.length, d1: D1.msgs.length, d2: D2.msgs.length, files: listFiles(api.dataDir) };
    // K-7 casusu: tur okuyucusu (db.snapshots.read) herkese acik kipte hic cagrilmamali
    const realRead = api.srv.db.snapshots.read;
    let reads = 0;
    api.srv.db.snapshots.read = (...a) => { reads++; return realRead(...a); };
    const r = await api.chronicle(sid, created.token, 'scope=public&media=1&lang=tr&tz=Europe/Istanbul');
    assert.equal(r.status, 200);
    assert.equal(reads, 0, 'herkese acik kipte tur dosyasi okunmaz');
    const html = r.text;
    assert.ok(html.trimEnd().endsWith('</html>'));
    // yasak degerler
    const hiddenB64 = fs.readFileSync(path.join(api.dataDir, 'media', sid, ctx.hid.id)).toString('base64').slice(0, 64);
    const forbidden = [W.adminText, W.customText, W.hiddenItem, ctx.hidItem.id, W.round, W.roundEn, W.factionA, W.factionB,
      'Deneme Simülasyonu', W.prepared, W.view, W.group, W.d1, 'İsrail Heyeti', 'lubnan', 'masa', created.code, sid, 'gizli-gorsel.png',
      hiddenB64, s.intelSalt, 'Tahmini sivil kayıp', 'Kesin zafer', 'Bilanço', 'Kriz turu', 'Gizli katman', ctx.round.id, ctx.bAdmin.id, ctx.bCustom.id,
      `"rev"`, 'Görünürlük:', 'class="badge">Sadece'];
    for (const bad of forbidden) assert.equal(html.includes(bad), false, `herkese acik dosyada: ${bad}`);
    // gunluk satiri: Kriz Masasinin gunlugundeki her baslik (gizli oge adi dahil) yok; acik oge adi yalniz bagli bultende
    for (const line of s.log) if (line.title && line.title.includes('Gizli')) assert.equal(html.includes(line.title), false, line.title);
    for (const ok of [W.pubText, W.pubLinkedHidden, W.pubLinkedPublic, W.pinnedText, W.committee, '14/03/2031', `Bağlı öğe: <span dir="auto">${W.publicItem}`]) {
      assert.ok(html.includes(ok), `dosyada olmali: ${ok}`);
    }
    // gizli ogeye bagli bultenin bagi basilmaz
    const hidCard = html.slice(html.indexOf(`id="b-${ctx.bHidLink.id}"`), html.indexOf('</article>', html.indexOf(`id="b-${ctx.bHidLink.id}"`)));
    assert.equal(hidCard.includes('Bağlı öğe'), false);
    // acik bultenin gorseli var (GPS'siz)
    const imgs = embedded(html);
    assert.equal(imgs.length, 1);
    assert.equal(imgs[0].bytes.includes(Buffer.from('GPS')), false);
    // kimlik esitligi: PUBLIC_VIEWER tam durumu ve gercek delege soketi
    const want = filterStateFor(buildFullState(s), PUBLIC_VIEWER).bulletins.map((b) => b.id).sort();
    assert.deepEqual(ids(html), want);
    assert.deepEqual(ids(html), [ctx.bPub.id, ctx.bHidLink.id, ctx.bPubLink.id, ctx.bPinned.id].sort());
    assert.deepEqual(ids(html), D2.state().bulletins.map((b) => b.id).sort(), 'custom disindaki delegenin gordugu kume');
    // yan etki yok
    await bariyer(D2); await bariyer(D1);
    assert.equal(s.rev, before.rev);
    assert.equal(s.log.length, before.log);
    assert.equal(D1.msgs.length, before.d1 + 0);
    assert.equal(D2.msgs.length, before.d2 + 0);
    assert.deepEqual(listFiles(api.dataDir), before.files, 'diskte yeni dosya yok');
    // basliklar
    assert.equal(r.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.match(r.headers.get('content-disposition'), /^attachment; filename="kronoloji-komitesi-kronoloji-herkese-acik-\d{8}-\d{4}\.html"/);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.match(r.headers.get('content-security-policy'), /sandbox/);
    assert.match(r.headers.get('content-security-policy'), /default-src 'none'/);
    api.srv.db.snapshots.read = realRead;
    // arsiv kipi tur dosyasini okur (casus calisiyor)
    api.srv.db.snapshots.read = (...a) => { reads++; return realRead(...a); };
    const arch = await api.chronicle(sid, created.token, 'scope=all');
    assert.equal(arch.status, 200);
    assert.ok(reads >= 1, 'arsiv kipinde tur okunur');
    assert.ok(arch.text.includes(W.adminText) && arch.text.includes(W.round));
    assert.equal(arch.text.includes(created.code), false, 'arsivde de katilim kodu yok (U-13)');
    assert.equal(arch.text.includes(sid), false, 'arsivde de komite kimligi yok (U-13)');
    assert.match(arch.headers.get('content-disposition'), /kriz-masasi-arsivi-gizli-icerik-var/);
    void A;
  });
});

test('gozlemci ve delege menuden bagimsiz olarak gizli gorseli de alamaz: herkese acik dosya delegenin kendi gorselleriyle sinirli', async () => {
  await withServer({}, async (api) => {
    const ctx = await setupCommittee(api);
    // gizli bultenin gorselini delege dogrudan alamaz (mevcut kural) ve kronolojide de yok
    const res = await globalThis.fetch(`${api.base}/api/sessions/${ctx.sid}/media/${ctx.hid.id}`, { headers: { Authorization: `Bearer ${ctx.tD1}` } });
    await res.arrayBuffer();
    assert.equal(res.status, 404);
    const r = await api.chronicle(ctx.sid, ctx.created.token, 'scope=public');
    const hidden = fs.readFileSync(path.join(api.dataDir, 'media', ctx.sid, ctx.hid.id));
    for (const img of embedded(r.text)) assert.equal(img.bytes.equals(hidden), false);
  });
});
