// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Taraflar sekmesinin kart listesi ve ayrintisi (v24,
// docs/tasarim-v24/taraf-tasarim.md 3.1 ve 3.2). Kart masadaki ulke plakasi gibidir: solda dolu kimlik rengi ve iki harf,
// sagda ad ve tek alt satir. Kartin yapisi ve siniflari public/css/sections.css ile ayni (.party-card ...).
// Satira basinca ayrinti acilir; renk on yuzde sorulmaz: katli "Gelişmiş: renk" satirindadir, plaka ve "Rengi değiştir" onu
// acik getirir (v38 T2; tek dokunusla yanlis boyama olmasin).
import { store } from '../store.js';
import { el } from '../ui.js';
import { svgIcon, popupMenu } from '../map.js';
import { markWrite, offlineMenuItem } from '../offline.js';
import { setIdColor } from '../idbadge.js';
import { recolorCounts } from '/shared/party.js';
import { recolorPlan } from '/shared/party-paint.js';
import { relationOf, DEFAULT_RELATION } from '/shared/units.js';
import { ROLE_LABELS } from '/shared/schema.js';
import { t, pick, label, getLang } from '/shared/i18n.js';
import { atDesk, cardsNow, cardName, markBadge, toneField, toneName, relationSummary, relationLabel } from './party-ui.js';
import { relationRow } from './party-relation.js';
import { partyCommandCounts } from '../command-lost.js';
import { openSignInDialog } from './party-dialog.js';
import { placeCommandButton } from './party-place.js';
import {
  openDeleteParty, openRenameParty, openUnlinkSignIn, recolorParty, wornText, matchSignInColor, matchSignInName, openArmyFor, setRelation, iconsOf, groupNames,
} from './party-delete.js';

// Acik kart, acik renk secici, acik giris ayari, acik iliski listesi: yalniz bu sekmede, kayda yazilmaz
const ui = { card: '', color: '', login: '', rels: '' };
const accountName = (a) => (getLang() === 'en' ? (a.nameEn || a.name) : a.name);
const roleName = (role) => label(ROLE_LABELS[role]) || role;

// Panel her yamada bastan kurulur. Oge ve ulke degisikligi yalniz acik kartin sayilarini etkiler (cizim ve ulkeler renk satiri acikken): onlar
// degismediyse cizilmez
export function itemsSignature() {
  if (!ui.card) return '';
  const c = recolorCounts(store.raw, ui.card, { size: false });
  const k = partyCommandCounts(store.raw.items, ui.card);
  const w = ui.color === ui.card ? recolorPlan(store.raw, ui.card, { size: false }) : {};
  return `${ui.card}|${c.follow}|${c.manual}|${k.commands}|${k.linked}|${w.countries}|${w.provinces}|${w.shapes}`;
}

