// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Taraf ve giris pencereleri (v24, docs/tasarim-v24/
// taraf-tasarim.md 6, 9, 11): ad degistir, rengi degistir, tarafi sil, girisi sil, girisi ayir, ordu ac.
// Silme iki ayri eylemdir ve onay dugmesi odakli gelmez. Ikon hicbir yolda silinmez.
import { store } from '../store.js';
import { op } from '../api.js';
import { el, modal, toast, guard, showFieldError, errorMessage, confirmBox } from '../ui.js';
import { fieldBox } from '../map.js';
import { concealAlso, intelItemsOf, openedTo, hasVisibleText } from '/shared/party.js';
import { recolorPlan } from '/shared/party-paint.js';
import { linksLostLine, partyLinks } from '../command-lost.js';
import { leftAlone } from '/shared/gov-players.js';
import { openGovDialog, ownerName } from '../gov-names.js';
import { t, pick } from '/shared/i18n.js';
import { atDesk, cardOf, cardName, dialogHead, footButtons, toneName, undoToast } from './party-ui.js';
import { changePassword, forgetPassword } from './profiles.js';

const rawFaction = (id) => (store.raw.factions || []).find((f) => f.id === id) || null;
const rawProfile = (id) => (store.raw.profiles || []).find((p) => p.id === id) || null;
const partiesOf = (f) => ({
  profiles: f && f.parties && Array.isArray(f.parties.profiles) ? f.parties.profiles : [],
  groups: f && f.parties && Array.isArray(f.parties.groups) ? f.parties.groups : [],
});
export const iconsOf = (factionId) => (store.raw.items || []).filter((it) => it.factionId === factionId).length;
const onlineIds = () => new Set(store.raw.online || []);
const orderedFactions = (ids) => ids.map(rawFaction).filter(Boolean).map((f) => f.name);

// Onay penceresi: ilk odak Vazgec'te; tehlikeli eylem odakli gelmez. run() false donerse ya da hata olursa pencere acik kalir.
// extra: { label, icon, run } ikinci (tehlikesiz) eylem
function dangerWindow({ title, card, sub = cardName(card), lines, content = [], okLabel, okField, run, extra = null }) {
  const err = el('div.form-error', { role: 'alert', hidden: true });
  const body = el('div.stack.party-confirm', {}, el('ul.party-lines', {}, ...lines.map((x) => el('li', {}, x))), ...content, err);
  return modal({
    title,
    body,
    extraClass: 'party-modal',
    autoFocusInput: false,
    onOpen: (ctx) => {
      dialogHead(ctx, { mark: card.mark, color: card.color, sub });
      const [no] = footButtons(ctx, [{ field: 'del.no' }, ...(extra ? [{ icon: extra.icon, field: 'del.extra' }] : []), { icon: 'trash', field: okField }]);
      no.focus();
    },
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      ...(extra ? [{ label: extra.label, onClick: () => ({ extra: true }) }] : []),
      {
        label: okLabel, kind: 'danger',
        onClick: async () => {
          showFieldError(err, '');
          try { await run(); return { done: true }; } catch (e) { showFieldError(err, errorMessage(e)); return false; }
        },
      },
    ],
  });
}

// SPEC-v44 3.5 (BR-06): silinince oyuncusuz kalan ulkeler. Pencerede satir, silindikten sonra bildirimde "Ülkeyi aç"
const namesText = (owners) => `${owners.slice(0, 3).map(ownerName).join(', ')}${owners.length > 3 ? t(' ve {n} ülke daha', ' and {n} more', { n: owners.length - 3 }) : ''}`;
const aloneText = (owners) => (!owners.length ? '' : t('{c} oyuncusuz kalır: ülke durumu durur, kendi girişi kalmaz. Aynı adla açılan yeni giriş kendiliğinden bağlanmaz.',
  '{c} is left without a player: the country status stays, but no sign-in plays it. A new sign-in with the same name is not linked by itself.', { c: namesText(owners) }));
