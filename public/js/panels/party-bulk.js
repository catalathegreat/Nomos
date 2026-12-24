// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v24: toplu taraf ekleme onizlemesi (docs/
// tasarim-v24/taraf-tasarim.md 10) ve girissiz ordulara toplu giris (11, sablondan gelen komite). Satir kurali shared/
// party.js bulkRows ve armyRows'ta. Satir basina bir party:create, sonra tek faction:relations. Hatali satir otekileri
// durdurmaz ve kutuda kalir; birikmis girisler pencere hangi yoldan kapanirsa kapansin cagirana doner (sifre kaybolmaz).
// Yanit gelmeyen satir ayni reqId ve ayni sifreyle yeniden gonderilir: ikinci taraf dogmaz.
import { el, clear, modal, toast, errorMessage, showFieldError } from '../ui.js';
import { op } from '../api.js';
import { store } from '../store.js';
import { svgIcon } from '../map.js';
import { markWrite } from '../offline.js';
import { partyBadge } from '../idbadge.js';
import { t, label, pick, getLang } from '/shared/i18n.js';
import { ROLE_LABELS, randomString } from '/shared/schema.js';
import { RELATIONS } from '/shared/units.js';
import { sendCreate, peekCreate, rescueCreate, isUnknown } from './party-send.js';
import { askText, askUnknownText } from './party-form.js';
import { bulkRows, armyRows, bulkCreatePayload, allPairs, nextGroupColor, partyCards } from '/shared/party.js';

const REQ_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
const PREVIEW_MAX = 200;
const BULK_RELATIONS = ['neutral', 'hostile', 'ally'];

const canWrite = () => store.isAdmin() && !store.isViewingAs();
const groupKey = (name) => String(name).trim().toLocaleLowerCase('tr');

// ---------------------------------------------------------------- gonderim

// rows: hatasiz satirlar. opts: { role, canEdit, createGroups, reqIdOf(row), relation, armies (bu pencerede acilan ordu
// kimlikleri; yenileri eklenir), timeoutMs }. Baglanti kopunca gerisi gonderilmez.
// Doner: { results: [{ key, ok, sent, unknown?, profile, faction, username, displayName, password, error }], missingGroups }
export async function sendBulk(rows, { role = 'delegate', canEdit = false, createGroups = true, reqIdOf = () => '', relation = 'neutral', armies = [], timeoutMs } = {}) {
  const results = [];
  const missingGroups = [];
  if (!canWrite()) return { results, missingGroups };
  const call = (kind, payload) => op(kind, payload, timeoutMs ? { timeoutMs } : undefined);
  const byName = new Map();
  for (const g of store.raw.groups || []) for (const n of [g.name, g.nameEn]) if (n) byName.set(groupKey(n), g.id);
  const groupColors = []; // bu dongude acilan kabinelerin renkleri: art arda acilanlar ayni tonu almasin (v38 T2)
  for (const name of new Set(rows.flatMap((r) => r.groups))) {
    if (byName.has(groupKey(name))) continue;
    if (!createGroups) { missingGroups.push(name); continue; }
    try {
      const color = nextGroupColor(store.raw, groupColors);
      groupColors.push(color);
      const r = await call('group:create', { group: { name, nameEn: '', color } });
      if (r && r.group) byName.set(groupKey(name), r.group.id);
    } catch { missingGroups.push(name); }
  }
  let offline = false;
  for (const row of rows) {
    const out = { key: row.key, ok: false, sent: !offline, username: row.username, displayName: row.name, displayNameEn: '', password: row.password, error: '' };
    results.push(out);
    if (offline) { out.error = offlineText(); continue; }
    try {
      const groupIds = row.groups.map((g) => byName.get(groupKey(g))).filter(Boolean);
      out.payload = bulkCreatePayload(row, { reqId: reqIdOf(row), role, canEdit, groupIds });
      const r = await sendCreate(out.payload, { opts: timeoutMs ? { timeoutMs } : undefined });
      out.ok = true;
      out.profile = (r && r.profile) || null;
      out.faction = (r && r.faction) || null;
      // ayni reqId daha once baska kutularla islenmisse yazilan sifre gecerli degildir
      if (r && ((r.replay && !r.sameRequest) || (row.signIn && !r.profile))) out.password = '';
      if (out.faction && !row.factionId && !armies.includes(out.faction.id)) armies.push(out.faction.id);
    } catch (e) {
      if (e && e.code === 'offline') { offline = true; out.sent = false; out.error = offlineText(); } else if (isUnknown(e)) {
        out.unknown = true;
        if (e.code === 'lost') offline = true; // gerisi gonderilmez
        out.error = t('Sonuç bilinmiyor; yeniden basın, iki kez eklenmez', 'The result is unknown; press again, it will not be added twice');
      } else out.error = errorMessage(e);
    }
  }
  let relationError = '';
  if (relation !== 'neutral' && armies.length > 1 && !offline) {
    try { await call('faction:relations', { set: allPairs(armies, relation) }); } catch (e) { relationError = errorMessage(e); }
  }
  return { results, missingGroups, relationError };
}

