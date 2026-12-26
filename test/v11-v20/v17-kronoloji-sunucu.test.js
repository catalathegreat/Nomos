// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 C (kronoloji) sunucu testleri, GERCEK sunucu ve istekler.
// Zararsiz bir masa oyununun kayitlari. Sinananlar: arsiv icerigi (uyari, rozet, tur adi ve oyun tarihi, otomatik tur,
// uygulanmis catisma ozeti, bilanco tallyReports ile ayni), gorseller (GPS ayiklanir, yon sinifi, kucuk gorunum once,
// media=0, silinmis dosya, toplam tavan), sinirlar (503, 429, sure asimi ve istemci kopmasi yuvayi birakir, uretim
// hatasi), eski kayit ve bos komite, tz ve lang, 500 bultenli komitede sure ve boyut.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kosulBekle } from '../yardimcilar/bekle.js';
import { withServer, setupCommittee, embedded, png, fixture, W } from '../yardimcilar/v17-kronoloji-ortak.js';

const { tallyReports } = await import('../../shared/casualty.js');
const { stripMetadata } = await import('../../shared/photometa.js');
const R = await import('../../server/chronicle-render.js');

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
async function safeChronicle(api, ...a) {
  try { return await api.chronicle(...a); } catch (e) { return { status: 'kesildi', error: e }; }
}

test('arsiv: basta uyari, rozetler, tur adi ve oyun tarihi, uygulanmis catisma ozeti, bilanco tallyReports ile ayni', async () => {
  await withServer({}, async (api) => {
    const ctx = await setupCommittee(api);
    const { created, sid, s } = ctx;
    // otomatik tur basligi (Geri yukleme oncesi), dosyasi yok: tarihsiz basilir
    s.snapshots.push({ id: 'sn_otomat1', name: 'Geri yükleme öncesi', nameEn: 'Before restore', createdAt: Date.now() - 100, auto: true, itemCount: 1, bytes: 5 });
    const r = await api.chronicle(sid, created.token, 'scope=all&lang=tr&tz=UTC');
    assert.equal(r.status, 200);
    const html = r.text;
    const body = html.slice(html.indexOf('<body>'));
    assert.ok(body.startsWith('<body>\n<p class="warn" role="note">Kriz Masası arşivi: gizli içerik var</p>'), 'govdenin basinda uyari');
    assert.match(html, /<title>\[Kriz Masası arşivi: gizli içerik var\] Kronoloji Komitesi: kronoloji<\/title>/);
    assert.ok(html.includes('Görünürlük: Herkese açık') && html.includes('Görünürlük: Sadece Kriz Masası'));
    assert.ok(html.includes(`Görünürlük: Seçili taraflar: <span dir="auto">${W.d1}</span>`));
    assert.ok(html.includes(`Kayıt noktası alındı: <span dir="auto">${W.round}</span>`));
    const roundCard = html.slice(html.indexOf(`id="r-${ctx.round.id}"`), html.indexOf('</article>', html.indexOf(`id="r-${ctx.round.id}"`)));
    assert.ok(roundCard.includes('Oyun tarihi: 14/03/2031'), roundCard);
    const auto = html.slice(html.indexOf('id="r-sn_otomat1"'), html.indexOf('</article>', html.indexOf('id="r-sn_otomat1"')));
    assert.ok(auto.includes('Geri yükleme öncesi otomatik kayıt'));
    assert.equal(auto.includes('Oyun tarihi'), false, 'icerigi olmayan tur tarihsiz');
    assert.ok(html.includes(`Çatışma: <span dir="auto">${W.factionA} × ${W.factionB}</span>`));
    assert.ok(html.includes('Sonuç: Kesin zafer · Oyun tarihi: 12/03/2031 · Tahmini sivil kayıp: 37'));
    assert.equal(html.includes('Deneme Simülasyonu'), false, 'uygulanmamis rapor yok');
    const t = tallyReports(s.battles, { factions: s.factions, itemFactions: new Map(s.items.map((it) => [it.id, it.factionId])), locale: 'tr' });
    assert.equal(t.counted, 1);
    const tallyHtml = html.slice(html.indexOf('<section id="bilanco">'));
    assert.equal(tallyHtml, R.renderTally(t, { lang: 'tr' }) + R.renderFoot({ lang: 'tr' }), 'bilanco ayni hesap');
    assert.ok(tallyHtml.includes('<td>40</td>'));
    // sira: tur isareti bultenlerden once (tur kurulumda bultenlerden once kaydedildi)
    assert.ok(html.indexOf(`id="r-${ctx.round.id}"`) < html.indexOf(`id="b-${ctx.bPub.id}"`));
    // sabit bulten icindekilerde
    assert.ok(html.includes(`<a href="#b-${ctx.bPinned.id}">`));
    // EN basliklar, kullanici icerigi ayni
    const en = await api.chronicle(sid, created.token, 'scope=all&lang=en&tz=Yok/Boyle');
    assert.equal(en.status, 200, 'gecersiz tz 400 degil');
    assert.ok(en.text.includes('Crisis Staff archive: contains hidden content') && en.text.includes('Visibility: Crisis Staff only'));
    assert.ok(en.text.includes(`Save point taken: <span dir="auto">${W.roundEn}</span>`));
    assert.ok(en.text.includes('Outcome: Decisive victory'));
    assert.ok(en.text.includes(W.adminText), 'bulten metni cevrilmez');
    assert.match(en.headers.get('content-disposition'), /chronicle-crisis-staff-archive-hidden-content/);
  });
});

