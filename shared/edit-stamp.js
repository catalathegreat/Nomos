// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Duzenleme kutusunun acildigi andaki kaydin icerik ozeti (SPEC-v46 Y7,
// AL-01): bulten ve anlasma kaydedilirken gider; sunucu farkli bulursa reddeder, boylece oteki masanin arada gizledigi kayit acik duran
// kutudan yeniden yayinlanmaz. updatedAt yetmez: gorunurluk degisince bilerek oynamaz (delege zamani okumasin). Sir degildir.
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
export function editStamp(record) {
  const { pinned: _p, ...rest } = record || {}; // sabitlemek icerigi degistirmez // eslint-disable-line no-unused-vars
  const s = JSON.stringify(sorted(rest));
  let a = 0x811c9dc5;
  let b = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = (Math.imul(b, 31) + c) >>> 0;
  }
  return `${a.toString(36)}-${b.toString(36)}`;
}