export const aloneLine = (gone) => aloneText(leftAlone(store.raw, gone));
export function deletedToast(text, owners) {
  if (!owners.length) { toast(text, 'ok'); return; }
  toast(`${text}. ${t('{c} oyuncusuz kaldı; "Kim oynuyor?" satırından yeni tarafını seçin.', '{c} has no player now; pick its new party under "Who plays it?".', { c: namesText(owners) })}`, 'warn', 12000,
    { action: { label: t('Ülkeyi aç', 'Open the country'), onClick: () => openGovDialog(owners[0], { focus: 'gov.player.edit' }) } });
}

// ---------------------------------------------------------------- tarafi sil

// Taraf silinince gidecekler: butun girisleri, ordusu, iliskileri, lejant satiri. Ikonlar haritada kalir.
export function deletePlan(card) {
  const f = card.army ? rawFaction(card.factionId) : null;
  const on = onlineIds();
  const intel = f ? intelItemsOf(store.raw, partiesOf(f)) : [];
  const also = new Set();
  for (const id of intel) {
    const item = store.raw.items.find((it) => it.id === id);
    for (const x of concealAlso(store.raw, item, card.factionId)) also.add(x.name);
  }
  return {
    signIns: card.accounts.map((a) => a.id),
    online: card.accounts.filter((a) => on.has(a.id)).length,
    icons: f ? iconsOf(card.factionId) : 0,
    links: f ? partyLinks(store.raw.items, card.factionId) : 0, // SPEC-v25 5.15: komutanlik ikonlari kalir, baglari kalkar
    intel,
    concealAlso: [...also],
    shared: card.accounts.filter((a) => a.otherFactions.length).map((a) => ({ username: a.username, parties: orderedFactions(a.otherFactions) })),
  };
}

// Sira bozulmaz: once istihbaratla acilanlar kapanir (ordu silinince taraf uzerinden kapatilamaz), sonra ordu, en son
// girisler (geri alinmayan adim sonda). Yarida koparsa yeniden basilir: her adim o anki durumdan kurulur. Butun acilislar tek
// islemle kapanir (v24 duzeltme S-2: ikon ikon istek ortak islem butcesini tuketiyor, geri al sirasini dolduruyordu).
export async function runDeleteParty(card, { conceal = true, send = op } = {}) {
  if (card.army && rawFaction(card.factionId)) {
    if (conceal && intelItemsOf(store.raw, partiesOf(rawFaction(card.factionId))).length) await send('intel:conceal', { factionId: card.factionId, all: true });
    await send('faction:delete', { id: card.factionId });
  }
  for (const a of card.accounts) {
    if (!rawProfile(a.id)) continue;
    await send('profile:delete', { id: a.id });
    forgetPassword(a.id);
  }
}

