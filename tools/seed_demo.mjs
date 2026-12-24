// Demo oturumu kurar: profiller, gruplar, renk etiketleri, acik ve gizli ogeler, savas simulasyonu ornegi (SPEC-v5).
// Kullanim: node tools/seed_demo.mjs [http://localhost:3077] [--zorla]
// Hedef korumasi (gelistirme plani 20): demo yalniz hic komitesi olmayan bir Zorby Map sunucusuna yazilir. Sunucu komite
// sayisini /api/info'daki sessionCount alaniyla bildirir; komitesi olan ya da sayiyi bildirmeyen sunucuya yalniz --zorla
// ile yazilir. Reddedince hicbir sey yazmadan 3 koduyla cikar.
// Demo / test hesaplari (yalniz yerel deneme icindir):
//   kriz_masasi / demo-admin-2026   (Kriz Masasi, admin)
//   savunma_bakani / demo-1234      (Kabine A)
//   istihbarat_sefi / demo-5678     (Kabine A)
//   karsi_komite / demo-9999        (Kabine B)
//   gozlemci / demo-0000            (gozlemci)
import { io } from 'socket.io-client';
import { APP_NAME } from '../shared/schema.js';

const args = process.argv.slice(2);
const ZORLA = args.includes('--zorla');
const BASE = (args.find((a) => !a.startsWith('--')) || 'http://localhost:3077').replace(/\/+$/, '');

function dur(tr, en) {
  console.error(`  ${tr}\n  ${en}`);
  process.exit(3);
}

let info = null;
try {
  const res = await fetch(`${BASE}/api/info`, { signal: AbortSignal.timeout(5000) });
  info = res.ok ? await res.json() : null;
} catch { /* asagida iki dilli hata */ }
if (!info || info.name !== APP_NAME) {
  dur(`${BASE} adresinde bir Zorby Map sunucusu bulunamadı; demo yazılmadı.`,
    `No Zorby Map server was found at ${BASE}; the demo was not written.`);
}
if (!ZORLA) {
  const n = info.sessionCount;
  if (typeof n !== 'number' || !Number.isFinite(n)) {
    dur('Sunucu kaç komitesi olduğunu bildirmiyor; demo yalnız boş sunucuya yazılır. Yine de yazmak için sona --zorla ekleyin.',
      'The server does not report how many committees it has; the demo is only written to an empty server. To write it anyway, add --zorla.');
  }
  if (n > 0) {
    dur(`Bu sunucuda ${n} komite var; demo yalnız boş sunucuya yazılır. Yine de yazmak için sona --zorla ekleyin.`,
      `This server has ${n} committee(s); the demo is only written to an empty server. To write it anyway, add --zorla.`);
  }
}

// Uzak sunucuda kurulum anahtari istenirse (gece denetimi 2) ZORBY_SETUP_KEY ortam degiskeninden basliga konur;
// yerel sunucu (localhost) anahtar istemez
const SETUP_KEY = (process.env.ZORBY_SETUP_KEY || '').trim();

