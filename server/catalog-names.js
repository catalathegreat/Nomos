// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz masa oyunu). Hazir katalogun iki dilli adlari (SPEC-v48 A2): eski komitenin tek dilli
// katalog turu istemciye ve rapora iki dilde gider, kayit degismez (shared/given-names.js withCatalogName). Dosya ilk gerektiginde bir kez okunur.
import fs from 'node:fs';
import { setCatalogNamer } from '../shared/given-names.js';

let names = null;
function load() {
  try {
    const { records } = JSON.parse(fs.readFileSync(new URL('../public/data/katalog.json', import.meta.url), 'utf8'));
    return new Map(records.filter((r) => r.name && r.nameEn && r.name !== r.nameEn).map((r) => [r.id, { name: r.name, nameEn: r.nameEn }]));
  } catch { return new Map(); } // katalog okunamazsa ad kayittaki gibi kalir
}
setCatalogNamer((id) => (names || (names = load())).get(id) || null);
