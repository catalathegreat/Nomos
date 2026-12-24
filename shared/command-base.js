// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Komutanlik verisi ve bag kurallari (docs/SPEC-v25.md
// 1, 2.1). Disari shared/command.js'ten acilir; ayri dosya olmasinin nedeni shared/schema.js'in de buradan almasidir (dongu
// olmasin: bu dosya hicbir modulu ice aktarmaz). Saf kod: DOM, ag ve saat yok; hicbir islev firlatmaz.
//
// Veri (yalniz type 'marker'): command?: { level, levelText? } varsa ikon komutanliktir; commandId?: bagli oldugu komutanlik.

// 1.2: seviyeler buyukten kucuge. short: rozet metni (5.12); 'custom' rozeti ozel metnin kendisidir
export const COMMAND_LEVELS = Object.freeze([
  { key: 'armygroup', label: 'Ordular grubu', labelEn: 'Army group', short: 'Or.G.', shortEn: 'AGp' },
  { key: 'army', label: 'Ordu', labelEn: 'Army', short: 'Ordu', shortEn: 'Army' },
  { key: 'corps', label: 'Kolordu', labelEn: 'Corps', short: 'Kol.', shortEn: 'Corps' },
  { key: 'division', label: 'Tümen', labelEn: 'Division', short: 'Tüm.', shortEn: 'Div' },
  { key: 'brigade', label: 'Tugay', labelEn: 'Brigade', short: 'Tug.', shortEn: 'Bde' },
  { key: 'regiment', label: 'Alay', labelEn: 'Regiment', short: 'Alay', shortEn: 'Rgt' },
  { key: 'battalion', label: 'Tabur', labelEn: 'Battalion', short: 'Tab.', shortEn: 'Bn' },
  { key: 'company', label: 'Bölük', labelEn: 'Company', short: 'Böl.', shortEn: 'Coy' },
  { key: 'platoon', label: 'Takım', labelEn: 'Platoon', short: 'Tak.', shortEn: 'Plt' },
  { key: 'custom', label: 'Özel', labelEn: 'Custom', short: '', shortEn: '' },
].map((x) => Object.freeze(x)));
export const COMMAND_DEPTH_MAX = 12; // zincirdeki en cok komutanlik (1.4)
export const COMMANDS_MAX = 300; // komite basina
export const LEVEL_TEXT_MAX = 60;

const LEVEL_KEYS = new Set(COMMAND_LEVELS.map((x) => x.key));
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);

export const isCommand = (item) => isObj(item) && isObj(item.command);
const linkIdOf = (item) => (isObj(item) && typeof item.commandId === 'string' ? item.commandId : '');

// { level, levelText?, order? } ya da null (nesne degilse). Bilinmeyen seviye 'custom'; metin yalniz 'custom' iken saklanir.
// order (SPEC-v26 3): bolmenin gizli sira kaydi; gecersizse yazilmaz, alan yoksa sonuc eskisiyle bayt bayt ayni
export function normalizeCommand(raw) {
  if (!isObj(raw)) return null;
  const level = LEVEL_KEYS.has(raw.level) ? raw.level : 'custom';
  const text = level === 'custom' && typeof raw.levelText === 'string' ? raw.levelText.trim().slice(0, LEVEL_TEXT_MAX).trim() : '';
  const out = text ? { level, levelText: text } : { level };
  const order = normalizeOrder(raw.order);
  if (order) out.order = order;
  return out;
}

// SPEC-v26 3: sira kaydi { forces?, repairs?, recovering?, embarked?: { gemiTuru: [...] } }. Yalniz bilinen anahtar bicimleri;
// tekrar atilir, listeler kirpilir (kayit yalniz siralama ipucudur, sayi tasimaz). Bos ya da gecersizse null
export const ORDER_KEYS_MAX = 120;
export const ORDER_SHIPS_MAX = 60;
export const ORDER_WING_MAX = 24;
const TYPE_KEY_RE = /^[a-z]+_[a-z0-9]{6,24}$/;
const DATED_KEY_RE = /^[a-z]+_[a-z0-9]{6,24}(\|\d{4}-\d{2}-\d{2})?$/;
function keyList(v, re, max) {
  if (!Array.isArray(v)) return null;
  const out = [...new Set(v.filter((x) => typeof x === 'string' && re.test(x)))].slice(0, max);
  return out.length ? out : null;
}
export function normalizeOrder(raw) {
  if (!isObj(raw)) return null;
  const out = {};
  const forces = keyList(raw.forces, TYPE_KEY_RE, ORDER_KEYS_MAX);
  if (forces) out.forces = forces;
  for (const k of ['repairs', 'recovering']) {
    const keys = keyList(raw[k], DATED_KEY_RE, ORDER_KEYS_MAX);
    if (keys) out[k] = keys;
  }
  if (isObj(raw.embarked)) {
    const wings = {};
    for (const ship of Object.keys(raw.embarked).filter((x) => TYPE_KEY_RE.test(x)).slice(0, ORDER_SHIPS_MAX)) {
      const keys = keyList(raw.embarked[ship], TYPE_KEY_RE, ORDER_WING_MAX);
      if (keys) wings[ship] = keys;
    }
    if (Object.keys(wings).length) out.embarked = wings;
  }
  return Object.keys(out).length ? out : null;
}