test('gorseller: GPSli JPEG ayiklanmis ve yon sinifli; kucuk gorunum varsa o; media=0; silinmis dosya notu; toplam tavan', async () => {
  // tavan: ayiklanmis ilk JPEG'in base64 boyu + 10 bayt; sonraki gorsel sigmaz
  const capBytes = Buffer.from(stripMetadata(fixture('foto-yon6.jpg')).bytes).toString('base64').length + 10;
  await withServer({ limits: { chronicleMediaBytes: capBytes } }, async (api) => {
    const ctx = await setupCommittee(api);
    const { created, sid, A } = ctx;
    // kucuk gorunumlu buyuk PNG: orijinal 64x64, kucuk gorunum 8x6
    const big = png(5, 64, 64);
    const up = await api.upload(sid, created.token, big, { name: 'buyuk.png', size: '64,64' });
    assert.equal(up.status, 201);
    const pv = await api.upload(sid, created.token, png(6), { name: 'buyuk.png', of: up.data.media.id });
    assert.ok([200, 201].includes(pv.status), JSON.stringify(pv.data));
    const bPrev = (await A.opOk('bulletin:add', { text: 'Küçük görünümlü', visibility: { mode: 'public' }, media: [up.data.media.id] })).bulletin;
    const r = await api.chronicle(sid, created.token, 'scope=public');
    const card = (id) => r.text.slice(r.text.indexOf(`id="b-${id}"`), r.text.indexOf('</article>', r.text.indexOf(`id="b-${id}"`)));
    const first = card(ctx.bPub.id);
    assert.match(first, /<img src="data:image\/jpeg;base64,[^"]+" alt="Bülten görseli 1\/1: dik-foto\.jpg" class="zm-o6"/);
    const jpg = embedded(first)[0].bytes;
    for (const bad of ['GPS', 'NomosCam', 'Istanbul']) assert.equal(jpg.includes(Buffer.from(bad)), false, bad);
    assert.equal(stripMetadata(jpg).changed, false, 'gomulu JPEG temiz');
    // ilk JPEG sigar, sonraki gorsel tavan notu alir
    assert.ok(card(bPrev.id).includes('dosya boyutu tavanı'), 'tavan notu');
  });
  await withServer({}, async (api) => {
    const ctx = await setupCommittee(api);
    const { created, sid, A } = ctx;
    const big = png(5, 64, 64);
    const up = await api.upload(sid, created.token, big, { name: 'buyuk.png', size: '64,64' });
    const small = png(6);
    await api.upload(sid, created.token, small, { name: 'buyuk.png', of: up.data.media.id });
    const bPrev = (await A.opOk('bulletin:add', { text: 'Küçük görünümlü', visibility: { mode: 'public' }, media: [up.data.media.id] })).bulletin;
    const r = await api.chronicle(sid, created.token, 'scope=public');
    const at = r.text.indexOf(`id="b-${bPrev.id}"`);
    const img = embedded(r.text.slice(at, r.text.indexOf('</article>', at)))[0];
    assert.ok(img.bytes.equals(Buffer.from(stripMetadata(small).bytes)), 'kucuk gorunum gomuldu');
    // media=0
    const off = await api.chronicle(sid, created.token, 'scope=all&media=0');
    assert.equal(off.text.includes('data:image'), false);
    assert.ok(off.text.includes('Bu bültende 1 görsel var; dosyaya eklenmedi.'));
    // silinmis dosya: bulten duruyor, not basilir, uretim hata vermez
    await api.srv.db.media.remove(sid, [ctx.gps.id]);
    const gone = await api.chronicle(sid, created.token, 'scope=public');
    assert.equal(gone.status, 200);
    const g = gone.text.slice(gone.text.indexOf(`id="b-${ctx.bPub.id}"`), gone.text.indexOf('</article>', gone.text.indexOf(`id="b-${ctx.bPub.id}"`)));
    assert.ok(g.includes('Görsel bu dosyaya konmadı: dosya sunucuda yok.'));
    assert.ok(gone.text.trimEnd().endsWith('</html>'));
  });
});

