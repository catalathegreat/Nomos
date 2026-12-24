// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). "Taraf ekle" ve "Giriş ekle" pencerelerinin ortak
// alanlari ve kurallari (v24, docs/tasarim-v24/taraf-tasarim.md 4.1, 4.3, 4.5, 4.7).
import { store } from '../store.js';
import { el, clear, showFieldError } from '../ui.js';
import { svgIcon, fieldBox } from '../map.js';
import { syncOfflineControls } from '../offline.js';
import { freeUser, groupOpens } from '/shared/party.js';
import { ROLE_LABELS } from '/shared/schema.js';
import { t, pick, label, getLang } from '/shared/i18n.js';
import { profileByUser } from './party-send.js';
import { generatePassword, validateProfile } from './profiles.js';

const key = (v) => String(v || '').trim().toLocaleLowerCase('tr');
export const askText = () => t('Yazdıklarınız eklenmedi. Kapatmak için bir kez daha Esc.', 'What you typed was not added. Press Esc once more to close.');
export const askUnknownText = () => t('Son eklemenin sonucu bilinmiyor; eklendiyse giriş kartı açılır. Kapatmak için bir kez daha Esc.', 'The result of the last addition is unknown; if it was added, its sign-in card opens. Press Esc once more to close.');
export const unknownText = () => t('Sunucu yanıt vermedi, sonuç bilinmiyor. Yeniden basın; ikinci kez eklenmez.', 'The server did not respond, so the result is unknown. Press again; it will not be added twice.');
export const lostText = () => t('Yanıt gelmeden bağlantı koptu, sonuç bilinmiyor. Bağlantı gelince yeniden basın; ikinci kez eklenmez.', 'The connection dropped before the response, so the result is unknown. Press again when it is back; it will not be added twice.');
// Bulunan istegin ayarlari yenisine tasinmadi; gormeden gonderilmesin (v24 dogrulama V-1)
export const renewedText = (n) => t('{n} eklendi. Onun için seçtiğiniz ayarlar yenisine taşınmadı; denetleyip yeniden basın.', '{n} was added. The settings you chose for it were not carried over; check and press again.', { n });
export const offlineText = () => t('Bağlantı yok; hiçbir şey eklenmedi.', 'No connection; nothing was added.');

// Metin kutusunda ve renkte Enter = "Ekle ve yenisi". Istek surerken basilan Enter queue()'ya gider: ad o anda alinir
// (v24 duzeltme K2: yanit gelene kadar yazilanlar birbirine karisiyordu). Basili tutulan Enter sayilmaz. press(): dugmeye basar.
export function enterAdds(body, busy, press, queue) {
  body.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    const n = e.target;
    if (!n || n.tagName !== 'INPUT' || ['checkbox', 'color'].includes(n.getAttribute('type'))) return;
    e.preventDefault();
    if (e.repeat) return;
    if (busy()) queue(); else press();
  });
}

// Baglanti kopunca pencere acik kalir ve soyler; baglanti gelince dugmeler yeniden etkin. Istek surerken ya da sonucu
// bilinmezken (pending()) "hicbir sey eklenmedi" yazmaz. Doner: dinlemeyi birak
export function watchConnection(box, err, pending = () => false) {
  syncOfflineControls(box(), store.connected);
  return store.on('connection', () => {
    syncOfflineControls(box(), store.connected);
    const now = err.hidden ? '' : err.textContent;
    if (!store.connected) showFieldError(err, pending() ? lostText() : offlineText());
    else if (now === offlineText()) showFieldError(err, '');
    else if (now === lostText()) showFieldError(err, unknownText());
  });
}

