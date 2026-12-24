// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Takviye islemi (docs/SPEC-v41.md 3.3), yalniz Kriz Masasi:
//   unit:reinforce { ids, size: 'p25' | 'p50' | 'full', stamp? } tek islem, tek geri al: sayilar, kasa ve defter satiri (src.army) birlikte; kasasi bos ulkede borc.
// Plan shared/reinforce.js'te; stamp pencerenin gosterdigi plandir, harita ya da ulke bu arada degistiyse islem reddedilir. Kasa yetmezse
// engellenmez (pencere uyarir). Elle yazilan sayi bedelsiz kalir (item:update).
import { REINFORCE_SIZES, canReinforce, reinforcePlans } from '../shared/reinforce.js';
import { MULTI_MAX } from '../shared/move.js';
import { normalizeGov, fitLedger } from '../shared/gov.js';
import { normalizeGameDate } from '../shared/schema.js';
import { lockedText } from '../shared/units-split.js';
import { oweMore } from '../shared/econ-link.js';
import { addToTreasury, putGov, stampGov } from './ops-gov.js';
import { fail, intelSaltOf, layerById, sameForDelegates, setTitle } from './ops-helpers.js';

const nameOf = (it) => String(it.title || it.titleEn || '').slice(0, 80);
// SPEC-v49 S-4: gemideki hava grubuna gelenler
function boarded(list, add) {
  const out = (Array.isArray(list) ? list : []).map((e) => ({ ...e }));
  for (const x of add) {
    const e = out.find((y) => y.typeId === x.typeId);
    if (e) e.count += x.count; else out.push({ ...x });
  }
  return out;
}
const nameEnOf = (it) => String(it.titleEn || it.title || '').slice(0, 80);

export function registerReinforceOps(H) {
  H['unit:reinforce'] = { admin: true, fn(s, P, op, r) {
    if (!Array.isArray(op.ids) || !op.ids.length || !op.ids.every((x) => typeof x === 'string')) fail('Takviye edilecek birlikleri seçin', 'Select the units to reinforce');
    const ids = [...new Set(op.ids)];
    if (ids.length > MULTI_MAX) fail(`Bir seferde en fazla ${MULTI_MAX} öğe değiştirilebilir`, `At most ${MULTI_MAX} items can be changed at once`);
    const size = REINFORCE_SIZES.find((x) => x.key === op.size);
    if (!size) fail('Takviye büyüklüğü geçersiz', 'The size of the reinforcement is invalid');
    const want = new Set(ids);
    const items = s.items.filter((it) => want.has(it.id));
    if (items.length !== ids.length) fail('Öğe bulunamadı', 'Item not found');
    if (!items.some(canReinforce)) fail('Seçimde takviye alabilecek birlik yok', 'No unit in the selection can be reinforced');
    const plan = reinforcePlans(s, ids, [size])[size.key];
    if (!plan.rows.length) fail('Bu büyüklükte eklenecek birim çıkmadı', 'This size adds no troops');
    if (op.stamp !== undefined && op.stamp !== plan.stamp) fail('Birlik ya da ülke bu arada değişti; takviyeye yeniden bakın', 'The unit or the country changed in the meantime; check the reinforcement again');
    const add = new Map(plan.rows.map((x) => [x.id, x.add]));
    for (const it of items) {
      const layer = add.has(it.id) ? layerById(s, it.layerId) : null;
      if (layer && layer.locked) { const x = lockedText(nameOf(it), nameEnOf(it)); fail(x.tr, x.en); }
    }
    const now = Date.now();
    const date = normalizeGameDate(s.settings && s.settings.gameDate);
    const cards = plan.payers.filter((p) => p.cost > 0).map((p) => {
      const old = s.govs[p.owner];
      const next = normalizeGov(p.blank ? oweMore(old, p.cost) : addToTreasury(old, -p.cost, { ...(date ? { date } : {}), amount: -p.cost, src: { army: p.cost } }), p.owner);
      return [p.owner, fitLedger(stampGov(old, next, now))];
    });
    // ---- yazim
    s.items = s.items.map((old) => {
      const rows = add.get(old.id);
      if (!rows) return old;
      const more = new Map(rows.map((x) => [x.typeId, x]));
      const forces = old.forces.map((x) => {
        const y = more.get(x.typeId);
        more.delete(x.typeId);
        return y ? { ...x, count: x.count + y.count, ...(y.embarked ? { embarked: boarded(x.embarked, y.embarked) } : {}) } : x;
      });
      for (const { typeId, count, embarked } of more.values()) if (count > 0) forces.push({ typeId, count, ...(embarked ? { embarked: boarded([], embarked) } : {}) });
      const next = { ...old, forces, updatedAt: now };
      if (op.size === 'full') delete next.toll; // SPEC-v47 C5: kayip yerine kondu
      if (sameForDelegates(old, next, intelSaltOf(s))) next.updatedAt = old.updatedAt;
      r.changed.items.add(old.id);
      return next;
    });
    for (const [id, card] of cards) { putGov(s, id, card); r.changed.govs.add(id); }
    const first = items.find((it) => add.has(it.id));
    const n = plan.rows.length;
    r.target = n === 1 ? first.id : '';
    if (n === 1) setTitle(r, nameOf(first), nameEnOf(first));
    else setTitle(r, `${n} birlik`, `${n} units`);
    r.data = { units: n, count: plan.count, payers: plan.payers.map(({ owner, cost }) => ({ owner, cost })) };
  } };
}