export async function openDeleteParty(card) {
  if (!atDesk()) return;
  const plan = deletePlan(card);
  const name = cardName(card);
  const n = plan.signIns.length;
  const alone = leftAlone(store.raw, { profiles: plan.signIns });
  const conceal = plan.intel.length ? el('input', { type: 'checkbox', checked: true, dataset: { field: 'del.conceal' } }) : null;
  const lines = [
    n ? [t('{n} giriş silinir.', n === 1 ? '{n} sign-in is deleted.' : '{n} sign-ins are deleted.', { n }),
      plan.online ? t('{o} açık oturum hemen kapanır.', plan.online === 1 ? '{o} open session closes at once.' : '{o} open sessions close at once.', { o: plan.online }) : '',
      t('Girişler geri alınamaz.', 'Sign-ins cannot be undone.')].filter(Boolean).join(' ') : '',
    ...plan.shared.map((x) => t('@{u} aynı zamanda {p} tarafının girişi; o taraf da bu girişi kaybeder.', '@{u} is also a sign-in of {p}; that party loses it too.', { u: x.username, p: x.parties.join(', ') })),
    card.army ? (plan.icons
      ? t('Ordusu ve ilişkileri silinir; {n} ikon haritada kalır ama bir tarafa bağlı olmaz.',
        plan.icons === 1 ? 'Its army and relations are deleted; {n} icon stays on the map without a party.'
          : 'Its army and relations are deleted; {n} icons stay on the map without a party.', { n: plan.icons })
      : t('Ordusu ve ilişkileri silinir.', 'Its army and relations are deleted.')) : '',
    card.army ? (n ? t('Ctrl+Z orduyu ve ilişkileri getirir; girişler geri gelmez, esir kaydı dönmeyebilir.', 'Ctrl+Z brings back the army and relations; sign-ins do not come back, and prisoners held may not return.')
      : t('Ctrl+Z orduyu ve ilişkileri getirir; esir kaydı dönmeyebilir.', 'Ctrl+Z brings back the army and relations; prisoners held may not return.')) : '',
    linksLostLine(plan.links),
    aloneText(alone),
    card.legend ? t('Lejanttaki adı da kalkar.', 'Its name leaves the legend too.') : '',
  ].filter(Boolean);
  const content = [
    conceal ? el('label.check.party-check', {}, conceal, el('span', {},
      t('Önce bu tarafa istihbaratla açılan {n} ikonu kapat', plan.intel.length === 1 ? 'First conceal the {n} icon revealed to this party by intelligence' : 'First conceal the {n} icons revealed to this party by intelligence', { n: plan.intel.length }),
      el('small.hint', {}, [
        t('Silindikten sonra taraf üzerinden kapatılamaz.', 'After deletion this cannot be done through the party.'),
        plan.concealAlso.length ? t('Kapatınca {p} tarafı da kaybeder.', 'Concealing also takes it from {p}.', { p: plan.concealAlso.join(', ') }) : '',
      ].filter(Boolean).join(' ')))) : null,
    card.army ? el('p.hint', {}, t('İkonlar silinmez. Aynı adla yeniden eklenirse bilançoda iki ayrı satır olur.', 'Icons are not deleted. Adding the same name again makes two separate lines in the tally.')) : null,
  ];
  const r = await dangerWindow({
    title: t('"{n}" tarafı silinsin mi?', 'Delete the party "{n}"?', { n: name }),
    card, sub: '', lines, content, okLabel: t('Tarafı sil', 'Delete party'), okField: 'del.go',
    run: () => runDeleteParty(card, { conceal: !!conceal && conceal.checked }),
  });
  if (!r || !r.done) return;
  deletedToast(t('{n} silindi', '{n} deleted', { n: name }), alone);
  focusPanel();
}

// Kart silinince odak govdeye dusmesin (K11): "Taraf ekle" dugmesine gider
function focusPanel() {
  setTimeout(() => {
    const a = document.activeElement;
    if (a && a !== document.body && a.isConnected) return;
    const next = document.querySelector('[data-field="act.addProfile"]');
    if (next) next.focus({ preventScroll: true });
  }, 60);
}

// Az once eklenen taraflarin hepsi (bildirimdeki "Kaldır"); henuz ikonu ve istihbarati olmayan taraflar icin kisa pencere
export async function openDeleteParties(list) {
  if (!atDesk() || !list.length) return;
  const n = list.reduce((sum, c) => sum + c.accounts.length, 0);
  const alone = leftAlone(store.raw, { profiles: list.flatMap((c) => c.accounts.map((a) => a.id)) });
  const lines = [
    list.map(cardName).join(', '),
    n ? t('{n} giriş silinir. Girişler geri alınamaz.', n === 1 ? '{n} sign-in is deleted. Sign-ins cannot be undone.' : '{n} sign-ins are deleted. Sign-ins cannot be undone.', { n }) : '',
    t('Orduları ve ilişkileri silinir; ikonları haritada kalır.', 'Their armies and relations are deleted; their icons stay on the map.'),
    linksLostLine(list.reduce((sum, c) => sum + (c.army ? partyLinks(store.raw.items, c.factionId) : 0), 0)),
    aloneText(alone),
  ].filter(Boolean);
  const r = await dangerWindow({
    title: t('{n} taraf silinsin mi?', 'Delete {n} parties?', { n: list.length }),
    card: { mark: String(list.length), color: '#334155' }, sub: '', lines, okLabel: t('Tarafları sil', 'Delete parties'), okField: 'del.go',
    run: async () => { for (const c of list) { const now = cardOf(c.id); if (now) await runDeleteParty(now); } },
  });
  if (!r || !r.done) return;
  deletedToast(t('{n} taraf silindi', '{n} parties deleted', { n: list.length }), alone);
  focusPanel();
}