test('sinirlar: ayni komitede ikinci istek 503 + Retry-After; genel yuva; saatlik 429; bitince yuva bos', async () => {
  await withServer({ limits: { chroniclePerHour: 3, chronicleParallel: 1 } }, async (api) => {
    const ctx = await setupCommittee(api);
    const { created, sid } = ctx;
    const other = (await api.http('POST', '/api/sessions', { name: 'Öteki', adminUsername: 'oteki', adminPassword: 'baska-sifre-17c' })).data;
    const media = api.srv.db.media;
    const realOpen = media.open;
    let gate;
    const opened = new Promise((r) => { gate = r; });
    let releaseGate;
    const hold = new Promise((r) => { releaseGate = r; });
    media.open = async (...a) => { gate(); await hold; return realOpen.apply(media, a); };
    const p1 = api.chronicle(sid, created.token, 'scope=public');
    await opened;
    const busy = await api.chronicle(sid, created.token, 'scope=public');
    assert.equal(busy.status, 503);
    assert.equal(busy.headers.get('retry-after'), '10');
    assert.deepEqual(busy.data, { error: 'Bu komitenin kronolojisi şu anda hazırlanıyor. Bitince yeniden deneyin.', errorEn: "This committee's chronicle is being prepared right now. Try again when it finishes." });
    const glob = await api.chronicle(other.sessionId, other.token, 'scope=public');
    assert.equal(glob.status, 503);
    assert.equal(glob.data.errorEn, 'The server is preparing other chronicles. Try again shortly.');
    releaseGate();
    media.open = realOpen;
    assert.equal((await p1).status, 200);
    assert.equal((await api.chronicle(sid, created.token, 'scope=public')).status, 200);
    assert.equal((await api.chronicle(sid, created.token, 'scope=public')).status, 200);
    const lim = await api.chronicle(sid, created.token, 'scope=public');
    assert.equal(lim.status, 429);
    assert.ok(Number(lim.headers.get('retry-after')) > 0);
    assert.match(lim.data.error, /^Kronoloji çok sık istendi\. \d+ dakika sonra yeniden deneyin\.$/);
    // 503 ve 403 saatlik hakki yemez: oteki komite hala alir
    assert.equal((await api.chronicle(other.sessionId, other.token, 'scope=public')).status, 200);
  });
});

// SPEC-v47 D6: 150 ms'lik sinir bu sunucunun BUTUN isteklerine uygulanir; yuvanin bos oldugunu gosteren istek de makine yogunken 150 ms'yi
// asip "terminated" ile kesiliyordu (48 es zamanli kosunun yarisi). Yuva dolu olsaydi yanit hemen 503 olurdu: yalniz ona bakilir. Kopma ve
// uretim hatasi varsayilan surede, ayri sunucuda sinanir.
test('sure asimi: yanit kesilir, </html> yok, yuva birakilir', async () => {
  await withServer({ limits: { chronicleMaxMs: 150 } }, async (api) => {
    const ctx = await setupCommittee(api);
    const { created, sid } = ctx;
    const media = api.srv.db.media;
    const realOpen = media.open;
    // sure asimi: gorsel acilisi yavas
    media.open = async (...a) => { await wait(400); return realOpen.apply(media, a); };
    const cut = await safeChronicle(api, sid, created.token, 'scope=public');
    assert.ok(cut.status === 'kesildi' || !cut.text.trimEnd().endsWith('</html>'), 'yarim dosya bitis isareti tasimaz');
    media.open = realOpen;
    assert.notEqual((await safeChronicle(api, sid, created.token, 'scope=public')).status, 503, 'yuva birakildi');
  });
});

