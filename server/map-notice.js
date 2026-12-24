// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Harita herkesin onunde geri donunce soylenen tek satirlar (v49 Z-3):
// kayit noktasina ya da otomatik yedege donus herkese, oyun tarihinin geri alinmasi oteki masaya (delege onu kendi gorunumunden okur,
// public/js/eco-notify.js). Islemi yapan sekme kendi bildirimini zaten gorur. Delegeye kaydin adi ve kimin dondurdugu gitmez.
// v50: son donus oturum kokunde durur (s.backs: { map?, date? }; kayitta, yedegin harita kisminda, proje dosyasinda ve sablonda yoktur).
// Her giriste ayni satir "late" isaretiyle gider; okuyup okumadigini tarayici bilir (public/js/updates.js createBackNews): ayni girisi cok kisi kullanir.
import { formatGameDate, newId, normalizeGameDate } from '../shared/schema.js';

const RESTORES = new Set(['snapshot:restore', 'backup:restore']);
const ID_RE = /^b_[a-z0-9]{6,24}$/;
const NAME_MAX = 300;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const both = (tr, en) => [String(tr || en || '').trim(), String(en || tr || '').trim()];
const dateOf = (s) => (s.settings && s.settings.gameDate) || '';

// Islem geri donus mu: { kind: 'map' | 'date', rec } ya da null. rec.day: donulen oyun tarihi
function backOf(s, me, res, dateBefore) {
  if (!res || res.readOnly || !res.log) return null;
  const day = dateOf(s);
  const [by, byEn] = both(me.displayName || me.username, me.displayNameEn);
  if (RESTORES.has(res.log.action)) {
    const [name, nameEn] = both(res.log.title, res.log.titleEn);
    return { kind: 'map', rec: { id: newId('b'), day, by, byEn, name, nameEn } };
  }
  if (!formatGameDate(day) || !dateBefore || day >= dateBefore) return null;
  return { kind: 'date', rec: { id: newId('b'), day, by, byEn } };
}

// Doner: { staff, others } ('notice' olayinin govdeleri; biri null olabilir)
// day: metindeki oyun tarihi; tarayici bekleyen haberi soyledigi gunun tarihiyle yazar (public/js/updates.js). Masanin donus satirindaki tarih kaydindir, degismez
function linesOf(kind, { id, day: at, by, byEn, name, nameEn }) {
  const day = formatGameDate(at);
  if (kind === 'map') {
    const tail = day ? [`, oyun tarihi ${day}`, `, game date ${day}`] : ['', ''];
    const short = day ? ` (${day})` : ''; // telefonda bildirim uc satir: gecmisin silindigi de sigsin
    return {
      others: { code: 'mapRestored', id, day: at, message: `Harita bir kayda döndürüldü${tail[0]}`, messageEn: `The map was returned to a save point${tail[1]}` },
      staff: { code: 'mapRestored', id,
        message: `${by} haritayı "${name}" kaydına döndürdü${short}. Geri alma geçmişi silindi.`,
        messageEn: `${byEn} returned the map to "${nameEn}"${short}. Undo history cleared.` },
    };
  }
  return { others: null, staff: { code: 'dateBack', id, day: at, message: `Oyun tarihi geri alındı: ${day} (${by})`, messageEn: `The game date was moved back: ${day} (${byEn})` } };
}

// res: applyOp sonucu; me: islemi yapan Kriz Masasi profili; dateBefore: islemden onceki oyun tarihi; s: islemden sonraki oturum
export function mapNotice(s, me, res, dateBefore) {
  const back = backOf(s, me, res, dateBefore);
  return back && linesOf(back.kind, back.rec);
}

// mapNotice ve donusun oturuma yazilmasi. Kayda donus, ondan onceki tarih haberini de kapsar
export function noteBack(s, me, res, dateBefore) {
  const back = backOf(s, me, res, dateBefore);
  if (!back) return null;
  s.backs = back.kind === 'map' ? { map: back.rec } : { ...(isObj(s.backs) ? s.backs : {}), date: back.rec };
  return linesOf(back.kind, back.rec);
}

// Yeni baglanan sokete giden satirlar. Tarih satiri bugunku tarihle gider; girenin gordugu tarihten geride mi, tarayici bilir
export function lateNotices(s, staff) {
  const { map, date } = isObj(s.backs) ? s.backs : {};
  const out = [];
  if (map) out.push(linesOf('map', map));
  if (date && dateOf(s)) out.push(linesOf('date', { ...date, day: dateOf(s) }));
  return out.map((x) => (staff ? x.staff : x.others)).filter(Boolean).map((x) => ({ ...x, late: true }));
}

// Diskten okunan oturum: eski kayitta alan yok ve eklenmez; bozuk satir duser, bosalinca alan kalkar
export function settleBacks(s) {
  if (!Object.prototype.hasOwnProperty.call(s, 'backs')) return;
  const raw = isObj(s.backs) ? s.backs : {};
  const text = (v) => (typeof v === 'string' ? v.slice(0, NAME_MAX) : '');
  const out = {};
  for (const kind of ['map', 'date']) {
    const x = raw[kind];
    if (!isObj(x) || typeof x.id !== 'string' || !ID_RE.test(x.id)) continue;
    const rec = { id: x.id, day: normalizeGameDate(x.day) || '', by: text(x.by), byEn: text(x.byEn) };
    if (kind === 'map') out.map = { ...rec, name: text(x.name), nameEn: text(x.nameEn) };
    else if (rec.day) out.date = rec;
  }
  if (Object.keys(out).length) s.backs = out; else delete s.backs;
}
