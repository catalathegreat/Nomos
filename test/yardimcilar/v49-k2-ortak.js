// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. v49 kol K2: iki masanin ayni kayda
// yazdigi islem ciftleri. Islem listesi kayit turune gore; her biri ayri bir alana dokunur (ayni alan: same listesi).
import { army, battle, country, unit } from './v41-s-ortak.js';
import { applyOp, makeProfile, upgradeSession } from '../../server/ops.js';
import { unitStamp } from '../../shared/units-split.js';
import { captureState } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';

export const J = (x) => JSON.parse(JSON.stringify(x));
export const pt = (lng, lat) => ({ type: 'Point', coordinates: [lng, lat] });
const sq = (x, y, n) => ({ type: 'Polygon', coordinates: [[[x, y], [x + n, y], [x + n, y + n], [x, y + n], [x, y]]] });

export function base() {
  const c = country('middle');
  country('middle', { id: 'SYR', c });
  c.act('session:update', { patch: { settings: { gameDate: '2026-03-01' } } });
  const a = army(c, 'TUR', 'Kuzey');
  const b = army(c, 'SYR', 'Guney');
  const d = c.act('faction:create', { faction: { name: 'Dogu' } }).data.faction.id;
  c.act('faction:relation', { a, b, relation: 'hostile' });
  const l2 = c.act('layer:create', { layer: { name: 'Cephe' } }).data.layer.id;
  const own = unit(c, a, 5000, [35, 39], { title: 'Kuzey Piyade', ammo: 40, repairs: [], recovering: [] });
  const foe = unit(c, b, 4000, [35.2, 39], { title: 'Guney Piyade' });
  const cut = unit(c, b, 900, [36, 39], { title: 'Kale', cutOff: true });
  const hq = unit(c, a, 50, [34.5, 39], { title: 'Karargah' });
  c.act('command:create', { itemId: hq, level: 'army', ids: [] });
  const pal = c.act('palette:create', { entry: { name: 'Sari', color: '#eab308' } }).data.entry;
  const pal2 = c.act('palette:create', { entry: { name: 'Mor', color: '#9333ea' } }).data.entry;
  c.act('country:update', { code: 'LBN', patch: { name: 'Lubnan', visibility: { mode: 'public' }, geometry: sq(35, 33, 1) } });
  const two = makeProfile({ username: 'masa2', displayName: 'Masa 2', role: 'admin', passHash: c.admin.passHash });
  const del = makeProfile({ username: 'kuzey', displayName: 'Kuzey', role: 'delegate', passHash: c.admin.passHash });
  c.s.profiles = [...c.s.profiles, two, del];
  c.act('session:update', { patch: { settings: { gameDate: '2026-05-10' } } });
  const rep = battle(c, [own], [foe], { [foe]: { killed: 100, captured: 300 }, [own]: { killed: 200 } }, { winner: 'A', apply: false });
  c.s.battles = c.s.battles.map((q) => (q.id === rep.id ? { ...q, sides: q.sides.map((k) => (k.key === 'B' ? { ...k, captor: a } : k)) } : q));
  return { s: c.s, ids: { a, b, d, l1: c.s.layers[0].id, l2, own, foe, cut, hq, pal: pal && pal.id, pal2: pal2 && pal2.id, type: c.s.unitTypes[0].id, rep: rep.id, del: del.id, admin: c.admin.id, two: two.id } };
}

// Ayni temelden taze bir komite; iki masa, her birinin kendi sirasi
export function world(b) {
  const w = { s: upgradeSession(J(b.s), () => {}), ids: b.ids, history: createHistory(), now: 1e6, file: '' };
  w.desks = [b.ids.admin, b.ids.two].map((id, i) => {
    const tab = `sekmeAnahtari_v49k2${i}`;
    const me = () => w.s.profiles.find((p) => p.id === id);
    // Geri al/ileri al damgasi w.now ile ilerler: arka arkaya ayni milisaniyede kosunca adim taniyinmaz olmasin.
    const go = (kind) => {
      const h = w.history.forTab(w.s, me(), tab);
      const history = { ...h, run: (dir, r) => h.run(dir, r, (w.now += 5000)) };
      return applyOp(w.s, me(), { kind }, { history }).data.history;
    };
    return {
      act(kind, payload = {}) {
        const before = captureHistory(w.s, captureState(w.s));
        const op = { kind, ...J(payload) };
        const res = applyOp(w.s, me(), op, {});
        w.history.record(w.s, { profile: me(), tab, op, res, before, now: (w.now += 5000) });
        return res;
      },
      undo: () => go('history:undo'),
      redo: () => go('history:redo'),
    };
  });
  w.restart = () => {
    const out = w.history.dump(w.s);
    if (out) w.file = out.text;
    w.s = upgradeSession(J(w.s), () => {});
    w.history = createHistory({ load: () => (w.file ? JSON.parse(w.file) : null) });
  };
  return w;
}

