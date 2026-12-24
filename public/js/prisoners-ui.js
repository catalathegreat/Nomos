// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Esirleri serbest birakma penceresi (docs/SPEC-v46.md, O11): kac esir
// ve hangi birlige donecekleri; donenler o birligin iyilesenler listesine yazilir. Teslim alinan birlik (SPEC-v47 C1) yerine geri gelir.
// "Teslim al" penceresi de burada. Her biri tek islem, tek Ctrl+Z. Yalniz Kriz Masasi.
import { store } from './store.js';
import { op } from './api.js';
import { el, guard, modal, toast } from './ui.js';
import { markLocal, markWrite } from './offline.js';
import { itemTitle } from './render.js';
import { factionName, fmtNum, unitTypeById, unitTypeName } from './unit-text.js';
import { t } from '/shared/i18n.js';
import { captorsOf, peopleOf, prisonerHomes } from '/shared/prisoners.js';
import { countBox, numEcho } from './num-echo.js';
import { parseCount } from './gov-model.js';

const TILES = 6;

// Pencerenin ilk cumlesi. Soru degil: kac esirin birakilacagi asagidaki kutudadir ("3.603 esir birakilsin mi?" derken kutuda 3.294 yaziyordu).
// EN tekil/cogul (gece dogrulamasi D-7: "releases 1 prisoners")
export function releaseText(holder, owner, count) {
  return t('{holder} elinde {n} {owner} esiri var.',
    Math.round(Number(count)) === 1 ? '{holder} holds 1 prisoner from {owner}.' : '{holder} holds {n} prisoners from {owner}.', {
      holder: factionName(holder), owner: factionName(owner), n: fmtNum(count),
    });
}

export async function freeDialog(holder, owner, total) {
  const all = prisonerHomes(store.raw, holder.id, owner.id);
  const homes = [...all.filter((h) => h.back), ...all.filter((h) => !h.back).slice(0, TILES)];
  const home = (id) => homes.find((h) => h.id === id) || null;
  const nameOf = (h) => itemTitle(h.item || store.rawItem(h.id));
  let to = homes.length ? homes[0].id : '';
  const count = countBox('input.input', { min: '1', max: String(total), dataset: { field: 'free.count' } });
  count.value = String(total);
  const tiles = [];
  const tile = (id, name, sub) => {
    const b = markLocal(el('button.ac-tile', { type: 'button', dataset: { field: `free.${id || 'none'}` }, onclick: () => { to = id; fit(); paint(); } }, el('b', {}, name), el('span', {}, sub)));
    tiles.push([id, b]);
    return b;
  };
  const paint = () => { for (const [id, b] of tiles) { b.classList.toggle('on', id === to); b.setAttribute('aria-pressed', String(id === to)); } };
  // Yerine donen birlik kendi insanlarindan coguyla donemez
  const limit = () => { const h = home(to); return h && h.back ? Math.min(total, h.from) : total; };
  const fit = () => { count.setAttribute('max', String(limit())); count.value = String(limit()); };
  const sub = (h) => h.back ? t('yerine geri gelir, {n} esir', Math.min(total, h.from) === 1 ? 'returns to its place, 1 prisoner' : 'returns to its place, {n} prisoners', { n: fmtNum(Math.min(total, h.from)) }) : [unitTypeName(unitTypeById(h.typeId)), h.from ? t('{n} esir buradan', '{n} taken here', { n: fmtNum(h.from) }) : ''].filter(Boolean).join(' · ');
  const list = el('div.ac-tiles', {}, ...homes.map((h) => tile(h.id, nameOf(h), sub(h))),
    tile('', t('Haritaya dönmesinler', 'Not back to the map'), t('yalnız defterden silinir', 'only removed from the list')));
  fit();
  paint();
  await modal({
    title: t('Esirleri serbest bırak', 'Release prisoners'),
    body: el('div.ac-pick', {},
      el('p', {}, releaseText(holder, owner, total)),
      el('label.field', {}, el('span', {}, t('Kaç esir', 'How many')), count, numEcho(count)),
      el('div.field', {}, el('span', {}, t('Hangi birliğe dönsünler?', 'Which unit do they return to?')), list),
      el('p.hint', {}, homes.some((h) => h.back) ? t('Teslim alınan birlik silahları ve araçlarıyla eski yerine döner; bir kısmı bırakılırsa o oranda. Başka birliğe dönenler onun iyileşenler listesine yazılır.',
        'A surrendered unit returns to its old place with its weapons and vehicles, or in proportion if only some are released. Those who go to another unit join its recovering list.')
        : t('Dönenler o birliğin iyileşenler listesine yazılır.', 'Those who return join that unit\'s recovering list.'))),
    actions: [{ label: t('Vazgeç', 'Cancel'), value: null },
      { label: t('Serbest bırak', 'Release'), kind: 'primary', onClick: async () => {
        const n = parseCount(count.value);
        if (!Number.isInteger(n) || n < 1 || n > limit()) {
          toast(t('Esir sayısı 1 ile {n} arasında tam sayı olmalı.', 'The prisoner count must be a whole number between 1 and {n}.', { n: fmtNum(limit()) }), 'error');
          return false;
        }
        const name = to ? nameOf(home(to)) : '';
        const res = await guard(op('faction:prisoners', { id: holder.id, factionId: owner.id, count: total - n, ...(to ? { to } : {}) }));
        if (res === undefined) return false;
        const k = to && res && res.returned ? res.returned : n; // SPEC-v49 S-7: yarim murettebat donmez, kalani esir kalir
        toast((to ? t('{n} esir döndü: {u}', k === 1 ? '1 prisoner returned: {u}' : '{n} prisoners returned: {u}', { n: fmtNum(k), u: name }) : t('{n} esir serbest bırakıldı', n === 1 ? '1 prisoner released' : '{n} prisoners released', { n: fmtNum(n) }))
          + (k < n ? ` ${t('Mürettebatı tamamlanamayan {n} esir defterde kaldı.', '{n} could not make up a full crew and stayed on the list.', { n: fmtNum(n - k) })}` : ''), 'ok');
        return true;
      } }],
    autoFocusInput: false,
    extraClass: 'ac-modal',
    onOpen: (ctx) => { for (const b of ctx.box.querySelectorAll('.modal-foot .btn.primary')) markWrite(b); },
  });
}

