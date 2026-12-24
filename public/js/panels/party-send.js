// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). party:create gonderimi (v24, docs/tasarim-v24/
// taraf-tasarim.md 4.5, arayuz-sozlesme.md 2.1). Yanit gelmeyince (timeout) ya da istek gittikten sonra baglanti kopunca
// (lost) sonuc BILINMIYOR: ayni basis ikinci taraf dogurmaz, ayni reqId ve AYNI yuk yeniden gider. Kutular degistiyse once
// eski istegin sonucu sorulur (peek: hicbir sey acmaz); acilmissa sifresi ilk yuktedir, yeni ad ayri istek olarak gider.
// Kullanici adiyla arama yalniz sunucu reqId'yi bilmiyorsa ("zaten var") yapilir ve sonuc yine sifresizdir.
import { store } from '../store.js';
import { op } from '../api.js';
import { randomString } from '/shared/schema.js';

const REQ_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
const RESCUE_MS = 10 * 60 * 1000; // sunucu sonucu bu kadar hatirlar (server/ops-party.js REQ_TTL_MS)

export function profileByUser(name) {
  const key = String(name || '').toLowerCase();
  return key ? (store.raw.profiles || []).find((p) => String(p.username).toLowerCase() === key) || null : null;
}

// Sonucu bilinmeyen hata: sunucu yazmis olabilir
export const isUnknown = (e) => !!e && (e.code === 'timeout' || e.code === 'lost');

// party:create; istek gittikten sonra baglanti koparsa yanit 20 sn beklenmez ('lost')
export function sendCreate(payload, { send = op, opts } = {}) {
  return new Promise((resolve, reject) => {
    const live = store.connected; // zaten kopukken op kendisi 'offline' der: istek hic gitmedi
    const off = store.on('connection', () => {
      if (live && !store.connected) finish(reject, Object.assign(new Error('lost'), { code: 'lost' }));
    });
    let over = false;
    function finish(fn, v) {
      if (over) return;
      over = true;
      off();
      fn(v);
    }
    Promise.resolve(send('party:create', payload, opts)).then((v) => finish(resolve, v || {}), (e) => finish(reject, e));
  });
}

// Istegin sonucu: { data, payload, known } ya da null (sunucu bilmiyor). Baglanti ve zaman asimi hatasi atilir.
export async function peekCreate(payload, { send = op, timeoutMs = 8000 } = {}) {
  const data = await sendCreate({ ...payload, peek: true }, { send, opts: { timeoutMs } });
  return data.replay ? { data, payload, known: data.sameRequest !== false } : null;
}

// send(sig, build): sig kutularin ozeti (zaman asimindan sonra degisti mi), build() yuku kurar (reqId haric).
// Doner: { data, payload, known }; known false ise sifre bilinmiyor. Ret ve baglanti hatasi atilir.
// unknown(): sonucu bilinmeyen istek var; changed(sig): kutular o istekten farkli; settle(): o istegin sonucu ({ ... } ya da
// null) ve bilinmezlik biter; pending(): o istegin yuku; sig(): o istegin kutu ozeti.
export function partySender({ send = op } = {}) {
  let reqId = '';
  let frozen = null; // { sig, payload }
  const reset = () => { reqId = ''; frozen = null; };
  return {
    unknown: () => !!frozen,
    changed: (sig) => !!frozen && frozen.sig !== sig,
    pending: () => (frozen ? frozen.payload : null),
    sig: () => (frozen ? frozen.sig : ''),
    async settle(opts = {}) {
      if (!frozen) return null;
      const out = await peekCreate(frozen.payload, { send, ...opts });
      reset();
      return out;
    },
    async send(sig, build) {
      if (!reqId) reqId = randomString(22, REQ_ALPHABET);
      const payload = frozen && frozen.sig === sig ? frozen.payload : { reqId, ...build() };
      try {
        const data = await sendCreate(payload, { send });
        reset();
        return { data, payload, known: !(data.replay && data.sameRequest === false) };
      } catch (e) {
        if (isUnknown(e)) frozen = frozen || { sig, payload };
        else if (frozen && e && !e.code) {
          const p = payload.account ? profileByUser(payload.account.username) : null;
          if (p) { reset(); return { data: { profile: p }, payload, known: false }; }
          if (frozen.sig === sig) reset(); // acik ret: istek islenmedi
        }
        throw e;
      }
    },
  };
}

// Pencere kapandi ama sonuc hala bilinmiyor: baglanti geldikce ve o giris listede gorundukce sorulur. onFound bir kez calisir.
// Doner: vazgec
export function rescueCreate(payload, onFound, { send = op } = {}) {
  const until = Date.now() + RESCUE_MS;
  const session = () => (store.raw.session ? store.raw.session.id : '');
  const home = session();
  let busy = false;
  let again = false;
  let over = false;
  const offs = [];
  const stop = () => { over = true; for (const off of offs) off(); };
  async function ask() {
    if (over) return;
    if (Date.now() > until || session() !== home) { stop(); return; }
    if (!store.connected) return;
    if (busy) { again = true; return; }
    busy = true;
    try {
      const out = await peekCreate(payload, { send });
      if (out && !over) { stop(); onFound(out); }
    } catch (e) {
      if (!e || !e.code) stop(); // sunucu istegi reddetti
    }
    busy = false;
    if (again) { again = false; ask(); }
  }
  const seen = () => (payload.account ? !!profileByUser(payload.account.username) : (store.raw.factions || []).some((f) => f.name === payload.name));
  offs.push(store.on('connection', ask), store.on('change', (d) => { if ((!d || d.full || d.profiles || d.war) && seen()) ask(); }));
  ask();
  return stop;
}
