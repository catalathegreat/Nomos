// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Buyuk iletilerin tele hizli yazimi (docs/SPEC-v47.md D4). 110 delege
// ayni anda girince her birine yaklasik 2 MB tam durum bastan yaziliyordu. Izleyicilere giden ikonlarin cogu ve kartlarin hemen hepsi ayni
// iceriktedir: metinleri bir kez yazilir, izleyicinin durumu bu parcalardan birlesir. Teldeki bicim Socket.IO'nun kendi bicimidir (istemci
// degismez); kimin neyi gordugune karismaz, yalniz suzulmus kopyayi yazar.
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { copyKey, filterStateFor, viewContext, viewOfGov } from '../shared/visibility.js';
import { PUBLIC_VIEWER } from '../shared/public-viewer.js';

const require = createRequire(import.meta.url);
const ioRequire = createRequire(require.resolve('socket.io')); // Socket.IO'nun kendi kopyalari
const ioParser = ioRequire('socket.io-parser');
const { Sender } = createRequire(ioRequire.resolve('engine.io'))('ws');

const same = (a, b) => a === b || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));
const VARIANTS = 12; // bir ikonun izleyicilere giden farkli halleri (duzenleyebilir, kendi tarafi, birligi gorur...)
const variants = new WeakMap(); // ogenin kendisi -> suzulmus kopyalari (ogeler yerinde degistirilmez)

// Suzulmus kopyanin daha once kurulmus esi; yoksa kendisi. Metin nesneye bagli saklandigi icin es kopyalar tek nesne olur
function twinOf(entity, view) {
  let list = variants.get(entity);
  if (!list) variants.set(entity, list = []);
  const keys = Object.keys(view);
  for (const { v, n } of list) if (n === keys.length && keys.every((k) => same(view[k], v[k]))) return v;
  if (list.length >= VARIANTS) list.shift();
  list.push({ v: view, n: keys.length });
  return view;
}

// Ayni anlik goruntuyu cok izleyici icin suzerken ortak parca (filterStateFor'un ucuncu girdisi)
const linkMemo = new WeakMap(); // ulke karti -> oteki izleyicilere giden hesabi (shared/visibility.js linkedGovView)
export const wireContext = (st) => ({ ...viewContext(st), twinOf, linkMemo });

// Ikonun ve kartin saklanan metni dogrudan tel baytidir: izleyicinin durumu bu parcalarin kopyasidir, metin yeniden kodlanmaz (SPEC-v48 D)
const texts = new WeakMap();
function bytesOf(key, value) {
  let b = texts.get(key);
  if (b === undefined) texts.set(key, b = Buffer.from(JSON.stringify(value)));
  return b;
}
const COMMA = Buffer.from(',');
// JSON.stringify(st) ile ayni bilgi, UTF-8 parcalar: ikonlar ve kartlar saklanan baytlardan
function stateParts(st) {
  const out = [];
  let text = '{'; // parcalar arasinda biriken kisa metin
  const add = (b) => { if (text) out.push(Buffer.from(text)); text = ''; out.push(b); };
  let first = true;
  for (const [k, v] of Object.entries(st)) {
    const items = k === 'items' && Array.isArray(v);
    const json = items || (k === 'govs' && v) ? '' : JSON.stringify(v);
    if (json === undefined) continue;
    text += `${first ? '' : ','}${JSON.stringify(k)}:${json}`;
    first = false;
    if (items) {
      text += '[';
      v.forEach((it, i) => { if (i && !text) out.push(COMMA); add(bytesOf(it, it)); });
      text += ']';
    } else if (k === 'govs' && v) {
      text += '{';
      Object.entries(v).forEach(([id, g], i) => { text += `${i ? ',' : ''}${JSON.stringify(id)}:`; add(bytesOf(copyKey(g), g)); });
      text += '}';
    }
  }
  out.push(Buffer.from(`${text}}`));
  return out;
}

// Ilk izleyicinin butun isi ona kalmasin (215 ulkede 0,15 sn): herkese acik kopyalar ve metinleri dilim dilim onceden kurulur. full(): o anki
// { st, ctx } (islem gelince degisir). Donen islev en cok ms calisir, bitince true doner; sonucu degistirmez, yalniz onbellekleri doldurur
export function stateWarmer(full) {
  let i = 0;
  return (ms) => {
    const end = performance.now() + ms;
    const { st, ctx } = full();
    const cards = Object.values(st.govs || {});
    while (i < cards.length && performance.now() < end) viewOfGov(PUBLIC_VIEWER, cards[i++], ctx);
    if (i < cards.length || performance.now() >= end) return false;
    stateParts(filterStateFor(st, PUBLIC_VIEWER, ctx));
    return true;
  };
}

export const stateText = (st) => Buffer.concat(stateParts(st)).toString();
// Suzulmus durumun ozeti (realtime.js: genis islem izleyicinin gordugunu degistirdi mi)
export function stateDigest(st) {
  const h = crypto.createHash('sha1');
  for (const b of stateParts(st)) h.update(b);
  return h.digest('base64');
}

// Tele hazir tam durum. WebSocket'te cerceve oldugu gibi yazilir (wireFrames); yoklama baglantisi (polling) ve sikistirmali baglanti metnini
// okur: Socket.IO'nun gordugu ileti ve istemcinin aldigi baytlar aynidir
class WireState {
  constructor(type, st) { this.bytes = Buffer.concat([Buffer.from(`4${type}["state",`), ...stateParts(st), Buffer.from(']')]); } // 4: engine.io'nun "ileti" isareti
  get frame() { return Sender.frame(this.bytes, { readOnly: false, mask: false, rsv1: false, opcode: 1, fin: true }); }
  toString() { return this.bytes.toString('utf8', 1); }
}
// engine: io.engine. Baglantinin tam durum paketine hazir cerceve eklenir (Socket.IO'nun odaya yayinda kullandigi yol, wsPreEncodedFrame)
export function wireFrames(engine) {
  engine.on('connection', (conn) => conn.on('packetCreate', (p) => {
    if (p.data instanceof WireState) p.options = { ...p.options, wsPreEncodedFrame: p.data.frame };
  }));
}

// Tam durum ve yama duz JSON'dur: ikili veri aranmaz (Socket.IO her iletinin butun agacini geziyordu). Oteki iletiler eski yoldan
class Encoder extends ioParser.Encoder {
  encode(p) {
    const name = p.type === ioParser.PacketType.EVENT && p.nsp === '/' && p.id == null && Array.isArray(p.data) && p.data.length === 2 ? p.data[0] : '';
    if (name === 'state') return [new WireState(p.type, p.data[1])];
    if (name === 'patch') return [`${p.type}${JSON.stringify(p.data)}`];
    return super.encode(p);
  }
}
export const wireParser = { ...ioParser, Encoder };
