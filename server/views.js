// Zorby Map: kurgusal Model BM kriz haritasi. Gorunum islemleri (SPEC-v15 5).
// profile:homeView (tarafin acilis gorunumu) ve view:save / view:update / view:delete (Kriz Masasinin kayitli
// gorunumleri). Hepsi yalniz Kriz Masasi (admin: true), geri al sinifi 'no' (server/undo.js).
//
// Gizlilik: acilis gorunumu profilin alanidir (shared/schema.js publicProfile tasir); delege yalniz kendi profilini
// alir, baska tarafin acilisi hicbir yoldan gitmez. Kayitli gorunumler oturum kokunde (session.views) durur ve yalniz
// Kriz Masasina gider: sessionMeta admin dali, filterStateFor siler, adminPatch changed.views ile yollar; viewerPatch
// bu bayraga bakmaz (delegeye yama ve sira artisi gitmez).
//
// Kural: once butun degerler dogrulanir, en sonda atanir (reddedilen istek yarim degisiklik birakmaz). Degisen bir sey
// yoksa r.readOnly (rev ve gunluk yok). Profil ve liste nesneleri yerinde degismez, yenisiyle degisir.
import { newId, publicProfile } from '../shared/schema.js';
import { parseView, viewSig, cleanViewName, VIEWS_MAX, VIEW_NAME_MAX } from '../shared/views.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const given = (op, k) => hasOwn(op, k) && op[k] !== undefined;

export function registerViewOps(H, { fail, setTitle }) {
  const badView = () => fail('Geçersiz konum', 'Invalid location');
  const checkView = (raw) => parseView(raw) || badView();
  const checkName = (raw) => {
    const name = cleanViewName(raw);
    if (!name) fail('Görünüm adı boş olamaz', 'The view name cannot be empty');
    if (name.length > VIEW_NAME_MAX) {
      fail(`Görünüm adı en fazla ${VIEW_NAME_MAX} karakter olabilir`, `The view name can be at most ${VIEW_NAME_MAX} characters`);
    }
    return name;
  };
  const listOf = (s) => (Array.isArray(s.views) ? s.views : []);
  const findView = (s, id) => {
    const idx = typeof id === 'string' ? listOf(s).findIndex((v) => isObj(v) && v.id === id) : -1;
    if (idx < 0) fail('Görünüm bulunamadı', 'View not found');
    return idx;
  };
  const setList = (s, list) => { if (list.length) s.views = list; else delete s.views; };

  // { profileId, view: { lat, lng, zoom } | null }. null alani siler (diske null yazilmaz).
  H['profile:homeView'] = { admin: true, fn(s, P, op, r) {
    const idx = typeof op.profileId === 'string' ? s.profiles.findIndex((p) => p.id === op.profileId) : -1;
    if (idx < 0) fail('Giriş bulunamadı', 'Sign-in not found');
    const old = s.profiles[idx];
    // Kaldirma (null) her profilde kabul: Kriz Masasi profilinde kalmis eski bir alan da silinebilsin
    if (old.role === 'admin' && op.view !== null) fail('Kriz Masası hesabına açılış görünümü atanmaz', 'An opening view cannot be set for a Crisis Staff account');
    const view = op.view === null ? null : checkView(op.view);
    r.target = old.id;
    setTitle(r, old.displayName, old.displayNameEn, old.username);
    const had = hasOwn(old, 'homeView');
    if (view ? (had && viewSig(view) === viewSig(old.homeView)) : !had) {
      r.readOnly = true;
      r.data = { profile: publicProfile(old) };
      return;
    }
    const { homeView, ...rest } = old; // eslint-disable-line no-unused-vars
    const next = view ? { ...rest, homeView: view } : rest;
    s.profiles[idx] = next;
    r.changed.profiles.add(next.id);
    r.data = { profile: publicProfile(next) };
  } };

  // { name, view }
  H['view:save'] = { admin: true, fn(s, P, op, r) {
    const name = checkName(op.name);
    const v = checkView(op.view);
    const list = listOf(s);
    if (list.length >= VIEWS_MAX) {
      fail(`En fazla ${VIEWS_MAX} görünüm kaydedilebilir; önce birini silin`, `At most ${VIEWS_MAX} views can be saved; delete one first`);
    }
    const ids = new Set(list.map((x) => x && x.id));
    let id = newId('v');
    while (ids.has(id)) id = newId('v');
    const view = { id, name, lat: v.lat, lng: v.lng, zoom: v.zoom };
    setList(s, [...list, view]);
    r.changed.views = true;
    r.target = id;
    setTitle(r, name, name);
    r.data = { view, views: s.views };
  } };

  // { id, name?, view? }: ad ve/veya konum (konum uc alan birlikte)
  H['view:update'] = { admin: true, fn(s, P, op, r) {
    const idx = findView(s, op.id);
    const hasName = given(op, 'name');
    const hasView = given(op, 'view');
    if (!hasName && !hasView) fail('Değişiklik bilgisi eksik', 'Change data is missing');
    const name = hasName ? checkName(op.name) : null;
    const v = hasView ? checkView(op.view) : null;
    const list = listOf(s);
    const old = list[idx];
    const next = { id: old.id, name: name || old.name, lat: v ? v.lat : old.lat, lng: v ? v.lng : old.lng, zoom: v ? v.zoom : old.zoom };
    r.target = old.id;
    setTitle(r, next.name, next.name);
    if (JSON.stringify(next) === JSON.stringify(old)) {
      r.readOnly = true;
      r.data = { view: old, views: list };
      return;
    }
    const copy = [...list];
    copy[idx] = next;
    setList(s, copy);
    r.changed.views = true;
    r.data = { view: next, views: s.views };
  } };

  // { id }: liste bosalirsa alan kalkar
  H['view:delete'] = { admin: true, fn(s, P, op, r) {
    const idx = findView(s, op.id);
    const list = listOf(s);
    const old = list[idx];
    setList(s, list.filter((_, i) => i !== idx));
    r.changed.views = true;
    r.target = old.id;
    setTitle(r, old.name, old.name);
    r.data = { views: Array.isArray(s.views) ? s.views : [] };
  } };
}
