// Catisma animasyonu (docs/SPEC-v5.md 8). Harita kabinin ustunde tek bir tuval: atislar, patlamalar, ucaklar. Tuval tiklamayi
// engellemez, yalniz oynarken vardir. Renk anlam tasimaz: iki yanin atesi ayni renktedir, kimin kim oldugu efektten okunmaz.
import { store } from './store.js';
import { el } from './ui.js';
import { getMap } from './map.js';
import { shiftAtSpot, spreadRev } from './render.js';
import { t } from '/shared/i18n.js';
import { fxView } from '/shared/battlefx.js';
import { releasePoint } from '/shared/strike.js';
import { centerLngOf, shiftAt } from './view-copy.js';

const TAU = Math.PI * 2;
const MAX_EFFECTS = 2600; // aynı anda bekleyen efekt: turlar sirasi gelince kurulur
const ROUND_SHOTS_FULL = 30; // turda bundan fazla atis varsa her atisin efekti seyrelir
const TAIL_MS = 1400; // son patlamanin dumani cizelgeden sonra da sonsun
const START_DELAY_MS = 700; // Kriz Masasinin haritasi catismaya uzanirken
const rand = (a, b) => a + Math.random() * (b - a);
const ease = (x) => x * x * (3 - 2 * x);
const clamp01 = (x) => Math.max(0, Math.min(1, x));

let run = null; // { canvas, ctx, effects, start, ... }
let applying = null; // bu oturumun uyguladigi rapor (v49 Z-2): yayin onaydan once ulasir
let lastPlay = null; // onun oynatmasinin sozu

const prefersCalm = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const isDark = () => document.documentElement.getAttribute('data-theme') !== 'light';

function palette() {
  return isDark()
    ? { blend: 'lighter', tracer: '255,214,130', flash: '255,240,200', fire: '255,140,60', smoke: '205,205,212', trail: '225,225,232', ring: '255,200,120', plane: '235,238,245' }
    : { blend: 'source-over', tracer: '214,120,20', flash: '255,190,90', fire: '232,88,20', smoke: '70,70,78', trail: '110,110,118', ring: '200,100,20', plane: '40,44,52' };
}

// SPEC-v30: her nokta gorunum merkezine en yakin dunya kopyasinda (catisma 180 cevresindeyse atis obur yana kacmaz). Merkez
// kare basinda bir kez okunur (run.cLng); yoksa kaydirma 0, eski davranis.
const lngOf = (ll) => (Array.isArray(ll) ? ll[1] : ll && ll.lng);
const nearView = (ll, c) => {
  const s = shiftAt(c, lngOf(ll));
  if (!s) return ll;
  return Array.isArray(ll) ? [ll[0], ll[1] + s, ...ll.slice(2)] : { lat: ll.lat, lng: ll.lng + s };
};
const screen = (ll) => {
  const p = getMap().latLngToContainerPoint(run ? nearView(ll, run.cLng) : ll);
  const [dx, dy] = shiftOf(ll);
  return [p.x + dx, p.y + dy];
};

// v49 Y-4: yan yana acilmis ikonun atisi, patlamasi ve yuruyusunun basi ikonun gorundugu yerde. Pay efekt boyunca izlenir (yakinlasinca
// degisir); ikon sonucla yerinden kalkinca son hali kalir. Nokta: [enlem, boylam] dizisi; id yalniz masada gelir, mid havadaki yer
const shifts = new WeakMap(); // nokta -> { rev, at }
function shiftOf(ll) {
  if (!Array.isArray(ll)) return [0, 0];
  if (ll.mid) {
    const [a, b, k] = ll.mid;
    const [p, q] = [shiftOf(a), shiftOf(b)];
    return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
  }
  const rev = spreadRev();
  let s = shifts.get(ll);
  if (!s || s.rev !== rev) {
    s = { rev, at: shiftAtSpot(ll.id, ll) || (s ? s.at : [0, 0]) };
    shifts.set(ll, s);
  }
  return s.at;
}
const spot = (ll, id) => (ll && id ? Object.assign([...ll], { id }) : ll);
// Sunucunun ve "Haritada izle"nin gorunumu: her nokta ikonunun kimligini tasir (delegede kimlik yok, nokta yalin kalir)
const withIds = (view) => ({
  ...view,
  rounds: view.rounds.map((r) => ({
    ...r,
    shots: r.shots.map((x) => ({ ...x, from: spot(x.from, x.fromId), to: spot(x.to, x.toId) })),
    downs: (r.downs || []).map((x) => ({ ...x, at: spot(x.at, x.itemId) })),
  })),
  ends: view.ends.map((x) => ({ ...x, at: spot(x.at, x.itemId) })),
  ...(Array.isArray(view.moves) ? { moves: view.moves.map((x) => ({ ...x, from: spot(x.from, x.itemId) })) } : {}),
});