// Kullanici adi, sifre, rol, kabine, yetki (Gelişmiş). prefix: data-field oneki ('np', 'na'); onChange(ne)
export function signInFields(prefix, onChange) {
  const user = el('input.input.mono', { maxlength: 64, autocomplete: 'off', spellcheck: 'false', dataset: { field: `${prefix}.user` } });
  const passId = `${prefix}-sifre`;
  const pass = el('input.input.mono', { id: passId, maxlength: 200, autocomplete: 'off', spellcheck: 'false', dataset: { field: `${prefix}.pass` } });
  const regen = el('button.icon-btn', {
    type: 'button', title: t('Yeni şifre üret', 'Generate a new password'), 'aria-label': t('Yeni şifre üret', 'Generate a new password'),
    onclick: () => freshPass(),
  }, svgIcon('shuffle'));
  const role = el('select.select', { dataset: { field: `${prefix}.role` } },
    el('option', { value: 'delegate' }, label(ROLE_LABELS.delegate)),
    el('option', { value: 'observer' }, t('{r} (yalnız bakar)', '{r} (view only)', { r: label(ROLE_LABELS.observer) })));
  const group = el('input.input', { maxlength: 120, autocomplete: 'off', placeholder: t('yok', 'none'), dataset: { field: `${prefix}.group` } });
  group.setAttribute('list', `${prefix}-kabineler`);
  const options = el('datalist', { id: `${prefix}-kabineler` });
  const canEdit = el('input', { type: 'checkbox', dataset: { field: `${prefix}.canEdit` } });
  const canEditRow = el('label.check', {}, canEdit, el('span', {}, t('Haritaya kendi notlarını ve işaretlerini ekleyebilir', 'Can add their own notes and markers to the map')));
  const groupNote = el('p.hint', { role: 'status', hidden: true });
  let touched = false;
  let made = ''; // son uretilen sifre (elle yazilandan ayirir)
  const freshPass = () => { made = generatePassword(); pass.value = made; };
  user.addEventListener('input', () => { touched = !!user.value.trim(); onChange('user'); });
  role.addEventListener('change', () => { paint(); onChange('role'); });
  group.addEventListener('input', () => { paint(); onChange('group'); });

  // yazilan ad var olan bir kabineyse o; degilse kabine girisle birlikte acilir
  const known = () => (store.raw.groups || []).find((g) => key(group.value) && (key(g.name) === key(group.value) || key(g.nameEn) === key(group.value))) || null;
  function paint() {
    canEditRow.hidden = role.value !== 'delegate';
    const g = known();
    const n = g ? groupOpens(store.raw, [g.id]).total : 0;
    const text = !key(group.value) ? ''
      : !g ? t('"{g}" kabinesi girişle birlikte açılır.', 'The cabinet "{g}" is created with the sign-in.', { g: group.value.trim() })
        : n ? t('{g} kabinesine açık {n} öğeyi hemen görür.', n === 1 ? 'It sees the {n} item open to {g} at once.' : 'It sees the {n} items open to {g} at once.', { g: pick(g, 'name'), n }) : '';
    groupNote.textContent = text;
    groupNote.hidden = !text;
  }
  function reset() {
    touched = false;
    user.value = '';
    freshPass();
    role.value = 'delegate';
    group.value = '';
    canEdit.checked = false;
    fillOptions();
    paint();
  }
  function fillOptions() {
    clear(options);
    for (const g of store.raw.groups || []) options.append(el('option', { value: pick(g, 'name') }));
  }
  const state = () => ({ user: touched ? user.value : '', pass: pass.value, role: role.value, group: group.value.trim(), canEdit: canEdit.checked });
  reset();
  return {
    user, pass, role, group, canEdit, known, reset,
    // Addan kullanici adi onerisi; kutuya dokunulduysa oneri durur
    suggest(name) { if (!touched) user.value = freeUser(name, store.raw.profiles, { lang: getLang() }); },
    untouched: () => !touched,
    state,
    // Sonucu sorulan istegin (old: state()) sifresi yeni istege gitmez (V-1): kullanici adi addan turedigi icin ayni sifre
    // bir tarafi otekinin yerine sokardi. Istek bulunmadiysa da uretilen sifre degisir (istek gec islenebilir); elle yazilan kalir.
    dropPass(old, found) { if (pass.value === old.pass && (found || pass.value === made)) freshPass(); },
    // Bulunan istekten beri degismeyen kutular bastaki haline doner. Doner: oneriden farkli bir secim birakildi mi
    renew(old) {
      let left = false;
      if (touched && user.value === old.user) { touched = false; user.value = ''; }
      if (role.value === old.role && role.value !== 'delegate') { role.value = 'delegate'; left = true; }
      if (group.value.trim() && group.value.trim() === old.group) { group.value = ''; left = true; }
      if (canEdit.checked && old.canEdit) { canEdit.checked = false; left = true; }
      fillOptions();
      paint();
      return left;
    },
    nodes: [
      el('div.party-grid', {}, fieldBox(t('Kullanıcı adı', 'Username'), user),
        el('div.field', {}, el('label.field-label', { for: passId }, el('span', {}, t('Şifre', 'Password'))), el('div.row', {}, pass, regen)),
        fieldBox(t('Rol', 'Role'), role), fieldBox(t('Kabine (grup)', 'Cabinet (group)'), group), options),
      groupNote, canEditRow,
    ],
    account: (displayName = '') => ({
      username: user.value.trim(), password: pass.value, role: role.value, canEdit: role.value === 'delegate' && canEdit.checked,
      groupIds: known() ? [known().id] : [], displayName, displayNameEn: '',
    }),
    newGroup: () => (key(group.value) && !known() ? { name: group.value.trim() } : null),
    // Gonderim oncesi denetim (bugunku metinler, validateProfile). Doner: null ya da { message, field }
    problem() {
      const p = validateProfile({ displayName: '-', username: user.value.trim(), password: pass.value });
      return p ? { message: p.message, field: p.field === 'password' ? pass : user } : null;
    },
    // Baska masa ayni adi az once aldiysa yeni oneri yazilir; kendiliginden eklenmez. Doner: metin ya da ''
    taken(payload, name) {
      if (touched || !payload || !payload.account || !profileByUser(payload.account.username)) return '';
      user.value = freeUser(name, store.raw.profiles, { lang: getLang() });
      return t('Bu ad az önce alındı; {u} önerildi.', 'That name was just taken; {u} is suggested.', { u: user.value });
    },
  };
}
