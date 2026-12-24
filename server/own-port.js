// Port gercekten bizim mi (v49 T-2)? Windows, baska bir program 127.0.0.1'de ya da ::1'de ayni portu tutarken 0.0.0.0 dinlemesine izin
// verir: EADDRINUSE gelmez ama tarayici (ve tunel) o programa gider. Her yerel adrese bir TCP baglantisi acilir; kabul eden
// biz degilsek port baskasinindir. HTTP konusulmaz, yanit beklenmez: karsidaki program ne olursa olsun ayni yol.
import net from 'node:net';

export const LOCAL_ADDRESSES = ['127.0.0.1', '::1'];
// Yerel adresler yalniz butun adresleri ya da yerel adresi dinleyen sunucuda yoklanir; HOST belirli bir ag adresiyse yalniz o adres (v49 X-4:
// yerel adresteki program o sunucuya engel degildir)
const probed = (address) => (['0.0.0.0', '::', ...LOCAL_ADDRESSES].includes(address) ? LOCAL_ADDRESSES : [address]);
const CONNECT_MS = 1000; // yerel adreste kabul ya da ret hemen gelir; gelmezse o adreste kimse yok sayilir
const ACCEPT_MS = 3000; // cekirdek baglantiyi kabul etti ama olay bize ulasmadi: bu kadar sonra baskasinin sayilir

// server: dinleyen net/http sunucusu. Doner: portu tutan baska programin adresi ya da null
export async function portTakenBy(server, { addresses, acceptMs = ACCEPT_MS } = {}) {
  const { port, address } = server.address();
  const mine = new Set(); // sunucumuza gelen baglantilarin karsi portlari
  let wake = () => {};
  const onConnection = (s) => { mine.add(`${s.remotePort}`); wake(); };
  server.on('connection', onConnection);
  try {
    for (const host of addresses || probed(address)) {
      const c = net.connect({ host, port });
      c.on('error', () => {});
      try {
        const open = await new Promise((resolve) => {
          const t = setTimeout(() => resolve(false), CONNECT_MS);
          c.once('connect', () => { clearTimeout(t); resolve(true); });
          c.once('error', () => { clearTimeout(t); resolve(false); });
        });
        if (!open) continue;
        const from = `${c.localPort}`;
        if (!mine.has(from)) {
          await new Promise((resolve) => {
            const t = setTimeout(resolve, acceptMs);
            wake = () => { if (mine.has(from)) { clearTimeout(t); resolve(); } };
          });
        }
        if (!mine.has(from)) return host;
      } finally { c.destroy(); }
    }
    return null;
  } finally { server.off('connection', onConnection); }
}