// Efekt: { t0, t1, draw(ctx, k, now) } k: 0-1 ilerleme. Konum enlem-boylamda tutulur, her karede yansitilir: harita kayinca efekt
// yerinde kalir.
function add(effect) {
  if (run && (run.forced || run.effects.length < MAX_EFFECTS)) run.effects.push(effect);
}

function glow(ctx, x, y, r, rgb, alpha) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${alpha})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function impact(ll, dx, dy, t0, size) {
  const c = run.colors;
  const calm = run.calm;
  add({
    t0, t1: t0 + 420,
    draw(ctx, k) {
      const [x0, y0] = screen(ll);
      const x = x0 + dx;
      const y = y0 + dy;
      glow(ctx, x, y, size * (1.2 + 2.2 * k), c.flash, 0.9 * (1 - k));
      glow(ctx, x, y, size * (0.8 + 1.6 * k), c.fire, 0.8 * (1 - k));
      ctx.strokeStyle = `rgba(${c.ring},${0.55 * (1 - k)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, size * (0.6 + 3 * ease(k)), 0, TAU);
      ctx.stroke();
    },
  });
  if (calm) return;
  const sparks = Math.round(size / 2) + 3;
  for (let i = 0; i < sparks; i++) {
    const angle = rand(0, TAU);
    const speed = rand(0.6, 1.6) * size * 2;
    add({
      t0, t1: t0 + rand(320, 560),
      draw(ctx, k) {
        const [x0, y0] = screen(ll);
        const x = x0 + dx + Math.cos(angle) * speed * k;
        const y = y0 + dy + Math.sin(angle) * speed * k + 18 * k * k;
        ctx.fillStyle = `rgba(${c.tracer},${1 - k})`;
        ctx.fillRect(x - 1, y - 1, 2, 2);
      },
    });
  }
  const puffs = size > 7 ? 3 : 1;
  for (let i = 0; i < puffs; i++) {
    const ox = rand(-size, size);
    const oy = rand(-size, size) * 0.6;
    add({
      t0: t0 + 120, t1: t0 + rand(1000, 1500),
      draw(ctx, k) {
        const [x0, y0] = screen(ll);
        glow(ctx, x0 + dx + ox + 6 * k, y0 + dy + oy - 16 * k, size * (0.8 + 1.8 * k), c.smoke, 0.32 * (1 - k));
      },
    });
  }
}

// Atis izi: from ve to konum, arc piksel cinsinden kavis
function projectile(from, to, jitter, t0, dur, { arc = 0, width = 1.5, length = 0.16, rgb, trail = false, onHit = null }) {
  const c = run.colors;
  const color = rgb || c.tracer;
  const [fx, fy, tx, ty] = jitter;
  const at = (k) => {
    const a = screen(from);
    const b = screen(to);
    const x = a[0] + fx + (b[0] + tx - a[0] - fx) * k;
    const y = a[1] + fy + (b[1] + ty - a[1] - fy) * k - arc * 4 * k * (1 - k);
    return [x, y];
  };
  add({
    t0, t1: t0 + dur,
    draw(ctx, k) {
      const [hx, hy] = at(k);
      const [ex, ey] = at(Math.max(0, k - length));
      ctx.strokeStyle = `rgba(${color},0.95)`;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      glow(ctx, hx, hy, width * 3, color, 0.8);
    },
  });
  if (trail && !run.calm) {
    const puffs = Math.max(3, Math.round(dur / 70));
    for (let i = 0; i < puffs; i++) {
      const k = i / puffs;
      add({
        t0: t0 + dur * k, t1: t0 + dur * k + 700,
        draw(ctx, q) {
          const [x, y] = at(k);
          glow(ctx, x, y, 3 + 5 * q, c.trail, 0.28 * (1 - q));
        },
      });
    }
  }
  if (onHit) onHit(t0 + dur);
}

function muzzle(ll, dx, dy, t0) {
  const c = run.colors;
  add({
    t0, t1: t0 + 130,
    draw(ctx, k) {
      const [x, y] = screen(ll);
      glow(ctx, x + dx, y + dy, 9 * (1 - k * 0.4), c.flash, 0.9 * (1 - k));
    },
  });
}

// Ates altindaki birligin cevresi: tur boyu hafif nabiz
function zone(ll, t0, dur) {
  const c = run.colors;
  add({
    t0, t1: t0 + dur,
    draw(ctx, k, now) {
      const [x, y] = screen(ll);
      const beat = 0.5 + 0.5 * Math.sin(now / 170);
      ctx.strokeStyle = `rgba(${c.ring},${0.32 * Math.sin(Math.PI * k) * (0.6 + 0.4 * beat)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 26 + 4 * beat, 0, TAU);
      ctx.stroke();
    },
  });
}

function plane(ctx, x, y, angle, alpha) {
  const c = run.colors;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = `rgba(${c.plane},${alpha})`;
  ctx.beginPath();
  ctx.moveTo(10, 0);
  ctx.lineTo(-3, -2);
  ctx.lineTo(-5, -9);
  ctx.lineTo(-8, -9);
  ctx.lineTo(-7, -2);
  ctx.lineTo(-10, -1.5);
  ctx.lineTo(-11, -5);
  ctx.lineTo(-13, -5);
  ctx.lineTo(-12.5, 0);
  ctx.lineTo(-13, 5);
  ctx.lineTo(-11, 5);
  ctx.lineTo(-10, 1.5);
  ctx.lineTo(-7, 2);
  ctx.lineTo(-8, 9);
  ctx.lineTo(-5, 9);
  ctx.lineTo(-3, 2);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// Ucak: ussunden hedefe suzulur, bombalari birakir, ayni yoldan doner. Bir ucu gizliyse o tarafta gorunmez: gizli ussun yonu okunmaz
function sortie(shot, t0, dur, bombs) {
  const { from, to, far } = shot;
  const c = run.colors;
  const out = dur * 0.62;
  // Uzaktan atan ucak hedefe gelmez, donus noktasindan fuze birakir
  const turn = far && from && to ? releasePoint({ lat: from[0], lng: from[1] }, { lat: to[0], lng: to[1] }, far) : null;
  const end = turn ? [turn.lat, turn.lng] : to;
  if (from && to) run.flights.set(String(from), { from, to: end, t0, out });
  const offset = rand(-12, 12);
  const path = (k) => {
    const a = screen(from || end);
    const b = screen(end || from);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    return [a[0] + dx * k - (dy / len) * offset, a[1] + dy * k + (dx / len) * offset, Math.atan2(dy, dx)];
  };
  if (from && to) {
    add({
      t0, t1: t0 + out,
      draw(ctx, k) {
        const [x, y, angle] = path(ease(k));
        glow(ctx, x - Math.cos(angle) * 12, y - Math.sin(angle) * 12, 6, c.trail, 0.3);
        plane(ctx, x, y, angle, Math.min(1, k * 8));
      },
    });
    add({
      t0: t0 + out, t1: t0 + dur,
      draw(ctx, k) {
        const [x, y, angle] = path(1 - ease(k));
        plane(ctx, x, y, angle + Math.PI, 1 - k * k);
      },
    });
  }
  if (to) {
    const hit = t0 + out;
    for (let i = 0; i < bombs; i++) {
      const dx = rand(-30, 30);
      const dy = rand(-20, 20);
      if (turn) {
        projectile(end, to, [0, 0, dx, dy], hit + i * 110, rand(420, 620), {
          arc: 10, width: 1.8, length: 0.1, trail: true, onHit: (time) => impact(to, dx, dy, time, rand(8, 13)),
        });
      } else impact(to, dx, dy, hit + i * 110, rand(8, 13));
    }
  }
}

// Ucagin o andaki konumu. Hava savunmasi ussune degil havadaki ucaga ates eder
function planeAt(flight, time) {
  const k = ease(clamp01((time - flight.t0) / flight.out));
  const at = [flight.from[0] + (flight.to[0] - flight.from[0]) * k, flight.from[1] + (flight.to[1] - flight.from[1]) * k];
  return Object.assign(at, { mid: [flight.from, flight.to, k] });
}

// Vurulan ucak: havada patlar, dumanla duser
function crash(down, t0) {
  const flight = run.flights.get(String(down.at));
  if (!flight) return;
  const c = run.colors;
  const time = flight.t0 + flight.out * rand(0.55, 0.95);
  const at = planeAt(flight, time);
  impact(at, 0, 0, time, 12);
  const spin = rand(1.5, 3) * (Math.random() < 0.5 ? -1 : 1);
  add({
    t0: time, t1: time + 1100,
    draw(ctx, k) {
      const [x, y] = screen(at);
      const fall = 70 * k * k;
      glow(ctx, x + 6 * k, y + fall - 8, 5 + 6 * k, c.smoke, 0.5 * (1 - k));
      plane(ctx, x + 10 * k, y + fall, spin * k, 1 - k);
    },
  });
}

// It dalasi: onleme ucagi ucusun o anki yerine gider, iki ucak birbirine fuze atar. Gizli ucak gorunmez, yalniz gorunen taraf parlar
function dogfight(shot, t0, roundMs, n) {
  const { from, to } = shot;
  if (!from) return;
  if (!to) {
    // Karsi taraf gizli: ucak gorunur ama yonu rastgele, gizli ussun yeri okunmaz. Vurulursa dusmesi gorunsun diye ucus kaydedilir
    if (!run.flights.has(String(from))) sortie({ from, to: [from[0] + rand(-0.4, 0.4), from[1] + rand(-0.4, 0.4)] }, t0, roundMs * 0.9, 0);
    muzzle(from, 0, 0, t0 + roundMs * 0.35);
    return;
  }
  const meetAt = t0 + roundMs * 0.4;
  const prey = run.flights.get(String(to));
  const meet = prey ? planeAt(prey, meetAt) : [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  if (!run.flights.has(String(from))) sortie({ from, to: meet }, t0, roundMs * 0.9, 0);
  const own = run.flights.get(String(from));
  for (let i = 0; i < n; i++) {
    const start = meetAt + rand(-120, roundMs * 0.25);
    const at = planeAt(own, start);
    const dur = rand(320, 480);
    const dest = prey ? planeAt(prey, start + dur) : meet;
    const [bx, by] = [rand(-14, 14), rand(-14, 14)];
    projectile(at, dest, [0, 0, bx, by], start, dur, {
      arc: 8, width: 1.6, length: 0.12, trail: true, onHit: (hit) => impact(dest, bx, by, hit, rand(5, 8)),
    });
  }
}

function scheduleShot(shot, t0, roundMs, density) {
  const { from, to, fx, power, air } = shot;
  const n = Math.max(1, Math.round(Math.min(5, Number(power) || 1) * density));
  const span = roundMs * 0.72;
  const spread = (k) => [rand(-k, k), rand(-k, k)];
  const when = () => t0 + rand(0, span);
  if (to && !air) zone(to, t0, roundMs);
  // Hareket azaltma tercihinde mermi ve ucak yok: yalniz hedefteki patlama
  if (run.calm) {
    if (to && !air) for (let i = 0; i < n; i++) impact(to, rand(-20, 20), rand(-16, 16), when(), rand(6, 11));
    return;
  }
  if (fx === 'strike') {
    sortie(shot, t0, roundMs * 0.95, n + 1);
    return;
  }
  if (fx === 'intercept') {
    dogfight(shot, t0, roundMs, n);
    return;
  }
  // Tek ucu gorunen atis: yalniz gorunen tarafin isigi. Hedef gizliyse namlu parlar, atan gizliyse mermi duser
  if (!from || !to) {
    const reps = n * 2;
    for (let i = 0; i < reps; i++) {
      const start = when();
      const [dx, dy] = spread(22);
      if (from) muzzle(from, dx, dy, start);
      else if (!air) impact(to, dx, dy, start, fx === 'tracer' ? 3 : rand(6, 11));
    }
    return;
  }
  const aim = to;
  const flight = air ? run.flights.get(String(to)) : null;
  const skyAt = (time) => (flight ? planeAt(flight, time) : to); // ucus yoksa ussun ustu
  const lift = air && !flight ? -30 : 0;
  const airStart = () => (flight ? flight.t0 + flight.out * rand(0.1, 0.9) : t0 + rand(0, roundMs * 0.5));
  if (fx === 'tracer' || fx === 'flak') {
    const reps = n * 5;
    for (let i = 0; i < reps; i++) {
      const start = air ? airStart() : when();
      const dur = rand(170, 300);
      const dest = air ? skyAt(start + dur) : aim;
      const [ax, ay] = spread(16);
      const [bx, by] = spread(26);
      projectile(from, dest, [ax, ay, bx, by + lift], start, dur, { width: 1.2, length: 0.28 });
      if (i % 3 === 0) muzzle(from, ax, ay, start);
      if (fx === 'tracer' && i % 4 === 0) impact(dest, bx, by, start + dur, 3);
      if (fx === 'flak' && i % 3 === 0) impact(dest, bx, by + lift, start + dur, 5);
    }
    return;
  }
  if (fx === 'cannon') {
    for (let i = 0; i < n * 3; i++) {
      const start = when();
      const [ax, ay] = spread(14);
      const [bx, by] = spread(24);
      muzzle(from, ax, ay, start);
      projectile(from, aim, [ax, ay, bx, by], start, 230, { width: 2, length: 0.35, onHit: (hit) => impact(aim, bx, by, hit, rand(6, 9)) });
    }
    return;
  }
  if (fx === 'shell' || fx === 'rocket') {
    const rocket = fx === 'rocket';
    for (let i = 0; i < n * 3; i++) {
      const start = t0 + rand(0, roundMs * 0.55);
      const [ax, ay] = spread(12);
      const [bx, by] = spread(30);
      muzzle(from, ax, ay, start);
      projectile(from, aim, [ax, ay, bx, by], start, rand(650, 950), {
        arc: rocket ? 42 : 70, width: rocket ? 2 : 1.6, length: rocket ? 0.1 : 0.06, trail: rocket,
        onHit: (hit) => impact(aim, bx, by, hit, rand(8, 13)),
      });
    }
    return;
  }
  // missile: dumanli duz fuze
  for (let i = 0; i < n; i++) {
    const start = air ? airStart() : t0 + rand(0, roundMs * 0.5);
    const dur = rand(620, 860);
    const dest = air ? skyAt(start + dur) : aim;
    const [ax, ay] = spread(10);
    const [bx, by] = spread(22);
    muzzle(from, ax, ay, start);
    projectile(from, dest, [ax, ay, bx, by + lift], start, dur, {
      arc: air ? 16 : 6, width: 1.8, length: 0.08, trail: true, onHit: (hit) => impact(dest, bx, by + lift, hit, rand(7, 11)),
    });
  }
}

// Tur sirasi gelince kurulur: butun turlar basta kurulsa ilk turlar efekt sinirini doldurur, sonrakiler bos oynar
function scheduleRound(index) {
  const { rounds } = run.view;
  const round = rounds[index];
  const t0 = run.start + index * run.roundMs;
  const density = Math.min(1, ROUND_SHOTS_FULL / Math.max(1, round.shots.length));
  run.flights = new Map();
  // Once vuran ucaklar, sonra onlari karsilayan ucaklar, en son eskortun cevabi: her ucak karsisindakinin yolunu bilsin
  const raiders = new Set(round.shots.filter((x) => x.fx === 'strike' && x.from).map((x) => String(x.from)));
  const rank = (x) => (x.fx === 'strike' ? 0 : x.fx === 'intercept' ? (x.to && raiders.has(String(x.to)) ? 1 : 2) : 3);
  for (const shot of [...round.shots].sort((a, b) => rank(a) - rank(b))) scheduleShot(shot, t0, run.roundMs, density);
  if (!run.calm) for (const down of round.downs || []) crash(down, t0);
}

function scheduleEnd(end, t0) {
  const c = run.colors;
  run.forced = true; // sonuc efekti sinira takilmaz
  if (end.fate === 'destroyed') {
    for (let i = 0; i < 6; i++) impact(end.at, rand(-22, 22), rand(-18, 18), t0 + i * 90, rand(11, 17));
    run.forced = false;
    return;
  }
  // kirilan birlik: geriye dagilan halka
  add({
    t0, t1: t0 + 1100,
    draw(ctx, k) {
      const [x, y] = screen(end.at);
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = `rgba(${c.ring},${0.7 * (1 - k)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 22 + 34 * ease(k), 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    },
  });
  run.forced = false;
}

// Temasa ilerleme (docs/SPEC-v11.md karar 2): ikon cikis noktasindan varis noktasina yurur. Kesik cizgi ve kayan isaret;
// varista bir halka catisma boyunca kalir (atislar oradan cikar, ikonun kendisi sonuc uygulaninca tasinir). Renk anlam
// tasimaz: iki yanin yuruyusu ayni renktedir. Hareket azaltma tercihinde kayan isaret yok, yalniz yol ve varis halkasi.
// SPEC-v12 3.2: yuruyus ara nokta tasiyorsa (move.via, denizin cevresinden dolasma) isaret o noktalardan gecer.
function march(move, t0, dur, until) {
  const c = run.colors;
  const { from, to } = move;
  const stops = [from, ...(Array.isArray(move.via) ? move.via.filter((p) => Array.isArray(p) && p.length === 2) : []), to];
  // Yolun ekrandaki kirik cizgisi ve k (0-1) oranindaki nokta: [x, y, aci, gecilen kose sayisi]
  const along = (k) => {
    const pts = stops.map(screen);
    const lens = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
    const total = lens.reduce((n, v) => n + v, 0);
    let left = total * k;
    for (let i = 0; i < lens.length; i++) {
      if (left <= lens[i] || i === lens.length - 1) {
        const f = lens[i] > 0 ? Math.min(1, left / lens[i]) : 1;
        const [ax, ay] = pts[i];
        const [bx, by] = pts[i + 1];
        return { pts, x: ax + (bx - ax) * f, y: ay + (by - ay) * f, angle: Math.atan2(by - ay, bx - ax), passed: i };
      }
      left -= lens[i];
    }
    return { pts, x: pts[0][0], y: pts[0][1], angle: 0, passed: 0 };
  };
  const path = (ctx, at, alpha) => {
    const [ax, ay] = at.pts[0];
    ctx.setLineDash([7, 6]);
    ctx.strokeStyle = `rgba(${c.trail},${alpha})`;
    ctx.lineWidth = 2;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    for (let i = 1; i <= at.passed; i++) ctx.lineTo(at.pts[i][0], at.pts[i][1]);
    ctx.lineTo(at.x, at.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(ax, ay, 5, 0, TAU);
    ctx.stroke();
  };
  if (!run.calm) {
    add({
      t0, t1: t0 + dur,
      draw(ctx, k) {
        const at = along(ease(k));
        const { x, y, angle } = at;
        path(ctx, at, 0.85);
        glow(ctx, x, y, 14, c.ring, 0.5);
        // ok ucu: yuruyus yonunu gosterir
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.fillStyle = `rgba(${c.plane},0.95)`;
        ctx.beginPath();
        ctx.moveTo(9, 0);
        ctx.lineTo(-6, -6);
        ctx.lineTo(-2, 0);
        ctx.lineTo(-6, 6);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      },
    });
  }
  const arrive = run.calm ? t0 : t0 + dur;
  add({
    t0: arrive, t1: Math.max(arrive + 900, until),
    draw(ctx, k, now) {
      const at = along(1);
      const { x, y } = at;
      const fade = Math.min(1, (1 - k) * 6);
      path(ctx, at, 0.45 * fade);
      const beat = 0.5 + 0.5 * Math.sin(now / 260);
      ctx.strokeStyle = `rgba(${c.ring},${(0.55 + 0.25 * beat) * fade})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 11 + 2 * beat, 0, TAU);
      ctx.stroke();
    },
  });
}

function scheduleMarch(view, t0, until) {
  if (!Array.isArray(view.moves) || !view.moves.length) return;
  run.forced = true; // yuruyus efekt sinirina takilmaz
  for (const move of view.moves) if (move && move.from && move.to) march(move, t0, view.marchMs || 0, until);
  run.forced = false;
}

function resize() {
  if (!run) return;
  const { canvas, ctx } = run;
  const box = getMap().getContainer();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(box.clientWidth * dpr);
  canvas.height = Math.round(box.clientHeight * dpr);
  canvas.style.width = `${box.clientWidth}px`;
  canvas.style.height = `${box.clientHeight}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function frame(now) {
  if (!run) return;
  run.cLng = centerLngOf(getMap());
  const { ctx, canvas, colors } = run;
  Object.assign(colors, palette()); // oynarken tema degisebilir
  while (run.next < run.total && now >= run.start + run.next * run.roundMs - 40) {
    scheduleRound(run.next);
    run.next += 1;
  }
  if (!run.endsDone && now >= run.endsAt) {
    run.endsDone = true;
    for (const end of run.view.ends) scheduleEnd(end, now);
  }
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = colors.blend;
  run.effects = run.effects.filter((e) => now < e.t1);
  for (const e of run.effects) {
    if (now < e.t0) continue;
    e.draw(ctx, clamp01((now - e.t0) / (e.t1 - e.t0)), now);
  }
  // Yuruyus surerken (SPEC-v11) tur 0: serit "Ilerleme" der
  const round = run.marchMs && now < run.start ? 0 : Math.min(run.total, Math.floor((now - run.start) / run.roundMs) + 1);
  if (round !== run.round) {
    run.round = round;
    run.setRound(round);
  }
  if (now >= run.finishAt) { run.done.resolve(); if (!run.local) store.releaseHeld(); }
  if (now >= run.stopAt && !run.effects.length) { stop(); return; }
  if (now >= run.stopAt + 2000) { stop(); return; }
  run.raf = requestAnimationFrame(frame);
}

// settle false: ekran temizlenir ama bekleyen uygulama sure dolana dek bekler (kip degisimi sonucu erken yazmasin)
function stop({ settle = true } = {}) {
  if (!run) return;
  cancelAnimationFrame(run.raf);
  run.observer.disconnect();
  const map = getMap();
  map.off('zoomanim', run.hide);
  map.off('zoomend', run.show);
  if (run.onKey) window.removeEventListener('keydown', run.onKey, true);
  // SPEC-v13 A-2: odak Atla'daysa ya da kaybolduysa izlemeyi baslatan ogeye doner; kullanici baska yere gectiyse dokunulmaz
  const active = document.activeElement;
  const opener = run.opener && (!active || active === document.body || run.banner.contains(active)) ? run.opener : null;
  run.canvas.remove();
  run.banner.remove();
  if (run.restoreDrawer) run.restoreDrawer();
  if (opener && opener.isConnected) { try { opener.focus({ preventScroll: true }); } catch { /* odak verilemedi */ } }
  if (settle) run.done.resolve();
  const { local } = run;
  run = null;
  if (!local) store.releaseHeld();
}

// SPEC-v13 A-2: dar ekranda (720 px ve alti) Kriz Masasinin kendi oynatmasi (Haritada izle ya da Sonuclari uygula)
// baslarken sol cekmece kapanir, bitince eski haline doner. Genis ekranda ve cekmece zaten kapaliyken dokunulmaz.
const narrowScreen = () => !!(window.matchMedia && window.innerWidth > 0 && window.matchMedia('(max-width: 720px)').matches);
export function collapseDrawerForFx(body = document.body, narrow = narrowScreen()) {
  if (!narrow || !body || body.classList.contains('left-collapsed')) return () => {};
  body.classList.add('left-collapsed');
  return () => { body.classList.remove('left-collapsed'); };
}

// SPEC-v13 A-2: Escape yalniz bu sekmede oynayan ve atlanabilen animasyonu atlar (delegenin izledigi ya da herkese
// giden oynatmada hicbir sey yapmaz). Acik pencere, sunum kipi, etkin cizim araci ve metin kutusu kendi Esc'ini kullanir;
// degistirici tuslu Esc ve baska tuslar (geri al Ctrl+Z) karismaz.
export function fxEscapeSkips(e, { local = false, skippable = false, modalOpen = false, menuOpen = false, presenting = false, tool = 'select' } = {}) {
  if (!e || e.key !== 'Escape' || e.defaultPrevented) return false;
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
  // v13 duzeltme RA-2: acik menu (hesap menusu, sag tik, Gozuyle bak) Esc'i once kendisi kapatir; animasyon surer
  if (!local || !skippable || modalOpen || menuOpen || presenting) return false;
  if (tool && tool !== 'select') return false;
  const target = e.target;
  if (target && typeof target.closest === 'function' && target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return false;
  return true;
}

export function fxKeyState() {
  return {
    local: !!(run && run.local),
    skippable: !!(run && run.skippable),
    modalOpen: !!document.querySelector('.modal-backdrop') || document.body.classList.contains('modal-open'),
    // popupMenu (map.js) ve sag tik menusu (contextmenu.js) kapaninca DOM'dan kalkar
    menuOpen: !!document.querySelector('.menu-pop, .zm-cmenu'),
    presenting: typeof store.isPresenting === 'function' && !!store.isPresenting(),
    tool: store.tool,
  };
}

export const isFxPlaying = () => !!run;

function points(view) {
  const out = view.rounds.flatMap((r) => r.shots.flatMap((s) => [s.from, s.to])).filter(Boolean);
  // SPEC-v11: yuruyusun iki ucu da odak sinirina girer
  // SPEC-v12 3.2: dolasma yolunun ara noktalari da (yol haritanin disina tasmasin)
  const marches = (Array.isArray(view.moves) ? view.moves : []).flatMap((m) => [m.from, m.to, ...(Array.isArray(m.via) ? m.via : [])]).filter(Boolean);
  return [...out, ...view.ends.map((e) => e.at), ...marches];
}

function showOnMap(view) {
  const map = getMap();
  const c = centerLngOf(map);
  const list = points(view).map((p) => nearView(p, c)); // SPEC-v30: cizilecegi kopyaya uc
  if (!list.length) return;
  const bounds = L.latLngBounds(list);
  if (prefersCalm()) {
    map.fitBounds(bounds, { maxZoom: 11, animate: false, paddingTopLeft: [60, 120], paddingBottomRight: [60, 60] });
    return;
  }
  map.flyToBounds(bounds, { maxZoom: 11, duration: 0.7, paddingTopLeft: [60, 120], paddingBottomRight: [60, 60] });
}

function bannerFor(view, { skip, local = false }) {
  const label = view.mode === 'strike' ? t('Uzaktan vuruş', 'Ranged strike') : t('Çatışma', 'Battle');
  const step = el('span.fx-step');
  const wordOf = (n) => {
    // SPEC-v11: yuruyus surerken (tur 0) ya da yalniz yuruyus varken
    if (n < 1 || !view.rounds.length) return t('İlerleme', 'Advance');
    return view.mode === 'strike'
      ? t('Salvo {n}/{m}', 'Salvo {n}/{m}', { n, m: view.rounds.length })
      : t('Adım {n}/{m}', 'Step {n}/{m}', { n, m: view.rounds.length });
  };
  const banner = el('div.fx-banner', { role: 'status' },
    el('span.fx-dot', { 'aria-hidden': 'true' }),
    el('span.fx-title', {}, label),
    step,
    el('button.btn.ghost.sm', { type: 'button', onclick: () => showOnMap(view) }, t('Göster', 'Show')),
    // yerel oynatmada Esc de atlar (SPEC-v13 A-2): kisayol dugmede duyurulur
    skip ? el('button.btn.ghost.sm.fx-skip', {
      type: 'button', onclick: skip,
      title: local ? t('Animasyonu atla (Esc)', 'Skip the animation (Esc)') : undefined,
      'aria-keyshortcuts': local ? 'Escape' : undefined,
    }, t('Atla', 'Skip')) : null);
  return { banner, setRound: (n) => { step.textContent = wordOf(n); } };
}

// Oynatir; cizelge bitince cozulen soz doner. focus: harita catismaya gitsin (yalniz sonucu uygulayan oturum ya da "Haritada izle";
// oteki masanin ve delegenin ekrani zorla kaymaz)
export function playFx(view, { focus = false, skippable = false, local = false } = {}) {
  if (!view) return Promise.resolve();
  stop({ settle: false });
  const map = getMap();
  if (!map) return Promise.resolve();
  const canvas = el('canvas.fx-canvas', { 'aria-hidden': 'true' });
  const done = {};
  const finished = new Promise((resolve) => { done.resolve = resolve; });
  const { banner, setRound } = bannerFor(view, { skip: skippable ? () => stop() : null, local });
  map.getContainer().append(canvas);
  document.getElementById('map-wrap').append(banner);
  // SPEC-v13 A-2: yerel ve atlanabilir oynatmada (Haritada izle) Esc atlar ve odak Atla'ya gider, bitince geri doner.
  // Dinleyici yakalama evresinde: secimi kaldiran cizim Esc'inden once calisir ve onu durdurur.
  const keys = local && skippable;
  const opener = keys && document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
  let onKey = null;
  if (keys) {
    onKey = (e) => {
      if (!fxEscapeSkips(e, fxKeyState())) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      stop();
    };
    window.addEventListener('keydown', onKey, true);
  }
  const skipBtn = banner.querySelector('.fx-skip');
  if (keys && skipBtn) { try { skipBtn.focus({ preventScroll: true }); } catch { /* odak verilemedi */ } }
  const restoreDrawer = focus && skippable ? collapseDrawerForFx() : null; // yalniz bu ekranin kendi oynatmasinda
  const begin = performance.now() + START_DELAY_MS; // herkeste ayni: ekranlar birlikte ilerlesin
  // SPEC-v11: gorunen yuruyus varsa turlar yuruyusten sonra baslar (view.durationMs yuruyusu de kapsar)
  const marchMs = Array.isArray(view.moves) && view.moves.length ? Math.max(0, Number(view.marchMs) || 0) : 0;
  const start = begin + marchMs;
  const observer = new ResizeObserver(resize); // pencere de sol panel de haritayi boyutlandirir
  // Tekerlek yakinlastirmasinda ikonlar CSS ile kayar, tuval gecici olarak saklanir
  const hide = () => { canvas.style.opacity = '0'; };
  const show = () => { canvas.style.opacity = ''; };
  run = {
    view: withIds(view), canvas, ctx: canvas.getContext('2d'), effects: [], start, roundMs: view.roundMs, total: view.rounds.length, round: 0, setRound, banner, done,
    colors: palette(), calm: prefersCalm(), finishAt: begin + view.durationMs, stopAt: begin + view.durationMs + TAIL_MS, raf: 0,
    next: 0, flights: new Map(), forced: false, endsDone: false, endsAt: begin + view.durationMs - Math.min(700, view.roundMs / 2),
    observer, hide, show, local, marchMs, skippable, onKey, opener, restoreDrawer,
  };
  resize();
  observer.observe(map.getContainer());
  map.on('zoomanim', hide);
  map.on('zoomend', show);
  scheduleMarch(run.view, begin, run.finishAt);
  setRound(marchMs ? 0 : 1);
  if (focus) showOnMap(view);
  run.raf = requestAnimationFrame(frame);
  return finished;
}

export function initBattleFx() {
  store.on('battlefx', (view) => {
    if (!view || store.isPreviewing()) return; // SPEC-v17 B: tur onizlemesinde yeni catisma animasyonu baslamaz
    // "Taraf gozuyle bak": Kriz Masasi yayini tam gelir, ayni suzgecten gecer
    const shown = store.isViewingAs() ? fxView(view, viewerCanSee()) : view;
    if (!shown) return;
    const mine = store.isAdmin() && !store.isViewingAs();
    const applied = mine && !!applying && view.reportId === applying;
    const play = playFx(shown, { focus: applied, skippable: mine });
    if (applied) lastPlay = play;
    store.holdItems(oldSpots(shown)); // sonucun yamasi bu iletinin ardindan gelir
  });
  // Kriz Masasi sonucu geri aldi: olmamis catisma oynamaya devam etmesin
  store.on('battlefx:stop', () => { if (run && !run.local) stop(); });
  // Kip degisince tam animasyon suzulmeden devam etmesin
  store.on('viewAs', () => { if (run && !run.local) stop({ settle: false }); });
}

// Animasyona giren ikonlarin uygulamadan onceki yerleri ("boylam,enlem"). Delegeye kimlik gitmez: yer zaten gordugu ikonun yeridir
function oldSpots(view) {
  const list = [...view.rounds.flatMap((r) => [...r.shots.flatMap((x) => [x.from, x.to]), ...r.downs.map((x) => x.at)]), ...view.ends.map((x) => x.at), ...(view.moves || []).map((x) => x.from)];
  return new Set(list.filter(Boolean).map(([lat, lng]) => `${lng},${lat}`));
}

// Bu oturum raporu uygulamak uzere (null: vazgecildi ya da reddedildi)
export function expectFxPlay(reportId) {
  applying = reportId || null;
  lastPlay = null;
}

// Kriz Masasi "uygula" dediginde yayini bekler: son oynatmanin sozunu bir kez verir
export function takeFxPlay() {
  const played = lastPlay;
  expectFxPlay(null);
  return played;
}

function viewerCanSee() {
  const ids = new Set(store.view().items.map((it) => it.id));
  return (id) => ids.has(id);
}
