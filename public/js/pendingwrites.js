// Bekleyen yazim kuyrugu (gece denetimi 9 Kas istemci Y1). Ozellikler panelindeki metin kutulari yazimi 500 ms
// bekletip gonderir. Baglanti yokken (op hic gitmedi) ya da yanit gelmezken (zaman asimi) yazim eskiden sessizce
// kayboluyordu: kutu dolu kaliyor, ust cubuk "Kaydedildi" diyordu. Simdi gonderilemeyen yazim "gonderilmedi" olarak
// saklanir; baglanti gelip tam durum yuklenince yeniden denenir. Yeniden gondermeden once sunucudaki deger yazimin
// basladigi andaki degerle karsilastirilir: baskasi bu arada degistirdiyse uzerine yazilmaz, cagiran kullaniciya
// haber verir ve kutuyu sunucu degerine dondurur.
// DOM'a ve store'a bagli degil: Node testinde dogrudan sinanir (test/gece-istemci.test.js).

// Karsilastirma bosluga duyarsiz: sunucu adlari kirpar (ulke adi), sondaki bosluk "baskasi degistirdi" sayilmasin
export function sameText(a, b) {
  return String(a ?? '').trim() === String(b ?? '').trim();
}

// Yeniden denemede ne yapilacak?
//  'done'     sunucuda zaten bizim deger var (zaman asimina ugrayan yazim aslinda uygulanmis)
//  'send'     sunucu degeri yazim basladigindaki gibi: gonder
//  'conflict' bu arada baskasi degistirdi: uzerine yazma
//  'gone'     varlik artik yok (silindi ya da artik gorunmuyor)
export function retryDecision(entry, serverValue) {
  if (serverValue === undefined) return 'gone';
  if (sameText(serverValue, entry.value)) return 'done';
  if (sameText(serverValue, entry.base)) return 'send';
  return 'conflict';
}

// Yazimi saklayip yeniden denemeye deger hata mi? Sunucunun reddettigi (dogrulama, yetki) yazim saklanmaz.
// SPEC-v18 4 (K-7): 'rateLimited' (olay sikligi siniri, yumusak kademe; islem uygulanmadi) de saklanir.
export function isRetryable(err) {
  return !!err && (err.code === 'offline' || err.code === 'timeout' || err.code === 'rateLimited');
}

// Baglanti acikken yeniden deneme beklemesi: rateLimited'da sunucunun verdigi retryMs (en cok 60 sn), yoksa delay x 6
export function retryWait(err, delay) {
  const ms = err && err.code === 'rateLimited' ? Number(err.retryMs) : NaN;
  return Number.isFinite(ms) && ms > 0 ? Math.min(60000, ms) : delay * 6;
}

// Odak metin kutusundan cikinca kutu ne gostermeli? (SPEC-v11 G-3) Odaktaki kutu yeniden cizimde bilerek korunur;
// odak cikinca sunucudaki guncel degere esitlenmezse baskasinin degisikligi kutuda hic gorunmez ve bir sonraki harf
// eski metni yenisinin ustune yazar. Doner: kutuya yazilacak metin ya da undefined (dokunma).
//  stillPending: yazim hala kuyrukta (baglanti yok, yanit gelmedi): yazilan metin kutuda kalir
//  sentValue: odak cikarken gonderilen yazim (yoksa undefined). Sunucu degeri ona uymuyorsa yazim sunucuya gecmemistir
//    (dogrulama reddi, gecersiz adres): kullanici duzeltebilsin diye yazdigi metin kalir.
export function valueAfterBlur({ boxValue = '', serverValue, sentValue, stillPending = false } = {}) {
  if (stillPending || serverValue === undefined || serverValue === null) return undefined;
  const server = String(serverValue);
  if (String(boxValue) === server) return undefined;
  if (sentValue !== undefined && !sameText(server, sentValue)) return undefined;
  return server;
}