// Komutanlik bilgisi yeniden yazilirken (seviye, ozel ad) eski sira kaydi korunur; istekten gelen kayit hic okunmaz.
// next: normalizeCommand sonucu ya da null; old: ogenin bugunku command'i
export function keepOrder(old, next) {
  if (!isObj(next)) return next;
  const { order: _drop, ...rest } = next; // eslint-disable-line no-unused-vars
  const order = isObj(old) ? normalizeOrder(old.order) : null;
  return order ? { ...rest, order } : rest;
}

// Ikonun buyukluk rozeti -> komutanlik seviyesi; karsiligi yoksa (belirtilmemis, tim, manga) null
export function levelOfEchelon(echelon) {
  return echelon !== 'custom' && LEVEL_KEYS.has(echelon) ? echelon : null;
}

// ---------------------------------------------------------------- dizin

// Tek ogenin bagi, zincire bakmadan: isaret, hedef var, komutanlik, kendisi degil, iki taraf dolu ve ayni
function directOk(item, target) {
  return item.type === 'marker' && isObj(target) && target.id !== item.id && isCommand(target)
    && !!item.factionId && item.factionId === target.factionId;
}

// { byId: Map kimlik -> oge, childrenOf: Map komutanlik kimligi -> [oge] (dizideki sirayla), parentOf: Map oge kimligi -> komutanlik
// kimligi, commands: [komutanlik ogeleri] }.
// Gecersiz tekil bag (hedefi olmayan, baska tarafin) dizine girmez
export function commandIndex(items) {
  const byId = new Map();
  for (const it of list(items)) if (isObj(it)) byId.set(it.id, it);
  const children = new Map();
  const parentOf = new Map();
  const commands = [];
  for (const it of byId.values()) {
    if (isCommand(it)) commands.push(it);
    const to = linkIdOf(it);
    if (!to || !directOk(it, byId.get(to))) continue;
    if (!children.has(to)) children.set(to, []);
    children.get(to).push(it);
    parentOf.set(it.id, to);
  }
  return { byId, childrenOf: children, parentOf, commands };
}

// Dogrudan baglilar (birlik ve alt komutanlik), dizideki sirayla
export function childrenOf(index, id) {
  return [...((index && index.childrenOf && index.childrenOf.get(id)) || [])];
}

// Butun alt agac, kendisi haric, onden sirali. units: komutanlik olmayanlar, commands: alt komutanliklar. Dongude durur
export function descendantsOf(index, id, { units = true, commands = true } = {}) {
  const out = [];
  const seen = new Set([id]);
  const stack = childrenOf(index, id).reverse();
  while (stack.length) {
    const it = stack.pop();
    if (seen.has(it.id)) continue;
    seen.add(it.id);
    if (isCommand(it) ? commands : units) out.push(it);
    for (const ch of childrenOf(index, it.id).reverse()) stack.push(ch);
  }
  return out;
}

// Ust komutanliklar, en yakindan koke. Dongude durur
export function ancestorsOf(index, id) {
  const out = [];
  if (!index || !index.byId) return out;
  const seen = new Set([id]);
  let cur = index.byId.get(id);
  while (cur) {
    const up = index.byId.get(linkIdOf(cur));
    if (!up || seen.has(up.id) || !directOk(cur, up)) break;
    seen.add(up.id);
    out.push(up);
    cur = up;
  }
  return out;
}

// ---------------------------------------------------------------- bag kurali (1.4)

export const LINK_TEXT = Object.freeze({
  missing: Object.freeze({ tr: 'Komutanlık bulunamadı', en: 'Command not found' }),
  party: Object.freeze({ tr: 'Komutanlığa yalnız aynı tarafın birlikleri bağlanır', en: 'Only units of the same party can be attached to a command' }),
  cycle: Object.freeze({ tr: 'Komutanlık kendi altındaki bir birliğe ya da komutanlığa bağlanamaz', en: 'A command cannot be attached to one of its own units' }),
  depth: Object.freeze({ tr: `Komutanlık zinciri en fazla ${COMMAND_DEPTH_MAX} kademe olabilir`, en: `A command chain can have at most ${COMMAND_DEPTH_MAX} levels` }),
});

// Toplu baglamada gercekten tasinan kimlikler: hedefin kendisi dusulur; ustu de listede olan alt, ustuyle birlikte tasinir
// ve kendi bagi degismez
export function linkRoots(index, ids, commandId) {
  const want = new Set(list(ids).filter((id) => id !== commandId && index.byId.has(id)));
  return [...want].filter((id) => !ancestorsOf(index, id).some((up) => want.has(up.id)));
}