const offlineText = () => t('Bağlantı yok; bu satır eklenmedi', 'Offline; this line was not added');

// ---------------------------------------------------------------- pencereler

// deps: { send(rows, opts) -> sendBulk sonucu, password() -> uretilen sifre }. Doner: { results (yalniz eklenenler),
// missingGroups } ya da null (hicbir sey eklenmedi)
export async function openPartyBulk(deps) {
  if (!canWrite()) return null;
  return bulkDialog({ ...deps, armyMode: false });
}

// Girissiz ordulara giris: ad, renk ve harf ordunundur; satirda kullanici adi ve "giris" anahtari
export async function openArmyBulk(deps) {
  if (!canWrite()) return null;
  return bulkDialog({ ...deps, armyMode: true });
}

export const bareArmies = () => (canWrite() ? partyCards(store.raw, { lang: getLang() }).filter((c) => c.army && c.status === 'none') : []);

export const armySignInLabel = (n) => t('{n} tarafa giriş aç', n === 1 ? 'Create a sign-in for 1 party' : 'Create sign-ins for {n} parties', { n });

// Sekme basindaki serit: komitede hic giris yokken (sablondan acilan komite). Oteki zaman menude durur. Yoksa null
export function armySignInBanner(onOpen) {
  const n = bareArmies().length;
  if (!n || store.raw.profiles.some((p) => p.role !== 'admin')) return null;
  return el('div.party-note', { role: 'region', 'aria-label': t('Toplu giriş', 'Bulk sign-ins') }, svgIcon('key'),
    el('div.party-note-main', {},
      el('p', {}, t('Taraflar ve ordular hazır, girişleri yok. Ad ve renk ordunun kalır; kimseye bir şey açılmaz.',
        'The parties and their armies are ready but have no sign-ins. The army keeps its name and color; nothing is opened to anyone.')),
      el('div.party-note-btns', {}, markWrite(el('button.btn.sm.primary', { type: 'button', dataset: { field: 'act.armySignIns' }, onclick: onOpen }, armySignInLabel(n))))));
}