// Karsilastirilan icerik: damga ve egilim oku sayilmaz (oku o anki son degisiklik belirler)
export const content = (s) => {
  const y = J({ govs: s.govs || {}, items: [...s.items].sort((p, q) => (p.id < q.id ? -1 : 1)), factions: s.factions, countries: s.countries, layers: s.layers,
    palette: s.palette, unitTypes: s.unitTypes, settings: s.settings, battles: s.battles, relations: s.relations, balance: s.balance });
  for (const x of [...y.items, ...Object.values(y.govs), ...Object.values(y.countries)]) { delete x.updatedAt; delete x.prev; }
  for (const x of y.battles) { delete x.replay; delete x.appliedAt; }
  return y;
};

const stampAt = (s, id) => { const it = s.items.find((x) => x.id === id); return unitStamp(it, s.layers.find((l) => l.id === it.layerId)); };
const item = (patch) => (i) => ['item:update', { id: i.own, patch }];
const gov = (p) => () => ['gov:update', { id: 'TUR', ...p }];
// Kayit turu -> { ad: islem }. Ayni turde her cift ayri alanlara dokunur; overlap: gercekten ayni bolmeye yazan ciftler
export const OPS = {
  item: {
    ad: item({ title: 'Yeni ad' }), aciklama: item({ description: 'not' }), durum: item({ status: 'damaged' }), gorsel: item({ imageUrl: 'https://ornek.test/a.png' }),
    boy: item({ icon: { size: 60 } }), renk: item({ icon: { color: '#14b8a6' } }), yer: item({ geometry: pt(35.5, 39.5) }), kaydir: (i) => ['items:move', { ids: [i.own, i.hq], dLng: 0.1, dLat: 0 }],
    kuvvet: (i) => ['item:update', { id: i.own, patch: { forces: [{ typeId: i.type, count: 7000 }] } }], ikmal: (i) => ['item:resupply', { ids: [i.own], to: 100 }],
    tahkimat: item({ fort: 'trench' }), tecrube: item({ veterancy: 2 }), katman: (i) => ['item:update', { id: i.own, patch: { layerId: i.l2 } }],
    gider: item({ payer: '-' }), sira: (i) => ['item:reorder', { layerId: i.l1, ids: [i.foe, i.own] }], bag: (i) => ['command:assign', { ids: [i.own], commandId: i.hq }],
    bol: (i, s) => ['unit:split', { id: i.own, expect: stampAt(s, i.own), rows: [{ count: 2, mode: 'equal' }], rest: 'main', keep: 'command', command: { level: 'brigade' }, spreadKm: 5 }], takviye: (i) => ['unit:reinforce', { ids: [i.own], size: 'p25' }],
    tarih: () => ['session:update', { patch: { settings: { gameDate: '2026-06-10' } } }], sonuc: (i) => ['battle:apply', { id: i.rep }],
  },
  faction: {
    ad: (i) => ['faction:update', { id: i.a, patch: { name: 'Kuzey 2' } }], renk: (i) => ['faction:update', { id: i.a, patch: { color: '#14b8a6' } }],
    aciklama: (i) => ['faction:update', { id: i.a, patch: { description: 'not' } }], ulke: (i) => ['faction:update', { id: i.a, patch: { country: 'SYR' } }],
    taraf: (i) => ['party:update', { factionId: i.a, patch: { name: 'Kuzey 3' } }], lejant: (i) => ['party:legend', { factionId: i.a, on: true }],
    esir: (i) => ['faction:prisoners', { id: i.a, factionId: i.d, count: 40 }], teslim: (i) => ['unit:surrender', { id: i.cut, to: i.a }], giris: (i) => ['party:link', { links: [{ factionId: i.a, profileIds: [i.del] }] }],
    sonuc: (i) => ['battle:apply', { id: i.rep }],
  },
  country: {
    ad: () => ['country:update', { code: 'LBN', patch: { name: 'Baska ad' } }], aciklama: () => ['country:update', { code: 'LBN', patch: { description: 'not' } }],
    renk: () => ['country:update', { code: 'LBN', patch: { style: { color: '#14b8a6' } } }], kalinlik: () => ['country:update', { code: 'LBN', patch: { style: { weight: 5 } } }],
    sinir: () => ['country:update', { code: 'LBN', patch: { geometry: sq(35, 33, 2) } }], baskent: () => ['country:update', { code: 'LBN', patch: { capital: { name: 'Beyrut', lat: 33.9, lng: 35.5 } } }],
  },
  layer: {
    ad: (i) => ['layer:update', { id: i.l1, patch: { name: 'Kuzey cephesi' } }], kilit: (i) => ['layer:update', { id: i.l1, patch: { locked: true } }],
    ac: (i) => ['layer:update', { id: i.l1, patch: { visibility: { mode: 'public' } } }], sira: (i) => ['layer:reorder', { ids: [i.l2, i.l1] }],
  },
  palette: {
    ad: (i) => ['palette:update', { id: i.pal, patch: { name: 'Altin' } }], renk: (i) => ['palette:update', { id: i.pal, patch: { color: '#14b8a6' } }],
    desen: (i) => ['palette:update', { id: i.pal, patch: { pattern: 'hatch' } }], sira: (i) => ['palette:reorder', { ids: [i.pal2, i.pal] }],
  },
  type: {
    ad: (i) => ['unitType:update', { id: i.type, patch: { name: 'Hafif piyade' } }], carpan: (i) => ['unitType:update', { id: i.type, patch: { multiplier: 1.5 } }],
    not: (i) => ['unitType:update', { id: i.type, patch: { notes: 'not' } }], menzil: (i) => ['unitType:update', { id: i.type, patch: { rangeKm: 7 } }],
    hucum: (i) => ['unitType:update', { id: i.type, patch: { scores: { damage: 71 } } }], savunma: (i) => ['unitType:update', { id: i.type, patch: { scores: { morale: 72 } } }],
  },
  gov: {
    not: gov({ patch: { notes: 'not' } }), kabine: gov({ patch: { cabinet: [{ name: 'A. Bakan', role: 'Savunma' }] } }), parti: gov({ patch: { parties: [{ name: 'Birlik', support: 40, inGov: true }] } }),
    iliski: gov({ patch: { relations: [{ name: 'Kurgu Birligi', score: 7 }] } }), enflasyon: gov({ set: { 'econ.inflation': 12 } }), istikrar: gov({ set: { 'welfare.stability': 'low' } }),
    doktor: gov({ set: { 'health.doctors': 5 } }), gumruk: gov({ set: { 'econ.tariff': 9 } }), issiz: gov({ set: { 'econ.unemployed': 123456 } }),
    hareket: () => ['gov:ledger', { id: 'TUR', amount: 5e8, note: 'bagis' }], borc: () => ['gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 1e6, rate: 4, from: 'Banka' } }],
    yardim: () => ['gov:pay', { from: 'SYR', to: 'TUR', amount: 1e8, cur: 'USD', mode: 'grant' }], vergi: gov({ patch: { policy: { tax: 1 } } }),
    tarih: () => ['session:update', { patch: { settings: { gameDate: '2026-06-10' } } }], sonuc: (i) => ['battle:apply', { id: i.rep }],
    gizle: gov({ patch: { secret: ['cabinet'] } }), takviye: (i) => ['unit:reinforce', { ids: [i.own], size: 'p25' }],
  },
  session: {
    saat: (i, s) => ['session:update', { patch: { settings: { conditions: { weather: 'clear', ...s.settings.conditions, time: 'night' } } } }], hava: (i, s) => ['session:update', { patch: { settings: { conditions: { time: 'day', ...s.settings.conditions, weather: 'rain' } } } }],
    denge: () => ['session:balance', { patch: { lossRate: 2 } }], mevzi: () => ['session:balance', { patch: { trench: 0.1 } }],
  },
};