async function post(path, body, token) {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(SETUP_KEY ? { 'X-Zorby-Setup-Key': SETUP_KEY } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${path}: ${data.error} / ${data.errorEn}`);
  return data;
}

const created = await post('/api/sessions', {
  name: 'Demo: Lübnan Krizi JCC',
  nameEn: 'Demo: Lebanon Crisis JCC',
  adminUsername: 'kriz_masasi',
  adminPassword: 'demo-admin-2026',
  adminDisplayName: 'Kriz Masası',
  adminDisplayNameEn: 'Crisis Staff',
});

const socket = io(BASE, { auth: { token: created.token }, query: { zt: created.token }, transports: ['websocket'] });
let state = null;
await new Promise((resolve, reject) => {
  socket.once('state', (s) => { state = s; resolve(); });
  socket.once('connect_error', reject);
});
const op = (kind, payload = {}) => new Promise((resolve, reject) => {
  socket.emit('op', { kind, ...payload }, (res) => (res && res.ok ? resolve(res.data) : reject(new Error(`${kind}: ${res && res.error}`))));
});

// Yeni oturum bos baslar (SPEC-v3 2): demo katmanlarini kendisi acar
const mkLayer = async (name, mode) => (await op('layer:create', { layer: { name, visibility: { mode } } })).layer.id;
const L = {
  borders: await mkLayer('Siyasi Sınırlar', 'public'),
  units: await mkLayer('Askeri Birlikler', 'admin'),
  fronts: await mkLayer('Cephe Hatları', 'public'),
  diplo: await mkLayer('Diplomatik Temsilcilikler', 'public'),
  covert: await mkLayer('Gizli Operasyonlar', 'admin'),
};

const kabineA = (await op('group:create', { group: { name: 'Kabine A', nameEn: 'Cabinet A', color: '#2563eb' } })).group;
const kabineB = (await op('group:create', { group: { name: 'Kabine B', nameEn: 'Cabinet B', color: '#dc2626' } })).group;

const prof = async (username, password, displayName, displayNameEn, role, groupIds, canEdit = false) =>
  (await op('profile:create', { username, password, displayName, displayNameEn, role, groupIds, canEdit })).profile;
const savunma = await prof('savunma_bakani', 'demo-1234', 'Savunma Bakanı', 'Minister of Defence', 'delegate', [kabineA.id], true);
const istihbarat = await prof('istihbarat_sefi', 'demo-5678', 'İstihbarat Şefi', 'Chief of Intelligence', 'delegate', [kabineA.id]);
const karsi = await prof('karsi_komite', 'demo-9999', 'Karşı Komite Lideri', 'Opposing Committee Leader', 'delegate', [kabineB.id]);
await prof('gozlemci', 'demo-0000', 'Gözlemci', 'Observer', 'observer', []);

const tag = async (entry) => (await op('palette:create', { entry })).entry;
const hzb = await tag({ name: 'Hizbullah', nameEn: 'Hezbollah', color: '#facc15', color2: '#15803d', pattern: 'ring', public: true });
const laf = await tag({ name: 'Lübnan Silahlı Kuvvetleri', nameEn: 'Lebanese Armed Forces', color: '#c2410c', public: true });
const amal = await tag({ name: 'Amal Milisleri', nameEn: 'Amal Militia', color: '#15803d', color2: '#facc15', pattern: 'split' });
const unifil = await tag({ name: 'BM UNIFIL', nameEn: 'UN UNIFIL', color: '#0097a7', public: true });
const gizli = await tag({ name: 'Gizli Darbe Grubu', nameEn: 'Secret Coup Group', color: '#7e22ce' });

const pt = (lng, lat) => ({ type: 'Point', coordinates: [lng, lat] });
const item = async (it) => (await op('item:create', { item: it })).item;

await item({ type: 'marker', layerId: L.diplo, title: 'Beyrut (Başkent)', titleEn: 'Beirut (Capital)', geometry: pt(35.5018, 33.8938), icon: { key: 'zm:capital', color: '#f59e0b' } });
await item({ type: 'marker', layerId: L.diplo, title: 'UNIFIL Karargâhı', titleEn: 'UNIFIL Headquarters', geometry: pt(35.1955, 33.1103), icon: { key: 'zm:hq', paletteId: unifil.id } });
await item({ type: 'marker', layerId: L.units, title: '3. Zırhlı Tugay (Gizli Yığınak)', titleEn: '3rd Armoured Brigade (Covert Build-up)', description: 'Sınıra 15 km mesafede konuşlu, taarruz emri bekliyor.', descriptionEn: 'Deployed 15 km from the border, awaiting the order to attack.', geometry: pt(35.62, 33.32), icon: { key: 'zm:armor', paletteId: laf.id, echelon: 'brigade' }, visibility: { mode: 'custom', allowedProfiles: [istihbarat.id] } });
await item({ type: 'marker', layerId: L.units, title: 'Radwan Kuvvetleri', titleEn: 'Radwan Force', geometry: pt(35.40, 33.25), icon: { key: 'zm:special_forces', paletteId: hzb.id, echelon: 'battalion' }, visibility: { mode: 'custom', allowedGroups: [kabineB.id] }, editors: [karsi.id] });
await item({ type: 'marker', layerId: L.units, title: 'Amal Milis Hücresi', titleEn: 'Amal Militia Cell', geometry: pt(35.33, 33.38), icon: { key: 'zm:militia', paletteId: amal.id }, visibility: { mode: 'public' } });
await item({ type: 'marker', layerId: L.covert, title: 'Darbe Planlama Evi', titleEn: 'Coup Planning House', geometry: pt(35.51, 33.87), icon: { key: 'zm:safehouse', paletteId: gizli.id } });
await item({ type: 'polygon', layerId: L.borders, kind: 'zone', title: 'UNIFIL Tampon Bölgesi', titleEn: 'UNIFIL Buffer Zone', geometry: { type: 'Polygon', coordinates: [[[35.10, 33.05], [35.65, 33.05], [35.65, 33.28], [35.10, 33.28], [35.10, 33.05]]] }, style: { color: '#0097a7', pattern: 'hatch', color2: '#ffffff', fillOpacity: 0.3 } });
await item({ type: 'arrow', layerId: L.fronts, title: 'Taarruz Ekseni', titleEn: 'Axis of Attack', geometry: { type: 'LineString', coordinates: [[35.80, 33.45], [35.62, 33.33], [35.45, 33.20]] }, style: { color: '#dc2626', weight: 5 } });
await item({ type: 'circle', layerId: L.units, title: 'Fecr-5 Menzili', titleEn: 'Fajr-5 Range', geometry: pt(35.40, 33.25), radiusKm: 75, style: { paletteId: hzb.id }, visibility: { mode: 'custom', allowedGroups: [kabineB.id] } });

// Savas simulasyonu ornegi (SPEC-v5). Puanlar kurgusal masa oyunu degerleridir, Kriz Masasi kendi degerlerini girer.
const faction = async (name, color) => (await op('faction:create', { faction: { name, color } })).faction;
const israil = await faction('İsrail Ordusu', '#2563eb');
const lubnan = await faction('Lübnan Ordusu', '#c2410c');
await op('faction:relation', { a: israil.id, b: lubnan.id, relation: 'hostile' });

const unit = async (name, category, scores, extra = {}) => (await op('unitType:create', { unitType: { name, category, scores, ...extra } })).unitType;
const piyade = await unit('Mekanize piyade', 'infantry', { health: 55, damage: 50, speed: 45, defense: 55, morale: 70, concealment: 50 });
const manpads = await unit('MANPADS timi', 'manpads', { health: 40, damage: 70, accuracy: 65, detection: 50, concealment: 60 });
const atgm = await unit('Javelin ATGM timi', 'atgm', { health: 40, damage: 85, accuracy: 80, concealment: 55 });
const leopard = await unit('Leopard 2A4', 'tank', { health: 75, damage: 75, armor: 80, speed: 60, accuracy: 75, defense: 70 }, { multiplier: 1.2 });
const obus = await unit('155 mm obüs', 'artillery', { health: 45, damage: 75, accuracy: 60, rateOfFire: 45, speed: 30 });
const radar = await unit('Hava arama radarı', 'radar', { health: 40, detection: 75, concealment: 25 });
const f16 = await unit('F-16', 'fighter', { health: 55, damage: 75, speed: 80, accuracy: 75, maneuver: 75, stealth: 35, countermeasures: 60 }, { multiplier: 1.1 });
const milis = await unit('Milis', 'militia', { health: 40, damage: 35, speed: 45, defense: 35, morale: 50, concealment: 65 });
const agirMg = await unit('Ağır makineli tüfek', 'machine_gun', { health: 40, damage: 50, accuracy: 45, rateOfFire: 70, concealment: 45 });
const t55 = await unit('T-55', 'tank', { health: 55, damage: 50, armor: 40, speed: 40, accuracy: 40, defense: 40 }, { multiplier: 0.8 });
const havan = await unit('120 mm havan', 'mortar', { health: 40, damage: 50, accuracy: 45, rateOfFire: 55, concealment: 50 });
const uav = await unit('Uçaksavar', 'aa_gun', { health: 45, damage: 45, accuracy: 40, rateOfFire: 60, detection: 35 });

const rows = (...list) => list.map(([type, count]) => ({ typeId: type.id, count }));
// A ve B Ordusu Hula Ovasinda 3 km arayla: temas mesafesinde, gorus hatti acik (uclari 300 m oynatinca da 25 ciftin 25'i
// acik; docs/build/W-savas-fix.md), yani butun kara birlikleri catisir. Eski konumda (10,5 km, 62 ve 708 m) gorus kapaliydi.
await item({ type: 'marker', layerId: L.units, title: 'A Ordusu', titleEn: 'Army A', geometry: pt(35.59, 33.10), factionId: israil.id, icon: { key: 'zm:armor', color: israil.color, echelon: 'brigade' }, forces: rows([piyade, 500], [manpads, 20], [atgm, 50], [leopard, 50]) });
await item({ type: 'marker', layerId: L.units, title: 'A Ordusu Topçusu', titleEn: 'Army A Artillery', geometry: pt(35.60, 32.98), factionId: israil.id, icon: { key: 'zm:artillery', color: israil.color, echelon: 'battalion' }, forces: rows([obus, 10]) });
await item({ type: 'marker', layerId: L.units, title: 'A Ordusu Hava Unsuru', titleEn: 'Army A Air Element', geometry: pt(35.22, 32.70), factionId: israil.id, icon: { key: 'zm:airbase', color: israil.color, echelon: 'company' }, forces: rows([f16, 8], [radar, 1]) });
await item({ type: 'marker', layerId: L.units, title: 'B Ordusu', titleEn: 'Army B', geometry: pt(35.59, 33.127), factionId: lubnan.id, icon: { key: 'zm:militia', color: lubnan.color, echelon: 'brigade' }, visibility: { mode: 'custom', allowedGroups: [kabineB.id] }, forces: rows([milis, 1000], [agirMg, 50], [t55, 10], [havan, 10], [uav, 6]) });

await op('session:update', { patch: { settings: { center: [33.6, 35.6], zoom: 9 } } });
socket.disconnect();
console.log(`Demo oturumu hazir / Demo session ready: kod / code = ${created.code}`);
console.log(`Hesaplar / Accounts: bu dosyanin basindaki yorumda / see the comment at the top of ${'tools/seed_demo.mjs'}`);
