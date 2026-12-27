// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol D, P-7: dosyadan acilan komitede taraf girisi sayisina masa
// hesaplari girmez.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modalRoot, wait } from '../yardimcilar/v25-komutanlik-ortak.js'; // sahte DOM ve /shared/ yolu
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
const { projectStats, showJoinCode } = await import('../../public/js/io/project.js');

const file = (parties, admins) => ({ name: 'Deneme', profiles: [...Array.from({ length: parties }, () => ({ role: 'delegate' })), ...Array.from({ length: admins }, () => ({ role: 'admin' }))] });

test('6 taraf ve 1 masa hesabi: "6 taraf girişi, 1 Kriz Masası hesabı"', async () => {
  const st = projectStats(file(6, 1));
  assert.deepEqual([st.profiles, st.parties, st.admins], [7, 6, 1]);
  const done = showJoinCode({ code: 'ABCD2345', name: 'Deneme' }, st);
  await wait();
  assert.match(modalRoot.textContent, /\(6 taraf girişi, 1 Kriz Masası hesabı\)/);
  fire(modalRoot.querySelector('.modal-foot button'), 'click');
  await done;
  assert.equal(projectStats({}).parties, 0);
});
