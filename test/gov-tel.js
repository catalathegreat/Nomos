// Zorby Map: kurgusal Model BM kriz haritasi. Soketten okuyan sinamalar icin: hukumet karti yamasi yalniz degisen alanlari tasir
// (SPEC-v46 O1, govs.set); istemci gibi (public/js/store.js applyPatch) birlestirir, iletiyi butun kartla (govs.upsert) verir.
export function wholeGovs() {
  let cards = {};
  return (event, data) => {
    if (event === 'state') { cards = { ...(data.govs || {}) }; return data; }
    if (event !== 'patch' || !data.govs) return data;
    const upsert = [...data.govs.upsert];
    for (const { id, set, unset = [] } of data.govs.set || []) {
      if (!cards[id]) throw new Error(`elde olmayan karta parca yama: ${id}`);
      const card = { ...cards[id], ...set };
      for (const k of unset) delete card[k];
      upsert.push(card);
    }
    for (const g of upsert) cards[g.id] = g;
    for (const id of data.govs.remove) delete cards[id];
    return { ...data, govs: { upsert, remove: data.govs.remove } };
  };
}