// null | { tr, en }. Istek calisma kopyasi uzerinde HEPSI birlikte denetlenir; commandId null (bagi kaldir) her zaman olur.
// Listede olmayan ya da silinmis kimlik yok sayilir (cagiran islem kendi hatasini verir)
export function linkProblems(state, ids, commandId) {
  if (commandId === null || commandId === undefined || commandId === '') return null;
  const index = commandIndex(state && state.items);
  const target = index.byId.get(commandId);
  if (!isCommand(target)) return LINK_TEXT.missing;
  const roots = linkRoots(index, ids, commandId);
  for (const id of roots) {
    const it = index.byId.get(id);
    if (it.type !== 'marker' || !it.factionId || it.factionId !== target.factionId) return LINK_TEXT.party;
  }
  const ups = ancestorsOf(index, commandId);
  const moved = new Set(roots);
  if (ups.some((up) => moved.has(up.id))) return LINK_TEXT.cycle;
  for (const id of roots) if (ups.length + 1 + commandHeight(index, id) > COMMAND_DEPTH_MAX) return LINK_TEXT.depth;
  return null;
}

// Alt agactaki en uzun komutanlik zinciri, kendisi dahil (birlikte 0)
function commandHeight(index, id) {
  if (!isCommand(index.byId.get(id))) return 0;
  let best = 1;
  const seen = new Set([id]);
  let level = [id];
  for (let h = 2; level.length; h++) {
    const next = [];
    for (const x of level) {
      for (const ch of childrenOf(index, x)) {
        if (!isCommand(ch) || seen.has(ch.id)) continue;
        seen.add(ch.id);
        next.push(ch.id);
      }
    }
    if (next.length) best = h;
    level = next;
  }
  return best;
}

// Tek ogenin bagi son halde gecerli mi (geri al planlamasi, 9.5). get: kimlik -> oge (islev ya da Map). Bagi olmayan gecerli.
// pruneLinks ile ayni kural: hedef, taraf, dongu, derinlik (13. kademedeki komutanligin bagi gecersizdir)
export function linkOk(item, get) {
  const to = linkIdOf(item);
  if (!to) return true;
  const find = (id) => (typeof get === 'function' ? get(id) : get && typeof get.get === 'function' ? get.get(id) : null);
  let cur = item;
  let up = find(to);
  if (!directOk(item, up)) return false;
  let depth = isCommand(item) ? 1 : 0;
  const seen = new Set([item.id]);
  while (up && directOk(cur, up)) {
    if (seen.has(up.id)) return false;
    seen.add(up.id);
    if (++depth > COMMAND_DEPTH_MAX) return false;
    cur = up;
    up = find(linkIdOf(cur));
  }
  return true;
}

// Komite duzeyi uzlastirma (1.5): gecersiz bagi kaldirir. Degisiklik yoksa AYNI dizi; updatedAt oynamaz. Belirlenimci:
// dongude dizideki ilk ogenin bagi, derinlik asiminda kokten sayilan 13. kademedeki komutanligin bagi kalkar (alti ona bagli kalir)
export function pruneLinks(items) {
  const arr = list(items);
  if (!arr.some((it) => isObj(it) && it.commandId !== undefined)) return items;
  const byId = new Map();
  arr.forEach((it, i) => { if (isObj(it)) byId.set(it.id, i); });
  const up = new Array(arr.length).fill(-1);
  const cut = new Set();
  arr.forEach((it, i) => {
    if (!isObj(it) || it.commandId === undefined) return;
    const to = linkIdOf(it);
    const at = to && byId.has(to) ? byId.get(to) : -1;
    if (at >= 0 && directOk(it, arr[at])) up[i] = at;
    else cut.add(i);
  });
  // dongu: her oge bir kez yurunur
  const mark = new Int32Array(arr.length); // 0 yeni, >0 yurume sirasi
  for (let i = 0; i < arr.length; i++) {
    const path = [];
    let x = i;
    while (x >= 0 && !mark[x]) { mark[x] = i + 1; path.push(x); x = up[x]; }
    if (x < 0 || mark[x] !== i + 1) continue;
    const loop = path.slice(path.indexOf(x));
    const first = loop.reduce((m, y) => Math.min(m, y), loop[0]);
    up[first] = -1;
    cut.add(first);
  }
  // derinlik: komutanlik kademesi kokten 1
  const tier = new Int32Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    const path = [];
    for (let x = i; x >= 0 && !tier[x]; x = up[x]) path.push(x);
    for (const x of path.reverse()) {
      const above = up[x] >= 0 ? tier[up[x]] : 0;
      if (!isCommand(arr[x])) { tier[x] = above + 1; continue; } // birlik zincire sayilmaz; altinda kimse olamaz
      if (above >= COMMAND_DEPTH_MAX) { up[x] = -1; cut.add(x); tier[x] = 1; } else tier[x] = above + 1;
    }
  }
  if (!cut.size) return items;
  return arr.map((it, i) => {
    if (!cut.has(i)) return it;
    const { commandId, ...rest } = it;
    return rest;
  });
}