async function bulkDialog({ send, password, armyMode, remember = () => {} }) {
  const overrides = new Map(); // satir -> { color (yalniz yaniti gelmeyen istegin rengi), signIn, army, username }
  const passwords = new Map(); // satir -> uretilen sifre (yazdikca degismesin)
  const reqIds = new Map();
  const unknown = new Map(); // yaniti gelmeyen satir -> { username, row: gonderim sonucu }
  const errors = new Map(); // satir -> sunucu reddi
  const done = [];
  const armies = [];
  const missing = new Set();
  let rows = [];
  let mctx = null;

  const ta = armyMode ? null : el('textarea.textarea.pb-text', {
    rows: 7, spellcheck: 'false', 'aria-label': t('Taraf satırları', 'Party lines'), dataset: { field: 'pb.text' },
    placeholder: t('Kuzey Cumhuriyeti\nGüney Federasyonu\nsavunma:gizli123:Savunma Bakanlığı:Kabine A', 'Northern Republic\nSouthern Federation\ndefence:secret123:Ministry of Defence:Cabinet A'),
  });
  const preview = el('div.pb-preview');
  const note = el('p.pb-note', { role: 'status', 'aria-live': 'polite' });
  const err = el('div.form-error', { role: 'alert', hidden: true });
  const relation = el('select.select', { 'aria-label': t('Eklenenlerin ilişkisi', 'Relation among the added parties'), dataset: { field: 'pb.relation' } },
    ...BULK_RELATIONS.map((k) => el('option', { value: k }, t('Hepsi birbirine: {r}', 'All with each other: {r}', { r: label(RELATIONS.find((r) => r.key === k)) }))));
  relation.value = 'neutral';
  const role = el('select.select', { dataset: { field: 'pb.role' } }, ...['delegate', 'observer'].map((r) => el('option', { value: r }, label(ROLE_LABELS[r]))));
  role.value = 'delegate';
  const createGroups = el('input', { type: 'checkbox', dataset: { field: 'pb.groups' } });
  createGroups.checked = true;
  const canEdit = el('input', { type: 'checkbox', dataset: { field: 'pb.edit' } });

  // Yaniti gelmeyen satirin kendi (belki eklenmis) girisi "zaten var" sayilmasin
  function stateNow() {
    const mine = new Set([...unknown.values()].map((u) => u.username.toLowerCase()));
    return mine.size ? { ...store.raw, profiles: store.raw.profiles.filter((p) => !mine.has(String(p.username).toLowerCase())) } : store.raw;
  }

  function compute() {
    const lang = getLang();
    if (armyMode) {
      const st = stateNow();
      rows = armyRows(st, { lang, overrides });
    } else {
      let use = overrides;
      if (role.value === 'observer') { // gozlemcide ordu, dokunulmadiysa kapali
        use = new Map(overrides);
        for (const r of bulkRows(ta.value, stateNow(), { lang })) use.set(r.key, { army: false, ...(overrides.get(r.key) || {}) });
      }
      rows = bulkRows(ta.value, stateNow(), { lang, overrides: use });
    }
    for (const r of rows) {
      if (!r.signIn || !r.generated) continue;
      if (!passwords.has(r.key)) passwords.set(r.key, password());
      r.password = passwords.get(r.key);
    }
  }
  const ready = () => rows.filter((r) => !r.error && (!armyMode || r.signIn));

  const set = (key, patch) => {
    overrides.set(key, { ...(overrides.get(key) || {}), ...patch });
    errors.delete(key);
    paint();
  };

  const toggle = (r, k, text) => {
    const box = el('input.tog', { type: 'checkbox', role: 'switch', dataset: { field: `pb.${r.key}.${k}` }, 'aria-label': `${r.name}: ${text}` });
    box.checked = r[k];
    box.addEventListener('change', () => set(r.key, { [k]: box.checked }));
    return el('label.switch', {}, box, el('span.switch-track', { 'aria-hidden': 'true' }));
  };

  function statusOf(r) {
    if (r.error) return pick({ x: r.error[0], xEn: r.error[1] }, 'x');
    if (errors.has(r.key)) return errors.get(r.key);
    if (armyMode && !r.signIn) return t('Atlanacak', 'Skipped');
    return r.sameName ? t('Hazır, aynı adda taraf var', 'Ready, a party with this name exists') : t('Hazır', 'Ready');
  }

  function rowNode(r) {
    const user = el('input.input.sm.mono', { maxlength: 64, autocomplete: 'off', spellcheck: 'false', dataset: { field: `pb.${r.key}.user` }, 'aria-label': t('{name}: kullanıcı adı', '{name}: username', { name: r.name }) });
    user.value = r.username;
    user.addEventListener('change', () => set(r.key, { username: user.value }));
    const bad = !!(r.error || errors.has(r.key));
    // v38 T2: renk sorulmaz; satirin otomatik tonu (bulkRows: satirlar arasi cakismasiz) yalniz rozette gorunur
    const badge = partyBadge(r.name, r.color);
    badge.textContent = r.mark;
    const cell = (text, ...kids) => el('td', { dataset: { label: text } }, ...kids);
    return el(`tr${bad ? '.bad' : ''}`, {},
      el('td.pb-party', {}, el('span.party-cell', {}, badge, el('span.pb-name', {}, r.name))),
      cell(t('Giriş', 'Sign-in'), toggle(r, 'signIn', t('giriş', 'sign-in'))),
      armyMode ? null : cell(t('Ordu', 'Army'), toggle(r, 'army', t('ordu', 'army'))),
      armyMode ? cell(t('Kullanıcı adı', 'Username'), r.signIn ? user : '') : el('td.mono', { dataset: { label: t('Kullanıcı adı', 'Username') } }, r.username),
      el('td.pb-status', {}, statusOf(r)));
  }

  function paint() {
    compute();
    const a = document.activeElement;
    const keep = a && preview.contains(a) && a.dataset ? a.dataset.field : '';
    clear(preview);
    if (rows.length) {
      const heads = armyMode
        ? [t('Taraf', 'Party'), t('Giriş', 'Sign-in'), t('Kullanıcı adı', 'Username'), t('Durum', 'Status')]
        : [t('Taraf', 'Party'), t('Giriş', 'Sign-in'), t('Ordu', 'Army'), t('Kullanıcı adı', 'Username'), t('Durum', 'Status')];
      preview.append(el('div.table-wrap', {}, el('table.cred-table.pb-table', {},
        el('thead', {}, el('tr', {}, ...heads.map((h) => el('th', {}, h)))),
        el('tbody', {}, ...rows.slice(0, PREVIEW_MAX).map(rowNode)))));
      if (rows.length > PREVIEW_MAX) preview.append(el('p.muted.small', {}, t('ve {n} satır daha', 'and {n} more lines', { n: rows.length - PREVIEW_MAX })));
    } else if (armyMode) preview.append(el('p.muted', {}, t('Girişi olmayan taraf kalmadı.', 'Every party has a sign-in.')));
    const target = keep ? preview.querySelector(`[data-field="${CSS.escape(keep)}"]`) : null;
    if (target) { try { target.focus({ preventScroll: true }); } catch { /* odak verilemedi */ } }
    paintFoot();
  }

  function paintFoot() {
    if (!mctx) return;
    const btn = mctx.box.querySelector('.modal-foot .btn.primary');
    const cancel = mctx.box.querySelector('.modal-foot .btn');
    const n = ready().length;
    if (btn) {
      btn.disabled = !n;
      btn.textContent = !n ? t('Ekle', 'Add') : armyMode
        ? t('{n} girişi ekle', n === 1 ? 'Add 1 sign-in' : 'Add {n} sign-ins', { n })
        : t('{n} tarafı ekle', n === 1 ? 'Add 1 party' : 'Add {n} parties', { n });
    }
    if (cancel && done.length) cancel.textContent = t('Bitti', 'Done');
    const bad = rows.filter((r) => r.error || errors.has(r.key)).length;
    note.textContent = [
      done.length ? (armyMode ? t('{n} giriş eklendi.', done.length === 1 ? '1 sign-in added.' : '{n} sign-ins added.', { n: done.length })
        : t('{n} taraf eklendi.', done.length === 1 ? '1 party added.' : '{n} parties added.', { n: done.length })) : '',
      bad ? t('{n} satır düzeltme bekliyor.', bad === 1 ? '1 line needs fixing.' : '{n} lines need fixing.', { n: bad }) : '',
    ].filter(Boolean).join(' ');
    note.hidden = !note.textContent;
  }

  // Eklenen satirlar kutudan duser; kalanlarin satir numarasi degisir, ayarlari ve sifreleri yeni anahtara tasinir
  function dropLines(okKeys) {
    const lines = ta.value.split(/\r?\n/);
    const kept = [];
    const moved = new Map();
    lines.forEach((line, i) => {
      const trim = line.trim();
      const key = `${i + 1}:${trim}`;
      if (okKeys.has(key)) return;
      kept.push(line);
      if (trim) moved.set(key, `${kept.length}:${trim}`);
    });
    ta.value = kept.join('\n');
    for (const m of [overrides, passwords, reqIds, unknown, errors]) {
      const old = [...m];
      m.clear();
      for (const [k, v] of old) if (moved.has(k)) m.set(moved.get(k), v);
    }
  }

  async function submit() {
    showFieldError(err, '');
    compute();
    const list = ready();
    if (!list.length) return false;
    const out = await send(list, {
      role: role.value, canEdit: canEdit.checked, createGroups: createGroups.checked, relation: armyMode ? 'neutral' : relation.value, armies,
      reqIdOf: (r) => { if (!reqIds.has(r.key)) reqIds.set(r.key, randomString(24, REQ_ALPHABET)); return reqIds.get(r.key); },
    });
    for (const name of out.missingGroups || []) missing.add(name);
    const okKeys = new Set();
    for (const r of out.results) {
      errors.delete(r.key);
      unknown.delete(r.key);
      if (r.ok) { done.push(r); okKeys.add(r.key); reqIds.delete(r.key); continue; }
      errors.set(r.key, r.error);
      if (r.unknown) {
        // ayni istek: renk onerisi eklenen tarafi sayip degismesin (degisirse sunucu sifresiz sonuc doner)
        const row = list.find((x) => x.key === r.key);
        unknown.set(r.key, { username: r.username, row: r });
        overrides.set(r.key, { color: row.color, ...(overrides.get(r.key) || {}) });
      }
      if (!r.unknown && r.sent) reqIds.delete(r.key); // sunucu reddetti: duzeltilen satir yeni istektir
    }
    if (!armyMode) dropLines(okKeys);
    if (out.relationError) showFieldError(err, out.relationError);
    paint();
    return out.results.length > 0 && !rows.some((r) => !armyMode || r.error || errors.has(r.key) || r.signIn) && !out.relationError;
  }

  let asked = false;
  if (ta) ta.addEventListener('input', () => { asked = false; showFieldError(err, ''); paint(); });
  role.addEventListener('change', paint);

  const advanced = el('details.adv.pb-adv', {},
    el('summary', {}, t('Gelişmiş', 'Advanced')),
    el('label.field', {}, el('span', {}, t('Rol', 'Role')), role),
    armyMode ? null : el('label.check', {}, createGroups, el('span', {}, t('Olmayan grupları oluştur', 'Create missing groups'))),
    el('label.check', {}, canEdit, el('span', {}, t('Bu taraflar öğe ekleyebilir', 'These parties can add items'))));
  const body = el('div.stack.pb-body', {},
    el('p.small', {}, armyMode
      ? t('Ad ve renk ordunun kalır; kimseye bir şey açılmaz.', 'The army keeps its name and color; nothing is opened to anyone.')
      : t('Her satıra bir ad; isterseniz kullanici_adi:sifre:Görünen ad:kabine', 'One name per line; or username:password:Display name:cabinet')),
    ta, preview, note,
    armyMode ? null : el('div.pb-relation', {}, relation),
    advanced, err);

  await modal({
    title: armyMode ? t('Taraflara giriş aç', 'Create sign-ins for the parties') : t('Toplu taraf ekle', 'Bulk add parties'),
    body,
    wide: true,
    extraClass: 'pb-modal',
    autoFocusInput: !armyMode,
    // yapistirilan liste sormadan gitmesin (tekli pencereyle ayni kural; v24 duzeltme K8)
    outsideCloses: false,
    onDismiss: () => {
      if (asked || !(unknown.size || (ta && ta.value.trim()))) return true;
      asked = true;
      showFieldError(err, unknown.size ? askUnknownText() : askText());
      return false;
    },
    onOpen: (m) => { mctx = m; m.afterWork = paintFoot; paint(); },
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      { label: t('Ekle', 'Add'), kind: 'primary', onClick: submit },
    ],
  });
  await settleRows();
  return done.length ? { results: done, missingGroups: [...missing] } : null;

  // Sonucu bilinmeyen satirlar (K3): eklendiyse girisi ve sifresi sonuc tablosuna girer; yanit gelmezse arkada beklenir
  async function settleRows() {
    for (const { row } of unknown.values()) {
      const found = ({ data, known }) => ({
        ...row, ok: true, unknown: false, error: '', profile: data.profile || null, faction: data.faction || null, password: data.profile && known ? row.password : '',
      });
      const keep = (r) => { if (r.profile && r.password) remember(r.profile.id, r.password); return r; };
      try {
        const out = store.connected ? await peekCreate(row.payload, { timeoutMs: 4000 }) : null;
        if (out) { done.push(keep(found(out))); continue; }
      } catch { /* asagida beklenir */ }
      rescueCreate(row.payload, (out) => {
        const r = keep(found(out));
        toast(t('{n} eklenmiş; şifresi "Giriş bilgileri" penceresinde.', '{n} was added; its password is in "Sign-in details".', { n: r.displayName }), 'ok', 9000);
      });
    }
  }
}