test('istemci kopmasi ve uretim hatasi: yanit kesilir, </html> yok, yuva birakilir', async () => {
  await withServer({}, async (api) => {
    const ctx = await setupCommittee(api);
    const { created, sid } = ctx;
    const media = api.srv.db.media;
    const realOpen = media.open;
    const freed = (ne) => kosulBekle(async () => (await api.chronicle(sid, created.token, 'scope=public')).status === 200, { ms: 10000, aralik: 50, ne });
    // istemci kopmasi
    media.open = async (...a) => { await wait(100); return realOpen.apply(media, a); };
    const ac = new AbortController();
    const res = await globalThis.fetch(`${api.base}/api/sessions/${sid}/chronicle?scope=all`, { headers: { Authorization: `Bearer ${created.token}` }, signal: ac.signal });
    assert.equal(res.status, 200);
    ac.abort();
    media.open = realOpen;
    await freed('kopmadan sonra yuva bos');
    // uretim hatasi (gorsel okuyucusu hata atar)
    media.open = async () => { throw new Error('deneme hatasi'); };
    const errLog = console.error;
    console.error = () => {};
    const broken = await safeChronicle(api, sid, created.token, 'scope=public');
    console.error = errLog;
    assert.ok(broken.status === 'kesildi' || !broken.text.trimEnd().endsWith('</html>'));
    media.open = realOpen;
    await freed('hatadan sonra yuva bos');
  });
});

test('eski kayit ve bos komite: alanlari olmayan oturum ve eski bicimli tur (icerik baslikta) calisir', async () => {
  await withServer({}, async (api) => {
    const created = (await api.http('POST', '/api/sessions', { name: 'Boş', adminUsername: 'masa', adminPassword: 'gizli-sifre-17c' })).data;
    const empty = await api.chronicle(created.sessionId, created.token, 'scope=public');
    assert.equal(empty.status, 200);
    assert.ok(empty.text.includes('Henüz herkese açık bülten yok.'));
    const s = api.srv.db.get(created.sessionId);
    delete s.bulletins; delete s.battles; delete s.factions;
    s.snapshots = [{ id: 'sn_eskibc1', name: 'Eski tur', createdAt: 1000, itemCount: 0, data: { items: [], layers: [], gameDate: '2030-01-02' } }];
    const arch = await api.chronicle(created.sessionId, created.token, 'scope=all');
    assert.equal(arch.status, 200);
    assert.ok(arch.text.includes('Eski tur') && arch.text.includes('Oyun tarihi: 02/01/2030'));
    assert.ok(arch.text.includes('Uygulanmış çatışma yok.'));
    delete s.snapshots;
    const none = await api.chronicle(created.sessionId, created.token, 'scope=all&lang=en');
    assert.ok(none.text.includes('Nothing recorded yet'));
  });
});

test('olcum: 500 bultenli, 50 turlu, 2000 ogeli sentetik komitede sure ve dosya boyutu', async () => {
  await withServer({}, async (api) => {
    const created = (await api.http('POST', '/api/sessions', { name: 'Büyük', adminUsername: 'masa', adminPassword: 'gizli-sifre-17c' })).data;
    const s = api.srv.db.get(created.sessionId);
    const t0 = Date.now() - 500 * 60000;
    s.layers = [{ id: 'l_buyuk01', name: 'K', order: 0, visibility: { mode: 'public' } }];
    s.items = Array.from({ length: 2000 }, (_, i) => ({ id: `it_b${String(i).padStart(6, '0')}`, layerId: 'l_buyuk01', type: 'marker', title: `Öğe ${i}`,
      geometry: { type: 'Point', coordinates: [i % 90, i % 45] }, visibility: { mode: i % 3 ? 'inherit' : 'admin' } }));
    s.bulletins = Array.from({ length: 500 }, (_, i) => ({ id: `bn_b${String(i).padStart(6, '0')}`, text: `Bülten ${i} `.padEnd(1900, 'metin '), createdAt: t0 + i * 60000,
      updatedAt: t0 + i * 60000, visibility: { mode: i % 3 ? 'public' : 'admin' } }));
    s.snapshots = Array.from({ length: 50 }, (_, i) => ({ id: `sn_b${String(i).padStart(6, '0')}`, name: `Tur ${i}`, createdAt: t0 + i * 600000, itemCount: 2000,
      data: { items: [], gameDate: '2031-01-01' } }));
    for (const scope of ['public', 'all']) {
      const started = Date.now();
      const r = await api.chronicle(created.sessionId, created.token, `scope=${scope}`);
      const ms = Date.now() - started;
      assert.equal(r.status, 200);
      const bytes = Buffer.byteLength(r.text);
      console.log(`[olcum] kronoloji ${scope}: ${ms} ms, ${(bytes / 1024 / 1024).toFixed(2)} MB, ${(r.text.match(/<article class="bulletin"/g) || []).length} bulten`);
      assert.ok(ms < 20000, `${ms} ms`);
      assert.equal((r.text.match(/<article class="bulletin"/g) || []).length, scope === 'public' ? 333 : 500);
    }
  });
});