// ---------------------------------------------------------------- girisi sil, girisi ayir

const openedLine = (id) => {
  const n = openedTo(store.raw, id);
  return n ? t('Bu girişe açılmış {n} öğe, aynı adla açacağınız yeni girişe geçmez. Şifre unutulduysa silmeyin, yalnız şifreyi değiştirin.',
    n === 1 ? 'The {n} item open to this sign-in does not pass to a new one with the same name. If the password was forgotten, do not delete; only change the password.'
      : 'The {n} items open to this sign-in do not pass to a new one with the same name. If the password was forgotten, do not delete; only change the password.', { n }) : '';
};

export async function openDeleteSignIn(card, a) {
  if (!atDesk()) return;
  const last = card.accounts.length <= 1;
  const alone = leftAlone(store.raw, { profiles: [a.id] });
  const lines = [
    onlineIds().has(a.id) ? t('Açık oturumu hemen kapanır. Geri alınamaz.', 'Its open session closes at once. Cannot be undone.') : t('Geri alınamaz.', 'Cannot be undone.'),
    openedLine(a.id),
    a.otherFactions.length ? t('{p} tarafının da girişi; o taraf da kaybeder.', 'It is also a sign-in of {p}; that party loses it too.', { p: orderedFactions(a.otherFactions).join(', ') }) : '',
    !last ? '' : card.army ? t('Tarafın son girişi: kart ve ordusu kalır, Kriz Masası oynatır.', 'The last sign-in of the party: the card and its army stay, played by the Crisis Staff.')
      : t('Ordusu yok; taraf listeden kalkar.', 'It has no army; the party leaves the list.'),
    aloneText(alone),
  ].filter(Boolean);
  const r = await dangerWindow({
    title: t('@{u} girişi silinsin mi?', 'Delete the sign-in @{u}?', { u: a.username }),
    card, lines, okLabel: t('Girişi sil', 'Delete sign-in'), okField: 'del.go',
    extra: { label: t('Yalnız şifreyi değiştir', 'Only change the password'), icon: 'key' },
    run: async () => { await op('profile:delete', { id: a.id }); forgetPassword(a.id); },
  });
  if (r && r.extra) { const p = rawProfile(a.id); if (p) await changePassword(p); } else if (r && r.done) { deletedToast(t('Giriş silindi', 'Sign-in deleted'), alone); focusPanel(); }
}

// Girisi ordudan ayir: hesap kalir, yalniz bag kalkar (geri alinir). Acilmis istihbarat kapanmaz, sayisi yazar.
export async function openUnlinkSignIn(factionId, a) {
  if (!atDesk()) return;
  const card = cardOf(factionId);
  const f = rawFaction(factionId);
  if (!card || !f) return;
  const open = intelItemsOf(store.raw, { profiles: [a.id], groups: [] }).length;
  const ok = await modal({
    title: t('@{u} girişi {p} tarafından ayrılsın mı?', 'Detach the sign-in @{u} from {p}?', { u: a.username, p: cardName(card) }),
    body: el('div.stack.party-confirm', {}, el('ul.party-lines', {},
      el('li', {}, t('Giriş silinmez: ordusuz bir taraf olarak kendi kartında kalır. Geri alınabilir.', 'The sign-in is not deleted: it stays on its own card as a party without an army. Can be undone.')),
      open ? el('li', {}, t('İstihbaratla açılmış {n} ikon bu girişe açık kalır.', open === 1 ? '{n} icon revealed by intelligence stays open to it.' : '{n} icons revealed by intelligence stay open to it.', { n: open })) : null)),
    extraClass: 'party-modal',
    autoFocusInput: false,
    onOpen: (ctx) => {
      dialogHead(ctx, { mark: card.mark, color: card.color, sub: cardName(card) });
      footButtons(ctx, [{ field: 'del.no' }, { field: 'del.go' }])[0].focus();
    },
    actions: [{ label: t('Vazgeç', 'Cancel'), value: null }, { label: t('Ayır', 'Detach'), kind: 'primary', value: true }],
  });
  if (ok !== true) return;
  if (!rawFaction(factionId)) return;
  // yalniz bu giris cikar: arada oteki masanin ekledigi giris dusmesin (v24 duzeltme S-5)
  const r = await guard(op('faction:update', { id: factionId, patch: { links: { remove: { profiles: [a.id] } } } }));
  if (r !== undefined) undoToast(t('@{u} ayrıldı', '@{u} detached', { u: a.username }));
}