// SPEC-v47 C1: direnci biten birligi teslim alma. Kusatan taraf hazir secili; kac esir yazilacagi pencerede
export async function surrenderDialog(id) {
  const item = store.rawItem(id);
  const list = item ? captorsOf(store.raw, item) : [];
  if (!list.length) { toast(t('Teslim alacak başka taraf yok.', 'There is no other party to accept the surrender.'), 'info'); return; }
  const types = new Map((store.raw.unitTypes || []).map((u) => [u.id, u]));
  const people = peopleOf(item, types);
  const hurt = peopleOf({ recovering: item.recovering }, types); // panelde 1.945 yazarken defter 3.294 diyordu
  const party = (fid) => factionName((store.raw.factions || []).find((f) => f.id === fid));
  let to = list[0].id;
  const sub = (x) => (x.around ? t('çevresinde {n} birliği var', x.around === 1 ? 'has 1 unit around it' : 'has {n} units around it', { n: fmtNum(x.around) })
    : x.hostile ? t('düşman', 'hostile') : t('düşman değil', 'not hostile'));
  const tiles = list.map((x) => markLocal(el('button.ac-tile', { type: 'button', dataset: { field: `yield.${x.id}` }, onclick: () => { to = x.id; paint(); } }, el('b', {}, party(x.id)), el('span', {}, sub(x)))));
  const said = el('p', { role: 'status', dataset: { field: 'yield.count' } });
  const paint = () => {
    tiles.forEach((b, i) => { b.classList.toggle('on', list[i].id === to); b.setAttribute('aria-pressed', String(list[i].id === to)); });
    said.textContent = people ? t('{p} tarafının esir defterine {n} esir yazılır.', people === 1 ? '1 prisoner is added to the list of {p}.' : '{n} prisoners are added to the list of {p}.', { p: party(to), n: fmtNum(people) }) + (hurt ? ` (${t('{n} yaralı dahil', '{n} wounded included', { n: fmtNum(hurt) })})` : '')
      : t('Birlikte insan yok: esir yazılmaz.', 'There are no people in the unit: no prisoners are recorded.');
  };
  paint();
  await modal({
    title: t('Teslim al: {u}', 'Accept surrender: {u}', { u: itemTitle(item) }),
    body: el('div.ac-pick', {},
      el('div.field', {}, el('span', {}, t('Kim teslim alıyor?', 'Who accepts the surrender?')), el('div.ac-tiles', {}, ...tiles)),
      said,
      el('p.hint', {}, t('Birlik haritadan kalkar, aylık gideri durur. Esirleri Savaş sekmesinde "Girişler ve esirler" altından serbest bırakırsanız birlik yerine dönebilir.',
        'The unit leaves the map and its monthly cost stops. Release the prisoners in the War tab, under "Sign-ins and prisoners", and the unit can return to its place.'))),
    actions: [{ label: t('Vazgeç', 'Cancel'), value: null },
      { label: t('Teslim al', 'Accept surrender'), kind: 'primary', onClick: async () => (await guard(op('unit:surrender', { id, to }),
        people ? t('{u} teslim oldu: {n} esir', people === 1 ? '{u} surrendered: 1 prisoner' : '{u} surrendered: {n} prisoners', { u: itemTitle(item), n: fmtNum(people) }) : t('{u} teslim oldu', '{u} surrendered', { u: itemTitle(item) }))) !== undefined || !store.rawItem(id) }], // oteki masa once davrandiysa pencere kapanir
    autoFocusInput: false,
    extraClass: 'ac-modal',
    onOpen: (ctx) => { for (const b of ctx.box.querySelectorAll('.modal-foot .btn.primary')) markWrite(b); },
  });
}