// Yeni eklenen kart gorunur yere gelir
export function revealParty(id) {
  setTimeout(() => {
    const root = document.getElementById('panel-profiles');
    const node = root && [...root.querySelectorAll('.party-card')].find((n) => n.dataset.id === id);
    if (node && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest' });
  }, 60);
}

// Alt satir: "@kullanici · 0/1 çevrimiçi", "2 giriş · 1/2 çevrimiçi", "Gözlemci · 0/1 çevrimiçi", "Kabine A üyeleri girer"
export function cardSub(card, online) {
  const n = card.accounts.length;
  if (!n) {
    if (card.status === 'shared') return t('Ayrıca {n} görür', '{n} also sees this', { n: card.alsoSees.map(accountName).join(', ') });
    if (card.status === 'group') return t('{g} üyeleri girer', 'Members of {g} sign in', { g: card.groups.map((g) => pick(g, 'name')).join(', ') });
    return t('Kriz Masası oynatır', 'Played by the Crisis Staff');
  }
  const on = card.accounts.filter((a) => online.has(a.id)).length;
  const who = n > 1 ? t('{n} giriş', '{n} sign-ins', { n }) : card.accounts[0].role === 'observer' ? roleName('observer') : `@${card.accounts[0].username}`;
  return t('{w} · {o}/{n} çevrimiçi', '{w} · {o}/{n} online', { w: who, o: on, n });
}

// Kart tek satir kalsin: uzun kullanici adi kesilir, sayi her zaman gorunur (tam metin title'da)
function subLine(text) {
  const at = text.lastIndexOf(' · ');
  if (at < 0) return el('span.party-sub', {}, text);
  return el('span.party-sub.two', { title: text }, el('span.party-sub-who', {}, text.slice(0, at)), el('span.party-sub-n', {}, text.slice(at)));
}

// ctx: { online: Set, rerender(), profileMenu(anchor, p, card), profileDetail(p, id), signInCard(p), tools: { actions(card), cardMenu(card) } }
export function partyCardList(cards, ctx) {
  if (ui.card && !cards.some((c) => c.id === ui.card)) ui.card = '';
  const box = el('div.party-list', { role: 'list' });
  for (const card of cards) box.append(partyCard(card, ctx));
  return box;
}

function partyCard(card, ctx) {
  const open = ui.card === card.id;
  const name = cardName(card);
  const bodyId = `party-body-${card.id}`;
  const toggle = () => {
    ui.card = open ? '' : card.id;
    ui.color = '';
    ui.login = '';
    ctx.rerender();
    if (!open) revealParty(card.id); // ayrinti ekranin altinda acilmasin
  };
  const plate = setIdColor(markWrite(el('button.party-plate', {
    type: 'button', dataset: { field: `plk.${card.id}` }, title: t('Rengi değiştir', 'Change color'), 'aria-label': t('{n}: rengi değiştir', '{n}: change color', { n: name }),
    'aria-expanded': open && ui.color === card.id ? 'true' : 'false',
    onclick: (e) => {
      e.stopPropagation();
      ui.color = open && ui.color === card.id ? '' : card.id;
      ui.card = card.id;
      ctx.rerender();
    },
  }, card.mark)), card.color);
  const main = el('button.party-open', {
    type: 'button', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': open ? bodyId : undefined, dataset: { field: `card.${card.id}` },
    onclick: (e) => { e.stopPropagation(); toggle(); },
  }, el('span.party-name', {}, name), card.status === 'none' ? null : subLine(cardSub(card, ctx.online)));
  const text = el('div.party-text', {}, main,
    card.status === 'none' ? markWrite(el('button.btn.sm', { type: 'button', dataset: { field: `add.${card.id}` }, onclick: (e) => { e.stopPropagation(); openSignInDialog(card.id); } },
      svgIcon('plus'), ` ${t('Giriş ekle', 'Add sign-in')}`)) : null);
  const more = el('button.icon-btn.more-btn', {
    type: 'button', dataset: { field: `more.${card.id}` }, title: t('Taraf işlemleri', 'Party actions'), 'aria-label': t('{n}: taraf işlemleri', '{n}: party actions', { n: name }),
    onclick: (e) => { e.stopPropagation(); cardMenu(e.currentTarget, card, ctx); },
  }, svgIcon('dots'));
  // kartin geri kalan yeri de acar (fare ve dokunma); klavye ve ekran okuyucu ad dugmesini kullanir
  const node = setIdColor(el(`div.party-card${open ? '.open' : ''}`, { role: 'listitem', dataset: { id: card.id } },
    el('div.party-head', { onclick: toggle }, plate, text, el('div.party-end', {}, svgIcon('caretRight', 'party-caret'), more))), card.color);
  if (open) node.append(cardBody(card, bodyId, ctx));
  return node;
}

function cardMenu(anchor, card, ctx) {
  const w = (it) => offlineMenuItem(it, store.connected);
  popupMenu(anchor, [
    w({ label: t('Adı değiştir…', 'Rename…'), icon: 'edit', onClick: () => openRenameParty(card) }),
    w({ label: t('Rengi değiştir', 'Change color'), icon: 'palette', onClick: () => showColors(card, ctx) }),
    card.army && w({ label: t('Giriş ekle…', 'Add sign-in…'), icon: 'key', onClick: () => openSignInDialog(card.id) }),
    ...ctx.tools.cardMenu(card).map(w),
    // SPEC-v25 7.1
    card.army && { label: t('Bu tarafın bütün birliklerini seç', 'Select all units of this party'), icon: 'users', onClick: () => commandModule('unit-actions').then((m) => m.selectPartyUnits(card.factionId)) },
    { sep: true },
    w({ label: t('Tarafı sil…', 'Delete party…'), icon: 'trash', danger: true, onClick: () => openDeleteParty(card) }),
  ], { align: 'right' });
}

// Plakanin yaptigi (dokunmatikte plakanin ipucu gorunmez): kart ve "Gelişmiş: renk" acilir, odak secili tonda
function showColors(card, ctx) {
  ui.card = card.id;
  ui.color = card.id;
  ctx.rerender();
  revealParty(card.id);
  setTimeout(() => {
    const root = document.getElementById('panel-profiles');
    const box = root && [...root.querySelectorAll('.party-card')].find((n) => n.dataset.id === card.id);
    const on = box && ([...box.querySelectorAll('input')].find((n) => n.checked && (n.dataset.field || '').startsWith('sw.')));
    if (on) on.focus({ preventScroll: true });
  }, 60);
}

// SPEC-v41 1: "Ülkesi" satiri tembel gelir (ulke durumu modulleri kart listesini agirlastirmasin); yuklendikten sonra aninda cizilir
let countryRow = null;
function countrySlot(card) {
  if (!card.army) return null;
  const draw = () => countryRow(card.factionId);
  if (countryRow) return draw();
  const slot = el('div');
  import('./party-country.js').then((m) => { countryRow = m.partyCountryRow; const row = draw(); if (row) slot.append(row); }).catch((e) => console.error('[taraf] ulke satiri yuklenemedi', e));
  return slot;
}

function cardBody(card, id, ctx) {
  const body = el('div.party-body', { id, role: 'group', 'aria-label': cardName(card) });
  body.append(el('p.party-facts', {}, factsLine(card)));
  const country = countrySlot(card);
  if (country) body.append(country);
  const commands = commandsLine(card);
  if (commands) body.append(commands);
  if (card.accounts.length || card.alsoSees.length || card.status !== 'none') body.append(loginsBlock(card, ctx));
  const rel = relationsBlock(card);
  if (rel) body.append(rel);
  body.append(colorBlock(card));
  body.append(actionsRow(card, ctx));
  return body;
}

function colorBlock(card) {
  const id = `party-color-${card.id}`;
  const { follow, manual } = card.army ? recolorCounts(store.raw, card.factionId, { size: false }) : { follow: 0, manual: 0 };
  const note = follow
    ? t('Değişince {n} ikon, giriş ve ordu birlikte boyanır{e}.', follow === 1 ? 'Changing it repaints {n} icon, the sign-in and the army together{e}.' : 'Changing it repaints {n} icons, the sign-in and the army together{e}.',
      { n: follow, e: manual ? t('; elle boyanan {k} ikon olduğu gibi kalır', manual === 1 ? '; {k} hand-painted icon stays as it is' : '; {k} hand-painted icons stay as they are', { k: manual }) : '' })
    : manual ? t('Giriş ve ordu bu rengi taşır; elle boyanan {k} ikon olduğu gibi kalır.', manual === 1 ? 'The sign-in and the army carry this color; {k} hand-painted icon stays as it is.' : 'The sign-in and the army carry this color; {k} hand-painted icons stay as they are.', { k: manual })
      : card.army ? t('Giriş ve ordu bu rengi taşır.', 'The sign-in and the army carry this color.') : '';
  // v38 T2: katli "Gelişmiş: renk"; ozette ton adi (hex yazilmaz). Tonlar yalniz acilinca kurulur
  const inner = el('div.stack.party-color');
  const box = el('details.adv.party-adv', { open: ui.color === card.id },
    el('summary', { dataset: { field: `clr.${card.id}` } }, el('b', {}, t('Gelişmiş: renk', 'Advanced: color')), el('span.hint', {}, toneName(card.color))),
    inner);
  const fill = () => {
    if (inner.childNodes.length) return;
    const tones = toneField({ color: card.color, selfId: card.id, key: card.id, labelledBy: id, write: markWrite, onPick: (hex) => recolorParty(card, hex) });
    inner.append(el('span.party-label', { id }, t('Renk', 'Color')), tones.node);
    if (note) inner.append(el('p.hint', {}, note));
    const worn = wornText(recolorPlan(store.raw, card.id, { size: false }));
    if (worn) inner.append(el('p.hint', { dataset: { field: 'party.worn' } }, t('Bu tarafın renginde duranlar da boyanır: {w}.', 'Also repainted, because they carry this party\'s color: {w}.', { w: worn })));
  };
  if (ui.color === card.id) fill();
  box.addEventListener('toggle', () => {
    if (box.open) { ui.color = card.id; fill(); } else if (ui.color === card.id && box.isConnected) ui.color = '';
  });
  return box;
}

function factsLine(card) {
  const icons = card.army ? iconsOf(card.factionId) : 0;
  return [
    !card.army ? t('Ordusu yok, savaşta yer almaz', 'No army, takes no part in war')
      : icons ? t('Ordusu var, {n} ikon', icons === 1 ? 'Has an army, {n} icon' : 'Has an army, {n} icons', { n: icons }) : t('Ordusu var', 'Has an army'),
    card.status === 'none' ? t('Kriz Masası oynatır', 'played by the Crisis Staff') : '',
    card.status === 'group' ? t('{g} üyeleri bu tarafın girişi sayılır', 'members of {g} count as its sign-ins', { g: card.groups.map((g) => pick(g, 'name')).join(', ') }) : '',
    [...new Set(card.accounts.flatMap((a) => groupNames(a.groupIds)))].join(', '),
    card.legend ? t('lejantta', 'in the legend') : '',
  ].filter(Boolean).join(' · ');
}

// SPEC-v25 5.8: tarafin komutanliklari; basinca Harita sekmesindeki agaca gider. Modul tembel yuklenir (kart listesi hafif kalsin)
const commandModule = (name) => import(name === 'unit-actions' ? '../unit-actions.js' : './command-tree.js');

function commandsLine(card) {
  if (!card.army) return null;
  const k = partyCommandCounts(store.raw.items, card.factionId);
  if (!k.commands) return null;
  return el('button.btn.sm.ghost.party-commands', {
    type: 'button', dataset: { field: `cmds.${card.id}` }, title: t('Komutanlık ağacını göster', 'Show the command tree'),
    onclick: () => commandModule('command-tree').then((m) => m.showCommandTree(card.factionId)),
  }, svgIcon('flag'), ` ${t('{n} komutanlık, {k} bağlı birlik', k.commands === 1 ? '{n} command, {k} attached' : '{n} commands, {k} attached', { n: k.commands, k: k.linked })}`);
}

function loginsBlock(card, ctx) {
  const list = el('ul.party-logins');
  for (const a of card.accounts) list.append(loginRow(card, a, ctx));
  for (const a of card.alsoSees) {
    list.append(el('li', {}, el('span.party-login-text', {}, t('Ayrıca {n} görür', '{n} also sees this', { n: accountName(a) })),
      markWrite(el('button.icon-btn', {
        type: 'button', title: t('Bu taraftan ayır', 'Detach from this party'), 'aria-label': t('{n}: bu taraftan ayır', '{n}: detach from this party', { n: accountName(a) }),
        onclick: () => openUnlinkSignIn(card.factionId, { ...a, username: usernameOf(a.id) }),
      }, svgIcon('x')))));
  }
  return el('div.party-logins-box', {},
    el('span.party-label', {}, t('Girişler', 'Sign-ins')),
    list.childNodes.length ? list : null,
    card.accounts.length ? el('p.hint', {}, t('Aynı kartla birden çok delege girebilir.', 'Several delegates can sign in with the same card.')) : null,
    card.army ? (card.status === 'none' ? null : addButton(card)) : el('p.hint', {}, t('İkinci giriş için önce ordu açın; girişler orduda toplanır.', 'To add a second sign-in, open an army first; sign-ins gather under the army.')));
}

const usernameOf = (id) => { const p = store.raw.profiles.find((x) => x.id === id); return p ? p.username : ''; };

const addButton = (card) => markWrite(el('button.btn.sm', { type: 'button', dataset: { field: `add.${card.id}` }, onclick: () => openSignInDialog(card.id) },
  svgIcon('plus'), ` ${t('Giriş ekle', 'Add sign-in')}`));

function loginRow(card, a, ctx) {
  const p = store.raw.profiles.find((x) => x.id === a.id);
  const on = ctx.online.has(a.id);
  const open = ui.login === a.id;
  const detailId = `party-login-${a.id}`;
  const shown = accountName(a) === cardName(card) ? '' : accountName(a);
  const sub = [shown, roleName(a.role), a.role === 'delegate' && a.canEdit ? t('öğe ekleyebilir', 'can add items') : '', on ? t('çevrimiçi', 'online') : t('çevrimdışı', 'offline')].filter(Boolean).join(' · ');
  const li = el('li.party-login', { dataset: { id: a.id } },
    el('div.party-login-row', {},
      el(`span.online-dot${on ? '.on' : ''}`, { 'aria-hidden': 'true' }),
      el('button.party-login-open', {
        type: 'button', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': open ? detailId : undefined, dataset: { field: `login.${a.id}` },
        title: t('Kabine ve yetki ayarları', 'Cabinet and permission settings'), onclick: () => { ui.login = open ? '' : a.id; ctx.rerender(); },
      }, el('b', {}, `@${a.username}`), el('span.party-sub', {}, sub)),
      el('button.icon-btn', {
        type: 'button', title: t('Giriş kartı', 'Sign-in card'), 'aria-label': t('@{u}: giriş kartı', '@{u}: sign-in card', { u: a.username }), dataset: { field: `key.${a.id}` },
        onclick: () => ctx.signInCard(p),
      }, svgIcon('key')),
      el('button.icon-btn.more-btn', {
        type: 'button', title: t('Giriş işlemleri', 'Sign-in actions'), 'aria-label': t('@{u}: giriş işlemleri', '@{u}: sign-in actions', { u: a.username }), dataset: { field: `acc.${a.id}` },
        onclick: (e) => ctx.profileMenu(e.currentTarget, p, card),
      }, svgIcon('dots'))));
  if (a.otherFactions.length) {
    const names = a.otherFactions.map((id) => (store.raw.factions || []).find((f) => f.id === id)).filter(Boolean).map((f) => f.name);
    li.append(el('p.hint.party-login-note', {}, t('{p} tarafının girişi de bu.', 'It is also the sign-in of {p}.', { p: names.join(', ') })));
  }
  if (a.colorDiffers) {
    li.append(el('p.hint.party-login-note', {}, t('Giriş rengi farklı', 'The sign-in color differs'), ' · ',
      markWrite(el('button.btn.sm.ghost', { type: 'button', dataset: { field: `eq.${a.id}` }, onclick: () => matchSignInColor(card, a) }, t('Eşitle', 'Match')))));
  }
  // tek girisli tarafta delegenin gordugu ad tarafin adi degilse (kutu isaretlenmeden ya da ayarlardan verilmis ad, K6)
  if (card.army && card.accounts.length === 1 && a.name !== card.name) {
    li.append(el('p.hint.party-login-note', {}, t('Girişin adı farklı: delege {n} görür', 'The sign-in name differs: delegates see {n}', { n: accountName(a) }), ' · ',
      markWrite(el('button.btn.sm.ghost', { type: 'button', dataset: { field: `eqn.${a.id}` }, onclick: () => matchSignInName(card, a) }, t('Eşitle', 'Match')))));
  }
  if (open && p) li.append(ctx.profileDetail(p, detailId));
  return li;
}

function relationsBlock(card) {
  const others = card.army ? cardsNow().filter((c) => c.army && c.id !== card.id) : [];
  if (!others.length) return null;
  const value = (o) => relationOf(store.raw.relations, card.factionId, o.factionId);
  const rows = el('div.stack.party-rel-rows');
  const box = el('details.adv.party-adv', { open: ui.rels === card.id },
    el('summary', { dataset: { field: `rels.${card.id}` } }, el('b', {}, t('İlişkiler', 'Relations')),
      el('span.hint', {}, relationSummary(others.map((o) => ({ name: cardName(o), relation: value(o) }))))), rows);
  const fill = () => {
    if (rows.childNodes.length) return;
    for (const o of others) {
      rows.append(relationRow({
        id: `rel.${card.factionId}.${o.factionId}`, name: cardName(o), badges: [markBadge(o.mark, o.color)], value: value(o) || DEFAULT_RELATION, write: markWrite,
        onPick: (k) => setRelation(card, o, k, relationLabel(k)),
      }));
    }
  };
  if (ui.rels === card.id) fill();
  box.addEventListener('toggle', () => {
    if (box.open) { ui.rels = card.id; fill(); } else if (ui.rels === card.id && box.isConnected) ui.rels = '';
  });
  return box;
}

function actionsRow(card, ctx) {
  const many = card.accounts.length > 1;
  const see = (a) => { if (atDesk()) store.setViewAs(a.id); };
  return el('div.party-actions', {},
    card.army ? null : markWrite(el('button.btn.sm', { type: 'button', dataset: { field: `army.${card.id}` }, onclick: async () => { const id = await openArmyFor(card); if (id) { ui.card = id; ctx.rerender(); } } },
      svgIcon('shield'), ` ${t('Ordu aç', 'Add army')}`)),
    ...ctx.tools.actions(card),
    card.army ? placeCommandButton(card) : null,
    card.accounts.length ? el('button.btn.sm', {
      type: 'button', dataset: { field: `va.${card.id}` }, 'aria-haspopup': many ? 'menu' : undefined,
      onclick: (e) => {
        if (!many) { see(card.accounts[0]); return; }
        popupMenu(e.currentTarget, card.accounts.map((a) => ({ label: accountName(a), hint: `@${a.username}`, icon: 'eye', onClick: () => see(a) })));
      },
    }, svgIcon('eye'), ` ${many ? t('Gözüyle bak…', 'View as…') : t('Gözüyle bak', 'View as')}`) : null);
}