// ---------------------------------------------------------------- ad, renk, ordu

// Gorunen adi ordu adiyla ayni olan girisler sorulur; digerleri hic yazilmaz (13.3: ordu adi kendiliginden tasinmaz)
export async function openRenameParty(card) {
  if (!atDesk()) return;
  const cur = card.name;
  const input = el('input.input', { maxlength: 120, autocomplete: 'off', dataset: { field: 'rn.name' } });
  input.value = cur;
  const err = el('div.form-error', { role: 'alert', hidden: true });
  const twins = card.army ? card.accounts.filter((a) => a.name === cur) : [];
  const boxes = twins.map((a) => ({ a, input: el('input', { type: 'checkbox', checked: true, dataset: { field: `rn.${a.id}` } }) }));
  const body = el('div.stack', {},
    fieldBox(t('Taraf adı', 'Party name'), input, t('Kullanıcı adı değişmez.', 'The username does not change.')), err,
    ...boxes.map((b) => el('label.check', {}, b.input, el('span', {}, t('@{u} girişinin görünen adı da değişsin', 'Also change the display name of @{u}', { u: b.a.username })))));
  body.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.target !== input) return;
    e.preventDefault();
    const btn = body.closest('.modal') && body.closest('.modal').querySelector('.modal-foot .btn.primary');
    if (btn && !btn.disabled) btn.click();
  });
  const r = await modal({
    title: t('Adı değiştir', 'Rename'),
    body,
    extraClass: 'party-modal',
    onOpen: (ctx) => {
      dialogHead(ctx, { mark: card.mark, color: card.color, sub: cardName(card) });
      footButtons(ctx, [{ field: 'rn.no' }, { field: 'rn.go' }]);
    },
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('Kaydet', 'Save'), kind: 'primary',
        onClick: async () => {
          const v = input.value.trim();
          if (!hasVisibleText(v)) { showFieldError(err, t('Tarafın adını yazın.', 'Enter the party\'s name.'), input); return false; }
          const picked = boxes.filter((b) => b.input.checked).map((b) => b.a.id);
          try {
            if (card.army) await op('party:update', { factionId: card.factionId, patch: { name: v }, profileIds: picked });
            else await op('profile:update', { id: card.profileId, patch: { displayName: v, displayNameEn: '' } });
            return { name: v, picked: picked.length };
          } catch (e) { showFieldError(err, errorMessage(e), input); return false; }
        },
      },
    ],
  });
  if (!r || !r.name || r.name === cur) return;
  if (!card.army) toast(t('Ad değişti: {n}. Ordusuz tarafta ad geri alınmaz.', 'Renamed: {n}. Without an army the name cannot be undone.', { n: r.name }), 'ok');
  else undoToast(t('Ad değişti: {n}', 'Renamed: {n}', { n: r.name }));
}

// "2 ülke, 3 il, 5 çizim" (shared/party-paint.js wornCounts; sunucunun yaniti da ayni alanlari tasir); hicbiri yoksa ''
export function wornText({ countries = 0, provinces = 0, shapes = 0 } = {}) {
  return [
    countries && t('{k} ülke', countries === 1 ? '{k} country' : '{k} countries', { k: countries }),
    provinces && t('{k} il', provinces === 1 ? '{k} province' : '{k} provinces', { k: provinces }),
    shapes && t('{k} çizim', shapes === 1 ? '{k} drawing' : '{k} drawings', { k: shapes }),
  ].filter(Boolean).join(', ');
}

