// Zorby Map: kurgusal Model BM kriz haritasi. Bagli kumenin gecisli kapanisi (D V-3, son-kabul Y-1). Zararsiz kod.
// server/ops.js publish:linked ("Herkese yayinla") ve SPEC-v16 6 hazir guncelleme yayini ayni islevi kullanir; DOM ve
// ag yok, sunucu ve istemci (yayin onayi penceresi) ayni sonucu kurar.
//
// linkedClosure(state, kind, id, max) -> null (baslangic varligi yok) ya da
//   { targets: [{ kind, id, entity, idx? }], missing: Set<'kind:id'>, hideCodes: Set<'country:KOD'>, tooMany: bool }
// Kume `linked` baglarinin BFS kapanisidir: donguler ve tekrarlar bir kez sayilir; bulunamayan bag `missing`e girer
// (ayni eksik varliga iki bag bir kez sayilir). Herhangi bir bag ulkeye `hide: true` diyorsa kod `hideCodes`e girer.
// Hedef sayisi max'i asarsa tooMany: true ve gezinti durur (cagiran hicbir sey yazmaz).

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const COUNTRY_RE = /^[A-Z0-9-]{2,8}$/;

export const refKey = (kind, id) => `${kind}:${kind === 'country' ? String(id).trim().toUpperCase() : id}`;

// { kind, id, entity, idx? } ya da null. Ogede idx, s.items icindeki yeridir.
export function linkedTarget(s, kind, id) {
  if (kind === 'item') {
    const items = Array.isArray(s && s.items) ? s.items : [];
    const idx = typeof id === 'string' ? items.findIndex((i) => i && i.id === id) : -1;
    return idx < 0 ? null : { kind, id, entity: items[idx], idx };
  }
  // ops.js'teki eski davranis birebir: oge disindaki her tur ulke dalina duser
  const code = typeof id === 'string' ? id.trim().toUpperCase() : '';
  const countries = isObj(s && s.countries) ? s.countries : {};
  const ov = COUNTRY_RE.test(code) ? countries[code] : null;
  return ov ? { kind, id: code, entity: ov } : null;
}

export function linkedClosure(s, kind, id, max = Infinity) {
  const main = linkedTarget(s, kind, id);
  if (!main) return null;
  const targets = [main];
  const seen = new Set([refKey(main.kind, main.id)]);
  const missing = new Set();
  const hideCodes = new Set();
  for (let i = 0; i < targets.length; i++) {
    for (const ref of Array.isArray(targets[i].entity.linked) ? targets[i].entity.linked : []) {
      if (!ref || typeof ref.id !== 'string') continue;
      const k = refKey(ref.kind, ref.id);
      if (ref.kind === 'country' && ref.hide === true) hideCodes.add(k);
      if (seen.has(k) || missing.has(k)) continue;
      const tg = linkedTarget(s, ref.kind, ref.id);
      if (!tg) { missing.add(k); continue; }
      seen.add(k);
      targets.push(tg);
      if (targets.length > max) return { targets, missing, hideCodes, tooMany: true };
    }
  }
  return { targets, missing, hideCodes, tooMany: false };
}
