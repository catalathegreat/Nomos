// Zorby Map: kurgusal Model BM kriz haritasi. Kriz Masasina ozel gecici olay modullerinin listesi (SPEC-v16 2.2).
// Her eleman bir uretectir: (staff, deps) => mod. staff: server/staff.js createStaff sonucu; deps: realtime.js'in
// verdigi yardimcilar ({ db, io, socketsOf, isAdmin, windowRate }). mod: { connection?, ready?, leave?,
// profilesChanged? } ya da null (null kaydedilmez). Kol C server/presence.js'i, kol B server/present-remote.js'i
// doldurur; bu dosyaya kollar dokunmaz. Zararsiz kod.

import { createPresence } from './presence.js';
import { createPresentRemote } from './present-remote.js';

export const STAFF_MODULES = [
  createPresence,
  createPresentRemote,
];