// Kartta renk: ordu, hala eski rengi tasiyan ikonlar, cizimler, iller ve ulkeler, eski rengi tasiyan girisler, varsa lejant satiri.
// Elle boyanan kalir.
export async function recolorParty(card, color) {
  if (!atDesk() || color === card.color) return;
  if (!card.army) {
    const r = await guard(op('profile:update', { id: card.profileId, patch: { color } }));
    if (r === undefined) return;
    const worn = wornText(r || {});
    toast(t('{n}: {c}{w}. Ordusuz tarafta renk geri alınmaz.', '{n}: {c}{w}. Without an army the color cannot be undone.',
      { n: cardName(card), c: toneName(color), w: worn ? ` · ${t('{w} boyandı', '{w} repainted', { w: worn })}` : '' }), 'ok');
    return;
  }
  if (recolorPlan(store.raw, card.factionId).tooBig) {
    const ok = await confirmBox(t('Bu tarafın ikonları, çizimleri ve ülkeleri geri alma sırasına sığmayacak kadar çok; renk değişirse geri alınamaz. Değişsin mi?',
      'This party has too many icons, drawings and countries for the undo history; the color change could not be undone. Change it anyway?'), { okLabel: t('Rengi değiştir', 'Change color') });
    if (!ok) return;
  }
  const r = await guard(op('party:update', { factionId: card.factionId, patch: { color } }));
  if (r === undefined) return;
  const n = (r && r.painted) || 0;
  const what = [n && t('{k} ikon', n === 1 ? '{k} icon' : '{k} icons', { k: n }), wornText(r || {})].filter(Boolean).join(', ');
  undoToast(`${cardName(card)}: ${toneName(color)}${what ? ` · ${t('{w} boyandı', '{w} repainted', { w: what })}` : ''}`);
}

// "Giriş rengi farklı · Eşitle": girisin kendi kaydi tarafin rengini alir. Bildirim kisa durur: telefonda alttaki girisin
// Esitle satirini orter
const MATCH_MS = 5000;
export async function matchSignInColor(card, a) {
  if (!atDesk()) return;
  const r = await guard(op('party:update', { factionId: card.factionId, profileIds: [a.id], patch: { color: card.color } }));
  if (r !== undefined) undoToast(t('Giriş rengi eşitlendi', 'The sign-in color now matches'), MATCH_MS);
}

// "Girişin adı farklı · Eşitle": delegenin gordugu ad tarafin adini alir. Iki Esitle de geri alinir (Ctrl+Z)
export async function matchSignInName(card, a) {
  if (!atDesk()) return;
  const r = await guard(op('party:update', { factionId: card.factionId, profileIds: [a.id], patch: { name: card.name } }));
  if (r !== undefined) undoToast(t('Girişin adı eşitlendi', 'The sign-in name now matches'), MATCH_MS);
}

// Ordusuz tarafa ordu: adi ve rengi girisinden, bagi birlikte (geri alinir)
export async function openArmyFor(card) {
  if (!atDesk()) return;
  const r = await guard(op('faction:create', { faction: { name: card.name, color: card.color, parties: { profiles: [card.profileId], groups: [] } } }));
  if (r === undefined) return;
  undoToast(t('{n} için ordu açıldı', 'Army opened for {n}', { n: cardName(card) }));
  return r && r.faction ? r.faction.id : '';
}

// Tek iliski (bugunku faction:relation)
export async function setRelation(card, other, relation, relationName) {
  if (!atDesk()) return;
  const r = await guard(op('faction:relation', { a: card.factionId, b: other.factionId, relation }));
  if (r !== undefined) undoToast(t('{a} ile {b}: {r}', '{a} and {b}: {r}', { a: cardName(card), b: cardName(other), r: relationName }));
}

export const groupNames = (ids) => ids.map((id) => (store.raw.groups || []).find((g) => g.id === id)).filter(Boolean).map((g) => pick(g, 'name'));