// createWriteQueue({ isConnected, onChange, onConflict, onError, onOverwrite, delay })
//  schedule(key, { value, read, send, label, onOverwrite }): yazimi bekletir. read() sunucudaki guncel degeri (yoksa
//    undefined), send(value) Promise dondurur. Anahtarin ilk yaziminda base = read() saklanir.
//  onOverwrite(entry, serverValue) (SPEC-v11 G-11): baglanti varken, yazim gonderilmeden hemen once sunucudaki deger
//    yazimin basladigi andakinden farkliysa (baskasi araya girdi) cagrilir. Yazim yine gider (son yazan kazanir; yazan
//    kisinin metni silinmez), ama sessizce degil: cagiran, ezilen degeri kullaniciya gosterir. Verilmezse eski davranis.
//  decide() (SPEC-v40 BR-01): taban tek deger degil, alan alan tutuluyorsa (ulke durumu) yeniden deneme kararini cagiran verir
//    (retryDecision ile ayni dort sonuc).
//  flush(key) / flushAll(): bekleyeni hemen gonderir (Promise). Gonderilemeyen 'unsent' kalir.
//  retryAll(): 'unsent' yazimlari sunucu degeriyle karsilastirip gonderir (baglanti gelip tam durum yuklenince).
//  pendingValue(key): kutuya yazilacak bekleyen deger (yoksa undefined), isUnsent(key), counts().
export function createWriteQueue({ isConnected = () => true, onChange = () => {}, onConflict = () => {}, onError = () => {}, onOverwrite = null, delay = 500 } = {}) {
  const entries = new Map(); // key -> { key, base, value, read, send, label, state, timer, seq, sent, seen, warned, onOverwrite }

  // Araya giren degisiklik (G-11): sunucudaki deger ne yazimin tabani, ne gonderecegimiz, ne de daha once bizim
  // gonderdigimiz (e.sent) ya da yanitimizdan sonra gordugumuz (e.seen: sunucunun duzelttigi kendi metnimiz) deger.
  // Ayni yabanci deger icin bir kez haber verilir.
  function noteOverwrite(e, value) {
    const cb = e.onOverwrite || onOverwrite;
    if (typeof cb !== 'function') return;
    let server;
    try { server = e.read(); } catch { return; }
    if (server === undefined || server === null) return;
    const ours = [e.base, value, e.sent, e.seen].some((x) => x !== undefined && sameText(server, x));
    if (ours || (e.warned !== undefined && sameText(server, e.warned))) return;
    e.warned = server;
    try { cb(e, server); } catch (err) { console.error('[pendingwrites] onOverwrite', err); }
  }

  const counts = () => {
    let waiting = 0;
    let unsent = 0;
    for (const e of entries.values()) { if (e.state === 'unsent') unsent++; else waiting++; }
    return { waiting, unsent };
  };
  const changed = () => { try { onChange(counts()); } catch (err) { console.error('[pendingwrites] onChange', err); } };

  async function fire(e) {
    clearTimeout(e.timer);
    e.timer = 0;
    if (!isConnected()) { e.state = 'unsent'; changed(); return false; }
    const seq = ++e.seq;
    const value = e.value;
    noteOverwrite(e, value);
    e.sent = value;
    e.state = 'inflight';
    changed();
    let done;
    e.inflight = new Promise((r) => { done = r; });
    try {
      await e.send(value);
      // bu arada yeni bir yazim baslamadiysa bitti; basladiysa onun tabani artik gonderilen deger
      if (entries.get(e.key) === e) {
        if (e.seq === seq && e.state === 'inflight') entries.delete(e.key);
        else {
          e.base = value;
          // sunucu metni duzeltmis olabilir (kirpma, bosluk): yanittan sonra gorulen deger de bizimdir (G-11)
          if (e.onOverwrite || onOverwrite) { try { e.seen = e.read(); } catch { /* okunamadi */ } }
        }
      }
      changed();
      return true;
    } catch (err) {
      if (entries.get(e.key) !== e) return false;
      if (isRetryable(err)) {
        if (e.seq === seq && e.state === 'inflight') {
          e.state = 'unsent';
          // zaman asimi ama soket hala bagli (sunucu yavas) ya da olay sikligi siniri (SPEC-v18 4, K-7: baglanti acik
          // kaldigi icin yeniden baglanti beklenmez): bir sure sonra sunucu degeriyle karsilastirip yeniden dene
          if ((err.code === 'timeout' || err.code === 'rateLimited') && isConnected()) {
            e.timer = setTimeout(() => { if (e.state === 'unsent') retryOne(e); changed(); }, retryWait(err, delay));
          }
        }
      } else if (e.seq === seq && e.state === 'inflight') {
        entries.delete(e.key);
        try { onError(err, e); } catch (x) { console.error('[pendingwrites] onError', x); }
      }
      changed();
      return false;
    } finally {
      done();
    }
  }

  function schedule(key, { value, read, send, label = '', onOverwrite: entryOverwrite = null, decide = null }) {
    let e = entries.get(key);
    if (!e) {
      let base;
      try { base = read(); } catch { base = undefined; }
      e = { key, base, value, read, send, label, state: 'waiting', timer: 0, seq: 0 };
      entries.set(key, e);
    }
    e.value = value;
    e.read = read;
    e.send = send;
    e.decide = decide;
    if (entryOverwrite) e.onOverwrite = entryOverwrite;
    if (label) e.label = label;
    // gonderilmis ve yaniti beklenen yazim varken yeni harf: yeni zamanlayici, seq farki eskisini "eski" yapar
    if (e.state === 'inflight') e.seq++;
    e.state = 'waiting';
    clearTimeout(e.timer);
    e.timer = setTimeout(() => { fire(e); }, delay);
    changed();
  }

  // Gonderilemeyen yazimi sunucudaki guncel degerle karsilastirip gonderir, atar ya da cakisma bildirir
  function retryOne(e) {
    let server;
    try { server = e.read(); } catch { server = undefined; }
    const d = typeof e.decide === 'function' ? e.decide() : retryDecision(e, server);
    if (d === 'send') return fire(e);
    clearTimeout(e.timer);
    entries.delete(e.key);
    if (d === 'conflict' || d === 'gone') {
      try { onConflict(e, server, d); } catch (err) { console.error('[pendingwrites] onConflict', err); }
    }
    return Promise.resolve(d === 'done');
  }

  function flush(key) {
    const e = entries.get(key);
    if (!e) return Promise.resolve(undefined);
    if (e.state === 'unsent' && isConnected()) { const r = retryOne(e); changed(); return r; }
    if (e.state !== 'waiting') return Promise.resolve(undefined);
    return fire(e);
  }

  function flushAll() {
    return Promise.allSettled([...entries.keys()].map((k) => flush(k)));
  }

  // flushAll'dan farki: yolda olan (yaniti beklenen) yazimlar da beklenir (v12 duzeltme M-3: geri almadan once).
  // Bekleyen gonderilir, gonderilemeyen yeniden denenir (sunucuda zaten bizim deger varsa kuyruktan duser).
  // Cozuldugunde kuyrukta kalan her sey gonderilemeyendir (counts().unsent).
  async function settleAll() {
    for (let round = 0; round < 3; round++) {
      const jobs = [];
      for (const e of [...entries.values()]) {
        if (e.state === 'waiting') jobs.push(fire(e));
        else if (e.state === 'inflight' && e.inflight) jobs.push(e.inflight);
        else if (e.state === 'unsent' && isConnected()) jobs.push(retryOne(e));
      }
      if (!jobs.length) break;
      await Promise.allSettled(jobs);
      changed();
      if ([...entries.values()].every((e) => e.state === 'unsent')) break;
    }
    return counts();
  }

  function retryAll() {
    const jobs = [];
    for (const e of [...entries.values()]) if (e.state === 'unsent') jobs.push(retryOne(e));
    changed();
    return Promise.allSettled(jobs);
  }

  // Yazimi gondermeden birak (oturum kapanirken)
  function clear() {
    for (const e of entries.values()) clearTimeout(e.timer);
    entries.clear();
    changed();
  }

  return {
    schedule,
    flush,
    flushAll,
    settleAll,
    retryAll,
    clear,
    counts,
    pendingValue: (key) => (entries.has(key) ? entries.get(key).value : undefined),
    isUnsent: (key) => !!entries.get(key) && entries.get(key).state === 'unsent',
    has: (key) => entries.has(key),
    entry: (key) => entries.get(key) || null,
  };
}

// Baglanti geri gelince yeniden deneme ani: sunucu yeniden baglanan sokete once 'connect', sonra tam durum ('state')
// gonderir. Karsilastirma guncel sunucu degeriyle yapilsin diye ilk tam durumu bekleriz; gelmezse en cok waitMs sonra.
// store: { on(event, fn) -> unsub, connected }
export function retryOnReconnect(store, retry, { waitMs = 4000 } = {}) {
  let awaiting = false;
  let timer = 0;
  const go = () => {
    if (!awaiting) return;
    awaiting = false;
    clearTimeout(timer);
    if (store.connected) retry();
  };
  const offConn = store.on('connection', (c) => {
    clearTimeout(timer);
    awaiting = !!c;
    if (c) timer = setTimeout(go, waitMs);
  });
  const offChange = store.on('change', (d) => { if (awaiting && d && d.full) go(); });
  return () => { clearTimeout(timer); offConn(); offChange(); };
}
