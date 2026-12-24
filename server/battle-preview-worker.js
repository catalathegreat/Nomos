// Guc onizlemesinin iscisi (v50). Kurgusal MUN kriz oyunu: motor birkac kez denenir, ana is parcacigi beklemez. Surekli acik kalir (her tikta
// yeni isci acilmaz); server/battle-preview.js bosta kalinca kapatir. Disk, ag ve oturum verisi yok.
// Mesaj: { id, input } -> { id, ok: true, res: { ratio, silent } } ya da { id, ok: false, message }
import { parentPort } from 'node:worker_threads';
import { simulateBattle } from '../shared/combat.js';
import { previewStrength } from './battle-preview-core.js';

parentPort.on('message', ({ id, input }) => {
  try {
    parentPort.postMessage({ id, ok: true, res: previewStrength(input, simulateBattle) });
  } catch (e) {
    parentPort.postMessage({ id, ok: false, message: String((e && e.message) || e).slice(0, 300) });
  }
});
