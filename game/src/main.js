// Aurora Rescue — a polar-night rescue flight over a frozen fjord.
// Hand-written JavaScript on a 2D canvas: a software pseudo-3D renderer
// (projected terrain strips, ice spires, gates, camps and an ice runway),
// a ski-plane with chase and cockpit views, lit instruments, wind, fuel
// and engine heat. No libraries, images, fonts or audio files; the engine
// note and chimes are synthesised with WebAudio. Plays offline.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';

let W = 1280, H = 720, DPR = 1;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener('resize', resize); resize();

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
// Deterministic hash so the fjord is the same every flight.
function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
function centreX(z) { return 250 * Math.sin(z * 0.00042) + 130 * Math.sin(z * 0.00113 + 1.7); }
const COURSE = 9200;              // metres of fjord, start to runway end
const RUNWAY_Z = 8280, RUNWAY_END = 9080;
const RUNWAY_X = centreX(8680);

// ---- course furniture -------------------------------------------------
const gates = [];
for (let i = 0; i < 8; i++) {
  const z = 950 + i * 820;
  gates.push({ z, x: centreX(z) + [0, -190, 170, -120, 210, -210, 90, 0][i],
               alt: [150, 210, 130, 250, 160, 230, 140, 120][i], r: 58, done: false, missed: false });
}
const camps = [1750, 3450, 5150, 6850].map((z, i) => ({
  z, x: centreX(z) + (i % 2 ? -430 : 430), fed: false, name: ['Kittiwake Camp', 'Blue Ice Camp', 'Sastrugi Camp', 'Last Light Camp'][i],
}));
const spires = [];
for (let i = 0; i < 40; i++) {
  const z = 700 + i * 195 + hash(i * 3) * 90;
  const side = hash(i * 7) < 0.5 ? -1 : 1;
  spires.push({ z, x: centreX(z) + side * (180 + hash(i * 11) * 420), h: 55 + hash(i * 13) * 150, hit: false });
}
function groundHeight(x, z) {
  const d = Math.abs(x - centreX(z));
  if (z > RUNWAY_Z - 200 && Math.abs(x - RUNWAY_X) < 90) return 0;
  if (d < 330) return 0;                                   // frozen fjord
  if (d < 620) return (d - 330) * 0.16;                    // snow banks
  return 46 + (d - 620) * 0.55;                            // mountain flanks
}

// ---- state ------------------------------------------------------------
const DIFFS = [
  { name: 'CALM', wind: 2, fuel: 1.0 },
  { name: 'BREEZE', wind: 6, fuel: 1.15 },
  { name: 'BLIZZARD', wind: 11, fuel: 1.35 },
];
let diff = 1;
const S = {};
function reset(mode) {
  Object.assign(S, {
    mode,                       // title | fly | pause | done | crashed
    t: 0, pz: 0, px: centreX(0), alt: 170, speed: 52, throttle: 0.62,
    bank: 0, pitch: 0, headingOff: 0, fuel: 100, heat: 38, damage: 0,
    score: 0, crates: 6, gatesHit: 0, campsFed: 0, msg: '', msgT: 0,
    view: 'chase', muted: false, shake: 0, landed: null, reason: '',
    crate: null, exhaust: [], snowSeed: 0,
  });
  for (const g of gates) { g.done = false; g.missed = false; }
  for (const c of camps) c.fed = false;
  for (const s of spires) s.hit = false;
  announce(mode === 'title' ? 'Aurora Rescue title screen' : 'Rescue flight started');
}
function announce(text) { statusEl.textContent = text; }
function say(text) { S.msg = text; S.msgT = 3.2; announce(text); }

// ---- input ------------------------------------------------------------
const keys = new Set();
let mouse = null, mouseDown = false;
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (e.repeat) return;
  keys.add(k);
  if (S.mode === 'title') {
    if (k === '1' || k === '2' || k === '3') diff = Number(k) - 1;
    if (k === 'enter' || k === ' ') startFlight();
  } else if (S.mode === 'fly') {
    if (k === 'c') { S.view = S.view === 'chase' ? 'cockpit' : 'chase'; say(S.view === 'cockpit' ? 'Cockpit view — instruments lit' : 'Chase view'); }
    if (k === ' ') dropCrate();
    if (k === 'p' || k === 'escape') S.mode = 'pause';
    if (k === 'm') toggleMute();
  } else if (S.mode === 'pause') {
    if (k === 'p' || k === 'escape' || k === 'enter') S.mode = 'fly';
  } else if (S.mode === 'done' || S.mode === 'crashed') {
    if (k === 'enter' || k === 'r') { reset('title'); }
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('pointermove', (e) => { mouse = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('pointerdown', (e) => {
  mouseDown = true; mouse = { x: e.clientX, y: e.clientY };
  if (S.mode === 'title') startFlight();
  else if (S.mode === 'done' || S.mode === 'crashed') reset('title');
  else if (S.mode === 'pause') S.mode = 'fly';
});
window.addEventListener('pointerup', () => { mouseDown = false; });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (S.mode === 'fly') S.throttle = clamp(S.throttle - Math.sign(e.deltaY) * 0.06, 0, 1);
}, { passive: false });
function startFlight() { reset('fly'); initAudio(); say('Thread the aurora gates — feed the camps — land on the ice'); }

// ---- audio (synthesised, no files) ------------------------------------
let AC = null, engineOsc = null, engineGain = null;
function initAudio() {
  if (AC) { AC.resume(); return; }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = AC.createOscillator(); engineOsc.type = 'sawtooth';
    const filt = AC.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 420;
    engineGain = AC.createGain(); engineGain.gain.value = 0.0;
    engineOsc.connect(filt).connect(engineGain).connect(AC.destination);
    engineOsc.start();
  } catch { AC = null; }
}
function beep(freq, dur, type = 'sine', vol = 0.12, slide = 0) {
  if (!AC || S.muted) return;
  const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime;
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur);
}
function toggleMute() { S.muted = !S.muted; say(S.muted ? 'Sound off' : 'Sound on'); }

function dropCrate() {
  if (S.crate || S.crates <= 0) { if (S.crates <= 0) say('No supply crates left'); return; }
  S.crates--;
  S.crate = { x: S.px, z: S.pz + 10, alt: S.alt - 4, vz: S.speed, vx: Math.sin(S.headingOff) * S.speed * 0.4, vy: 0 };
  beep(900, 0.7, 'sine', 0.07, -620);
  say('Supply crate away');
}

// ---- simulation -------------------------------------------------------
function windNow() {
  const d = DIFFS[diff];
  return Math.sin(S.t * 0.35) * d.wind + Math.sin(S.t * 1.7 + S.pz * 0.001) * d.wind * 0.45;
}
function step(dt) {
  S.t += dt;
  if (S.msgT > 0) S.msgT -= dt;
  if (S.shake > 0) S.shake = Math.max(0, S.shake - dt * 2.2);
  if (S.mode === 'title') {           // slow demo glide behind the title
    S.pz += 26 * dt; if (S.pz > 5200) S.pz = 0;
    S.px = centreX(S.pz + 300); S.alt = 185 + Math.sin(S.t * 0.4) * 22;
    S.bank = Math.sin(S.t * 0.3) * 0.35; S.speed = 50; S.throttle = 0.6;
    return;
  }
  if (S.mode !== 'fly') return;

  // steering: keys, or mouse position when it is held / moved recently
  let rollIn = 0, pitchIn = 0;
  if (keys.has('arrowleft') || keys.has('a')) rollIn -= 1;
  if (keys.has('arrowright') || keys.has('d')) rollIn += 1;
  if (keys.has('arrowup') || keys.has('w')) pitchIn += 1;
  if (keys.has('arrowdown') || keys.has('s')) pitchIn -= 1;
  if (mouse && (mouseDown || rollIn === 0)) {
    rollIn += clamp((mouse.x / W - 0.5) * 2.4, -1, 1) * (mouseDown ? 1 : 0.55);
    pitchIn += clamp((0.5 - mouse.y / H) * 2.2, -1, 1) * (mouseDown ? 1 : 0.55);
  }
  if (keys.has('shift') || keys.has('r')) S.throttle = clamp(S.throttle + dt * 0.55, 0, 1);
  if (keys.has('control') || keys.has('f')) S.throttle = clamp(S.throttle - dt * 0.55, 0, 1);

  S.bank = lerp(S.bank, clamp(rollIn, -1, 1), 1 - Math.exp(-dt * 3.2));
  S.pitch = lerp(S.pitch, clamp(pitchIn, -1, 1), 1 - Math.exp(-dt * 3.0));
  S.headingOff = clamp(S.headingOff + (S.bank * 0.62 - S.headingOff * 0.22) * dt, -0.95, 0.95);

  const targetSpeed = 24 + S.throttle * 58 - S.pitch * 9;
  S.speed = lerp(S.speed, targetSpeed, 1 - Math.exp(-dt * 0.55));
  const stall = S.speed < 33;
  const wind = windNow();
  S.px += (Math.sin(S.headingOff) * S.speed + wind) * dt;
  S.pz += Math.cos(S.headingOff) * S.speed * dt;
  S.alt += (S.pitch * S.speed * 0.40 - (stall ? 13 : 0) - Math.abs(S.bank) * 2.2) * dt;
  S.alt = Math.min(S.alt, 520);

  S.fuel = Math.max(0, S.fuel - dt * (0.32 + S.throttle * 0.85) * DIFFS[diff].fuel);
  if (S.fuel <= 0) { S.throttle = 0; if (!S._fuelWarned) { S._fuelWarned = true; say('Tanks dry — glide for the ice runway'); } }
  S.heat = clamp(S.heat + dt * (S.throttle > 0.86 && S.speed < 48 ? 7.5 : -4.5), 18, 118);
  if (S.heat > 104 && hash(Math.floor(S.t * 2)) < 0.02) { S.damage += 1.5; say('Engine overheating — ease the throttle'); }

  // exhaust puffs
  if (hash(Math.floor(S.t * 24)) < 0.8) S.exhaust.push({ x: S.px, z: S.pz - 6, alt: S.alt - 2, life: 1 });
  for (const p of S.exhaust) { p.life -= dt * 1.4; p.alt += dt * 3; }
  S.exhaust = S.exhaust.filter((p) => p.life > 0);

  // gates
  for (const g of gates) {
    if (g.done || g.missed) continue;
    if (S.pz >= g.z) {
      const d = Math.hypot(S.px - g.x, S.alt - g.alt);
      if (d < g.r) {
        g.done = true; S.gatesHit++;
        const pts = Math.round(300 - d * 2.4); S.score += pts;
        beep(880, 0.16, 'sine', 0.13); beep(1318, 0.24, 'sine', 0.11);
        say(`Aurora gate threaded  +${pts}`);
      } else { g.missed = true; say('Gate missed — the next ring is ahead'); beep(220, 0.25, 'triangle', 0.1); }
    }
  }
  // supply crate
  if (S.crate) {
    const c = S.crate;
    c.vy -= 22 * dt; c.alt += c.vy * dt; c.z += c.vz * dt; c.x += (c.vx + wind * 0.7) * dt;
    c.vz = lerp(c.vz, 8, dt * 0.5);
    if (c.alt <= groundHeight(c.x, c.z) + 1) {
      let best = null, bestD = 1e9;
      for (const camp of camps) { const d = Math.hypot(c.x - camp.x, c.z - camp.z); if (d < bestD) { bestD = d; best = camp; } }
      if (best && bestD < 150 && !best.fed) {
        best.fed = true; S.campsFed++;
        const pts = Math.round(600 - bestD * 2); S.score += pts;
        beep(659, 0.18, 'sine', 0.13); beep(988, 0.3, 'sine', 0.12);
        say(`${best.name} fed — flares up in thanks  +${pts}`);
      } else if (best && best.fed && bestD < 150) say('That camp already has supplies');
      else { say(`Crate lost in the snow (${Math.round(bestD)} m from ${best ? best.name : 'camp'})`); beep(196, 0.3, 'triangle', 0.1); }
      S.crate = null;
    }
  }
  // ice spires
  for (const sp of spires) {
    if (sp.hit) continue;
    if (Math.abs(S.pz - sp.z) < 16 && Math.abs(S.px - sp.x) < 20 && S.alt < sp.h + 8) {
      sp.hit = true; S.damage += 34; S.shake = 1;
      beep(90, 0.4, 'sawtooth', 0.16, -40);
      say('Clipped an ice spire! Airframe damaged');
      if (S.damage >= 100) return crash('The ski-plane broke up against the ice.');
    }
  }
  // ground / landing
  const ground = groundHeight(S.px, S.pz);
  const overRunway = S.pz > RUNWAY_Z && S.pz < RUNWAY_END && Math.abs(S.px - RUNWAY_X) < 78;
  if (S.alt <= ground + 5) {
    if (overRunway && S.speed < 50 && Math.abs(S.bank) < 0.45) {
      const centre = 1 - Math.abs(S.px - RUNWAY_X) / 78;
      const soft = clamp(1 - Math.abs(S.pitch) , 0.2, 1);
      S.landed = { centre, soft, speed: S.speed };
      S.score += Math.round(500 + centre * 400 + soft * 250 + S.fuel * 4 - S.damage * 3);
      S.mode = 'done';
      beep(523, 0.22, 'sine', 0.13); beep(784, 0.22, 'sine', 0.13); beep(1046, 0.45, 'sine', 0.13);
      announce('Landed on the ice runway. Rescue complete.');
      return;
    }
    if (overRunway && S.speed >= 50) { S.damage += 22; S.shake = 0.9; S.alt = ground + 26; S.pitch = 0.5; say('Too fast — bounced! Go around, slower'); beep(110, 0.35, 'sawtooth', 0.14); return; }
    return crash(ground > 4 ? 'You flew into the mountainside.' : 'You ditched on the frozen fjord.');
  }
  if (S.pz > COURSE + 250) return crash('You overshot the runway into the dark.');
  if (engineOsc && !S.muted) {
    engineOsc.frequency.value = 52 + S.throttle * 74 + S.speed * 0.22;
    engineGain.gain.value = 0.028 + S.throttle * 0.05;
  } else if (engineGain) engineGain.gain.value = 0;
}
function crash(reason) {
  S.mode = 'crashed'; S.reason = reason; S.shake = 1;
  beep(70, 0.8, 'sawtooth', 0.18, -30);
  announce('Crashed. ' + reason);
}
function headingDeg() { return ((355 + S.headingOff * 57.3) % 360 + 360) % 360; }
function nextObjective() {
  for (const g of gates) if (!g.done && !g.missed && g.z > S.pz - 40) return { label: 'AURORA GATE', x: g.x, z: g.z, alt: g.alt };
  for (const c of camps) if (!c.fed && c.z > S.pz - 200) return { label: c.name.toUpperCase(), x: c.x, z: c.z, alt: 30 };
  return { label: 'ICE RUNWAY', x: RUNWAY_X, z: RUNWAY_Z + 300, alt: 20 };
}

// ---- rendering --------------------------------------------------------
let cam = { x: 0, y: 0, z: 0 };
function project(x, y, z) {
  const dz = z - cam.z;
  if (dz < 8) return null;
  const f = H * 1.02, s = f / dz;
  return { x: W / 2 + (x - cam.x) * s, y: H * 0.47 + (cam.y - y) * s, s, dz };
}
function poly(pts, fill) {
  ctx.beginPath();
  pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}
function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  g.addColorStop(0, '#04101f'); g.addColorStop(0.45, '#0a2438');
  g.addColorStop(0.8, '#14506b'); g.addColorStop(1, '#2b7d8f');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // stars
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 170; i++) {
    const x = hash(i * 3.1) * W, y = hash(i * 5.7) * H * 0.46;
    const tw = 0.4 + 0.6 * Math.abs(Math.sin(S.t * 1.3 + i));
    ctx.globalAlpha = tw * (1 - y / (H * 0.55));
    ctx.fillRect(x, y, hash(i) < 0.12 ? 2.4 : 1.4, 1.4);
  }
  ctx.globalAlpha = 1;
  // moon
  const mx = W * 0.82, my = H * 0.14;
  const mg = ctx.createRadialGradient(mx, my, 4, mx, my, 90);
  mg.addColorStop(0, 'rgba(240,248,255,0.95)'); mg.addColorStop(0.28, 'rgba(200,226,245,0.35)'); mg.addColorStop(1, 'rgba(200,226,245,0)');
  ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mx, my, 90, 0, TAU); ctx.fill();
  ctx.fillStyle = '#eef6fb'; ctx.beginPath(); ctx.arc(mx, my, 25, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(170,195,215,0.5)';
  for (const [dx, dy, r] of [[-8, -4, 5], [7, 8, 4], [10, -9, 3]]) { ctx.beginPath(); ctx.arc(mx + dx, my + dy, r, 0, TAU); ctx.fill(); }
  // aurora ribbons
  for (let band = 0; band < 3; band++) {
    const baseY = H * (0.10 + band * 0.075), amp = 26 + band * 13;
    const cols = ['rgba(64,255,170,', 'rgba(46,220,200,', 'rgba(150,110,255,'];
    for (let pass = 0; pass < 3; pass++) {
      ctx.beginPath();
      for (let x = -40; x <= W + 40; x += 26) {
        const y = baseY + Math.sin(x * 0.0021 + S.t * 0.22 + band * 1.9) * amp
                + Math.sin(x * 0.0053 - S.t * 0.13 + band) * amp * 0.4 + pass * 13;
        x === -40 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.strokeStyle = cols[band] + (0.20 - pass * 0.055) + ')';
      ctx.lineWidth = 30 - pass * 8; ctx.lineCap = 'round'; ctx.stroke();
    }
  }
  // distant peaks (parallax silhouette)
  ctx.beginPath(); ctx.moveTo(0, H * 0.5);
  for (let x = 0; x <= W; x += 34) {
    const n = hash(Math.floor((x + S.px * 0.06) / 34) * 1.37);
    ctx.lineTo(x, H * 0.5 - 26 - n * H * 0.13);
  }
  ctx.lineTo(W, H * 0.52); ctx.lineTo(0, H * 0.52); ctx.closePath();
  ctx.fillStyle = 'rgba(16,44,66,0.82)'; ctx.fill();
}
function drawTerrain() {
  const SEG = 120, VIEW = 3000;
  const zStart = Math.floor(cam.z / SEG) * SEG;
  for (let z = zStart + VIEW; z >= zStart; z -= SEG) {
    const z1 = z + SEG, c0 = centreX(z), c1 = centreX(z1);
    const i = Math.round(z / SEG), par = ((i % 2) + 2) % 2;
    const quad = (xa, xb, ya, yb, fill) => {
      const p = [project(c0 + xa, ya, z), project(c1 + xa, ya, z1), project(c1 + xb, yb, z1), project(c0 + xb, yb, z)];
      if (p.every(Boolean)) poly(p, fill);
    };
    // mountain flanks with jagged crests
    for (const side of [-1, 1]) {
      const peak = 190 + hash(i * 2.3 + side * 9) * 210;
      const p = [project(c0 + side * 600, 42, z), project(c0 + side * 1150, peak, z + SEG * 0.5),
                 project(c1 + side * 600, 42, z1), project(c1 + side * 1900, 30, z1), project(c0 + side * 1900, 30, z)];
      if (p.every(Boolean)) poly(p, side < 0 ? (par ? '#274b63' : '#2e5872') : (par ? '#1f425c' : '#27506b'));
      const snow = [project(c0 + side * 1010, peak * 0.78, z + SEG * 0.42),
                    project(c0 + side * 1150, peak, z + SEG * 0.5),
                    project(c0 + side * 1300, peak * 0.74, z + SEG * 0.6)];
      if (snow.every(Boolean)) poly(snow, 'rgba(226,242,250,0.92)');
    }
    quad(-640, -330, 46, 0, par ? '#b9d6e4' : '#c9e2ee');       // west bank
    quad(330, 640, 0, 46, par ? '#a9c9da' : '#bcd8e7');         // east bank
    quad(-330, 330, 0, 0, par ? '#175d74' : '#1a6880');         // frozen fjord
    // ice cracks + floe sheen
    if (hash(i * 4.1) < 0.75) {
      const fx = c0 + (hash(i * 6.3) - 0.5) * 480;
      const p = [project(fx, 0, z + 20), project(fx + 90, 0, z + 66), project(fx + 40, 0, z + 108)];
      if (p.every(Boolean)) { ctx.strokeStyle = 'rgba(210,240,248,0.5)'; ctx.lineWidth = Math.max(1, p[0].s * 1.6); ctx.beginPath(); p.forEach((q, k) => k ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); ctx.stroke(); }
    }
    // shore lights guiding the fjord
    for (const side of [-1, 1]) {
      const p = project(c0 + side * 345, 7, z);
      if (p && p.dz < 2200) {
        ctx.fillStyle = side < 0 ? '#ffd27a' : '#8ef2c8';
        ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.s * 3.2, 1, 4.5), 0, TAU); ctx.fill();
      }
    }
    // pines on the banks
    for (let k = 0; k < 3; k++) {
      if (hash(i * 17 + k * 31) < 0.42) continue;
      const side = hash(i * 19 + k) < 0.5 ? -1 : 1;
      const tx = c0 + side * (390 + hash(i * 23 + k * 7) * 210);
      const tz = z + hash(i * 29 + k * 3) * SEG, th = 26 + hash(i + k) * 20;
      const base = project(tx, groundHeight(tx, tz), tz), top = project(tx, groundHeight(tx, tz) + th, tz);
      if (!base || !top || base.dz > 1900) continue;
      const wdt = th * 0.34 * base.s;
      poly([{ x: base.x - wdt, y: base.y }, { x: top.x, y: top.y }, { x: base.x + wdt, y: base.y }], '#123c33');
      poly([{ x: base.x - wdt * 0.6, y: lerp(base.y, top.y, 0.45) }, { x: top.x, y: top.y }, { x: base.x + wdt * 0.6, y: lerp(base.y, top.y, 0.45) }], '#1a5446');
    }
  }
}
function drawRunway() {
  const corners = [[RUNWAY_X - 70, RUNWAY_Z], [RUNWAY_X + 70, RUNWAY_Z], [RUNWAY_X + 70, RUNWAY_END], [RUNWAY_X - 70, RUNWAY_END]]
    .map(([x, z]) => project(x, 0, z));
  if (!corners.every(Boolean)) return;
  poly(corners, '#dceef6');
  // centreline dashes
  ctx.fillStyle = '#e8643c';
  for (let z = RUNWAY_Z + 40; z < RUNWAY_END - 30; z += 90) {
    const p = [project(RUNWAY_X - 3.4, 0, z), project(RUNWAY_X + 3.4, 0, z), project(RUNWAY_X + 3.4, 0, z + 42), project(RUNWAY_X - 3.4, 0, z + 42)];
    if (p.every(Boolean)) poly(p, '#e8643c');
  }
  // threshold bars + edge lights + PAPI
  for (let k = -3; k <= 3; k++) {
    const p = [project(RUNWAY_X + k * 13 - 3, 0, RUNWAY_Z + 12), project(RUNWAY_X + k * 13 + 3, 0, RUNWAY_Z + 12),
               project(RUNWAY_X + k * 13 + 3, 0, RUNWAY_Z + 58), project(RUNWAY_X + k * 13 - 3, 0, RUNWAY_Z + 58)];
    if (p.every(Boolean)) poly(p, '#ffffff');
  }
  for (let z = RUNWAY_Z; z <= RUNWAY_END; z += 110) for (const side of [-1, 1]) {
    const p = project(RUNWAY_X + side * 60, 3, z);
    if (p) { ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.s * 3.4, 1.2, 5), 0, TAU); ctx.fill(); }
  }
  for (let k = 0; k < 4; k++) {
    const p = project(RUNWAY_X - 86, 4, RUNWAY_Z + 60 + k * 26);
    if (p) { ctx.fillStyle = k < 2 ? '#ff5a4e' : '#ffffff'; ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.s * 4, 1.5, 6), 0, TAU); ctx.fill(); }
  }
  const label = project(RUNWAY_X, 26, RUNWAY_Z + 120);
  if (label && label.dz < 2600) {
    ctx.font = `700 ${clamp(label.s * 22, 11, 24)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText('ICE RUNWAY 36', label.x, label.y);
  }
}
function drawObjects() {
  const items = [];
  for (const g of gates) items.push({ z: g.z, kind: 'gate', o: g });
  for (const c of camps) items.push({ z: c.z, kind: 'camp', o: c });
  for (const s of spires) items.push({ z: s.z, kind: 'spire', o: s });
  items.sort((a, b) => b.z - a.z);
  for (const it of items) {
    if (it.z < cam.z + 10 || it.z > cam.z + 3200) continue;
    if (it.kind === 'gate') drawGate(it.o);
    else if (it.kind === 'camp') drawCamp(it.o);
    else drawSpire(it.o);
  }
  // falling crate + its parachute
  if (S.crate) {
    const p = project(S.crate.x, S.crate.alt, S.crate.z);
    if (p) {
      const s = clamp(p.s * 9, 4, 26);
      ctx.fillStyle = '#e8643c'; ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s * 0.8);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(p.x, p.y - s * 1.15, s * 0.85, Math.PI, 0); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p.x - s * 0.85, p.y - s * 1.15); ctx.lineTo(p.x, p.y - s / 2);
      ctx.moveTo(p.x + s * 0.85, p.y - s * 1.15); ctx.lineTo(p.x, p.y - s / 2); ctx.stroke();
    }
  }
  // exhaust
  for (const p of S.exhaust) {
    const q = project(p.x, p.alt, p.z);
    if (q) { ctx.fillStyle = `rgba(220,238,248,${0.20 * p.life})`; ctx.beginPath(); ctx.arc(q.x, q.y, clamp(q.s * 14 * (1.6 - p.life), 2, 26), 0, TAU); ctx.fill(); }
  }
}
function drawGate(g) {
  const c = project(g.x, g.alt, g.z);
  if (!c) return;
  const r = g.r * c.s;
  if (r < 3) return;
  const col = g.done ? '120,255,190' : g.missed ? '150,160,170' : '84,255,196';
  ctx.save();
  ctx.shadowColor = `rgba(${col},0.9)`; ctx.shadowBlur = clamp(r * 0.35, 4, 30);
  ctx.strokeStyle = `rgba(${col},0.95)`; ctx.lineWidth = clamp(r * 0.09, 2, 13);
  ctx.beginPath(); ctx.ellipse(c.x, c.y, r, r * 0.94, 0, 0, TAU); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = `rgba(190,140,255,${g.done || g.missed ? 0.25 : 0.75})`;
  ctx.lineWidth = clamp(r * 0.045, 1, 6);
  ctx.beginPath(); ctx.ellipse(c.x, c.y, r * 0.86, r * 0.81, 0, S.t * 0.7, S.t * 0.7 + TAU * 0.72); ctx.stroke();
  // chevrons pointing through
  ctx.fillStyle = `rgba(${col},0.95)`;
  for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
    const x = c.x + Math.cos(a + S.t * 0.4) * r, y = c.y + Math.sin(a + S.t * 0.4) * r * 0.94;
    ctx.beginPath(); ctx.arc(x, y, clamp(r * 0.07, 2, 9), 0, TAU); ctx.fill();
  }
  ctx.restore();
}
function drawCamp(c) {
  const gy = groundHeight(c.x, c.z);
  for (let k = 0; k < 4; k++) {
    const tx = c.x + (k - 1.5) * 34, tz = c.z + (k % 2) * 42 - 20;
    const b = project(tx, groundHeight(tx, tz), tz), t = project(tx, groundHeight(tx, tz) + 17, tz);
    if (!b || !t) continue;
    const wdt = 15 * b.s;
    poly([{ x: b.x - wdt, y: b.y }, { x: t.x, y: t.y }, { x: b.x + wdt, y: b.y }], k % 2 ? '#e8643c' : '#f2a03c');
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath(); ctx.arc(b.x, lerp(b.y, t.y, 0.32), clamp(b.s * 3.4, 1.2, 5), 0, TAU); ctx.fill();
  }
  // flare / smoke column + name
  const top = project(c.x, gy + 64, c.z);
  if (top) {
    ctx.strokeStyle = c.fed ? 'rgba(140,255,190,0.8)' : 'rgba(255,190,110,0.75)';
    ctx.lineWidth = clamp(top.s * 4, 1.5, 6);
    ctx.beginPath();
    const base = project(c.x, gy + 8, c.z);
    ctx.moveTo(base.x, base.y);
    ctx.quadraticCurveTo(base.x + Math.sin(S.t * 2 + c.z) * 8, (base.y + top.y) / 2, top.x, top.y);
    ctx.stroke();
    if (top.dz > 320 && top.dz < 2400) {
      ctx.font = `700 ${clamp(top.s * 20, 10, 20)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(6,24,38,0.55)';
      const label = (c.fed ? '✓ ' : '✚ ') + c.name;
      const wdt = ctx.measureText(label).width + 16;
      const lx = clamp(top.x, wdt / 2 + 8, W - wdt / 2 - 8);
      ctx.beginPath(); ctx.roundRect(lx - wdt / 2, top.y - 30, wdt, 24, 7); ctx.fill();
      ctx.fillStyle = c.fed ? '#9dffc9' : '#ffd9a0'; ctx.fillText(label, lx, top.y - 13);
    }
  }
}
function drawSpire(s) {
  const b = project(s.x, 0, s.z), t = project(s.x, s.h, s.z);
  if (!b || !t) return;
  const wdt = 26 * b.s;
  poly([{ x: b.x - wdt, y: b.y }, { x: t.x, y: t.y }, { x: b.x + wdt * 0.2, y: b.y }], '#cfe9f4');
  poly([{ x: b.x + wdt * 0.2, y: b.y }, { x: t.x, y: t.y }, { x: b.x + wdt, y: b.y }], '#8fc3da');
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath(); ctx.arc(t.x, t.y, clamp(b.s * 3, 1, 4), 0, TAU); ctx.fill();
}

function drawPlaneChase() {
  const cx = W / 2 + S.bank * 46, cy = H * 0.665 - S.pitch * 26;
  const u = Math.min(W, H) / 720;                 // unit scale
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(S.bank * 0.42);
  // skis + struts
  ctx.strokeStyle = '#20313f'; ctx.lineWidth = 5 * u; ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(side * 58 * u, 34 * u); ctx.lineTo(side * 74 * u, 74 * u); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(side * 34 * u, 74 * u); ctx.lineTo(side * 116 * u, 74 * u);
    ctx.quadraticCurveTo(side * 132 * u, 74 * u, side * 136 * u, 60 * u); ctx.stroke();
  }
  // main wing (high wing, slight dihedral)
  const wing = ctx.createLinearGradient(-260 * u, 0, 260 * u, 0);
  wing.addColorStop(0, '#d94f30'); wing.addColorStop(0.5, '#f2764a'); wing.addColorStop(1, '#d94f30');
  poly([{ x: -258 * u, y: -34 * u }, { x: -40 * u, y: -52 * u }, { x: 40 * u, y: -52 * u }, { x: 258 * u, y: -34 * u },
        { x: 252 * u, y: -14 * u }, { x: -252 * u, y: -14 * u }], wing);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(-258 * u, -36 * u, 52 * u, 7 * u); ctx.fillRect(206 * u, -36 * u, 52 * u, 7 * u);
  // fuselage (seen from behind-above)
  const body = ctx.createLinearGradient(0, -58 * u, 0, 62 * u);
  body.addColorStop(0, '#fdf3e3'); body.addColorStop(0.55, '#f3ddba'); body.addColorStop(1, '#c8a878');
  ctx.beginPath(); ctx.ellipse(0, 2 * u, 47 * u, 60 * u, 0, 0, TAU); ctx.fillStyle = body; ctx.fill();
  ctx.fillStyle = '#e8643c'; ctx.beginPath(); ctx.ellipse(0, 34 * u, 40 * u, 26 * u, 0, 0, Math.PI); ctx.fill();
  // cabin windows, lit
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath(); ctx.roundRect(-30 * u, -46 * u, 60 * u, 30 * u, 12 * u); ctx.fill();
  ctx.strokeStyle = '#8a6a44'; ctx.lineWidth = 3 * u; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -46 * u); ctx.lineTo(0, -16 * u); ctx.stroke();
  // tail: vertical fin + stabiliser (nearest the camera)
  poly([{ x: -118 * u, y: 44 * u }, { x: 118 * u, y: 44 * u }, { x: 104 * u, y: 62 * u }, { x: -104 * u, y: 62 * u }], '#e8643c');
  poly([{ x: -9 * u, y: 58 * u }, { x: 0, y: -6 * u }, { x: 13 * u, y: 58 * u }], '#f2764a');
  ctx.fillStyle = '#fdf3e3'; ctx.font = `800 ${17 * u}px system-ui, sans-serif`; ctx.textAlign = 'center';
  ctx.fillText('✚', 1 * u, 44 * u);
  // navigation lights + strobe
  const blink = (S.t % 1.1) < 0.09;
  ctx.fillStyle = '#ff4b3e'; ctx.beginPath(); ctx.arc(-256 * u, -24 * u, 6 * u, 0, TAU); ctx.fill();
  ctx.fillStyle = '#3eff8e'; ctx.beginPath(); ctx.arc(256 * u, -24 * u, 6 * u, 0, TAU); ctx.fill();
  if (blink) { ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.beginPath(); ctx.arc(0, 60 * u, 7 * u, 0, TAU); ctx.fill(); }
  ctx.restore();
  // snow spray when skimming low
  if (S.alt - groundHeight(S.px, S.pz) < 26 && S.mode === 'fly') {
    ctx.fillStyle = 'rgba(235,248,255,0.55)';
    for (let i = 0; i < 26; i++) {
      const a = hash(i * 7 + Math.floor(S.t * 18)) * TAU, r = 40 + hash(i * 3 + Math.floor(S.t * 18)) * 130;
      ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r * u * 1.6, cy + 76 * u + Math.abs(Math.sin(a)) * r * 0.24 * u, 3.4 * u, 0, TAU); ctx.fill();
    }
  }
}
function gauge(x, y, r, label, frac, text, danger) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = '#0d1d2b'; ctx.fill();
  ctx.strokeStyle = '#3d6076'; ctx.lineWidth = 3; ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + i / 10 * Math.PI * 1.5;
    ctx.strokeStyle = i >= 8 && danger ? '#ff6a5e' : '#bfe0ef'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * 0.78, y + Math.sin(a) * r * 0.78);
    ctx.lineTo(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92); ctx.stroke();
  }
  const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  ctx.strokeStyle = '#ffb03c'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * r * 0.74, y + Math.sin(a) * r * 0.74); ctx.stroke();
  ctx.fillStyle = '#eaf6fc'; ctx.beginPath(); ctx.arc(x, y, 4, 0, TAU); ctx.fill();
  ctx.font = '700 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#9fc6da';
  ctx.fillText(label, x, y + r * 0.52);
  ctx.font = '800 15px system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
  ctx.fillText(text, x, y + r * 0.52 + 17);
}
function drawCockpit() {
  const u = Math.min(W, H) / 720;
  // nose + prop blur
  ctx.fillStyle = '#e8643c';
  ctx.beginPath(); ctx.ellipse(W / 2, H * 0.80, 120 * u, 66 * u, 0, Math.PI, 0); ctx.fill();
  ctx.fillStyle = 'rgba(20,34,46,0.30)';
  ctx.beginPath(); ctx.ellipse(W / 2, H * 0.735, 128 * u, 118 * u, S.t * 2.2, 0, TAU); ctx.fill();
  // windshield pillars
  ctx.strokeStyle = '#142635'; ctx.lineWidth = 26 * u; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(W * 0.03, H); ctx.lineTo(W * 0.20, H * 0.30); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(W * 0.97, H); ctx.lineTo(W * 0.80, H * 0.30); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(W * 0.20, H * 0.30); ctx.quadraticCurveTo(W / 2, H * 0.16, W * 0.80, H * 0.30); ctx.stroke();
  // dashboard
  const dashY = H * 0.795;
  const dg = ctx.createLinearGradient(0, dashY, 0, H);
  dg.addColorStop(0, '#1d3548'); dg.addColorStop(1, '#0b1a28');
  ctx.beginPath(); ctx.moveTo(0, H); ctx.lineTo(0, dashY + 30 * u);
  ctx.quadraticCurveTo(W / 2, dashY - 58 * u, W, dashY + 30 * u); ctx.lineTo(W, H); ctx.closePath();
  ctx.fillStyle = dg; ctx.fill();
  ctx.strokeStyle = 'rgba(140,200,230,0.35)'; ctx.lineWidth = 2; ctx.stroke();
  const gy = H * 0.895, r = 50 * u, gap = 128 * u;
  gauge(W / 2 - gap * 2, gy, r, 'AIRSPEED kt', S.speed * 1.94 / 180, String(Math.round(S.speed * 1.94)));
  gauge(W / 2 - gap, gy, r, 'ALTITUDE m', S.alt / 520, String(Math.round(S.alt)));
  gauge(W / 2, gy, r, 'HEADING °', headingDeg() / 360, String(Math.round(headingDeg())).padStart(3, '0'));
  gauge(W / 2 + gap, gy, r, 'FUEL %', S.fuel / 100, String(Math.round(S.fuel)), S.fuel < 20);
  gauge(W / 2 + gap * 2, gy, r, 'ENGINE °C', S.heat / 120, String(Math.round(S.heat)), S.heat > 100);
  // yoke, moves with the controls
  ctx.save(); ctx.translate(W / 2, H * 1.045); ctx.rotate(S.bank * 0.5);
  ctx.strokeStyle = '#0a1622'; ctx.lineWidth = 13 * u; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-86 * u, -58 * u); ctx.quadraticCurveTo(0, -88 * u, 86 * u, -58 * u); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -74 * u); ctx.lineTo(0, 10 * u); ctx.stroke();
  ctx.restore();
  // throttle quadrant
  const tx = W * 0.845, ty = H * 0.90;
  ctx.fillStyle = '#0d1d2b'; ctx.beginPath(); ctx.roundRect(tx - 16, ty - 62 * u, 32, 124 * u, 10); ctx.fill();
  ctx.fillStyle = '#ffb03c'; ctx.beginPath(); ctx.arc(tx, ty + 52 * u - S.throttle * 104 * u, 13 * u, 0, TAU); ctx.fill();
  ctx.font = '700 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#9fc6da';
  ctx.fillText('THR', tx, ty + 82 * u);
}
function panel(x, y, w, h, alpha = 0.62) {
  ctx.fillStyle = `rgba(5,22,36,${alpha})`;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(140,210,240,0.35)'; ctx.lineWidth = 1.4; ctx.stroke();
}
function drawHUD() {
  if (S.mode === 'title') return;
  const u = Math.min(W, H) / 720;
  // compass tape
  const cw = 380 * u, cx0 = W / 2 - cw / 2;
  panel(cx0, 14, cw, 40);
  ctx.save(); ctx.beginPath(); ctx.roundRect(cx0, 14, cw, 40, 12); ctx.clip();
  ctx.font = '700 14px system-ui, sans-serif'; ctx.textAlign = 'center';
  const hd = headingDeg();
  for (let d = -60; d <= 60; d += 15) {
    const deg = ((Math.round((hd + d) / 15) * 15) % 360 + 360) % 360;
    const x = W / 2 + (deg - hd > 180 ? deg - hd - 360 : deg - hd < -180 ? deg - hd + 360 : deg - hd) * (cw / 130);
    const label = deg % 30 !== 0 ? '' : deg === 0 ? 'N' : deg === 90 ? 'E' : deg === 180 ? 'S' : deg === 270 ? 'W' : String(deg / 10).padStart(2, '0');
    ctx.fillStyle = deg === 0 ? '#8ef2c8' : '#cfe9f6';
    ctx.fillText(label, x, 40); ctx.fillRect(x - 1, 44, 2, 7);
  }
  ctx.restore();
  ctx.fillStyle = '#ffb03c';
  ctx.beginPath(); ctx.moveTo(W / 2 - 7, 56); ctx.lineTo(W / 2 + 7, 56); ctx.lineTo(W / 2, 66); ctx.closePath(); ctx.fill();
  // objective card
  panel(16, 14, 252 * u, 118 * u);
  ctx.textAlign = 'left';
  ctx.font = `800 ${17 * u}px system-ui, sans-serif`; ctx.fillStyle = '#ffffff';
  ctx.fillText('✚ AURORA RESCUE', 30, 42 * u + 6);
  ctx.font = `600 ${14.5 * u}px system-ui, sans-serif`; ctx.fillStyle = '#bfe0ef';
  ctx.fillText(`Aurora gates  ${S.gatesHit} / 8`, 30, 70 * u + 6);
  ctx.fillText(`Camps fed  ${S.campsFed} / 4  ·  crates ${S.crates}`, 30, 94 * u + 6);
  ctx.fillText(`Wind ${Math.abs(Math.round(windNow()))} m/s ${windNow() >= 0 ? '→' : '←'}  ·  ${DIFFS[diff].name}`, 30, 118 * u + 6);
  // score card
  panel(W - 216 * u - 16, 14, 216 * u, 84 * u);
  ctx.textAlign = 'right';
  ctx.font = `800 ${24 * u}px system-ui, sans-serif`; ctx.fillStyle = '#ffd27a';
  ctx.fillText(String(S.score), W - 32, 48 * u + 6);
  const mm = String(Math.floor(S.t / 60)).padStart(2, '0'), ss = String(Math.floor(S.t % 60)).padStart(2, '0');
  ctx.font = `600 ${14.5 * u}px system-ui, sans-serif`; ctx.fillStyle = '#bfe0ef';
  ctx.fillText(`SCORE   ·   ${mm}:${ss}`, W - 32, 76 * u + 6);
  if (S.view === 'chase') {
    // speed / altitude tapes
    for (const [side, val, unit, max] of [[-1, S.speed * 1.94, 'kt', 180], [1, S.alt, 'm', 520]]) {
      const x = side < 0 ? 50 : W - 50, y0 = H * 0.30, y1 = H * 0.72;
      panel(side < 0 ? 14 : W - 86, y0 - 16, 72, y1 - y0 + 32, 0.5);
      ctx.textAlign = 'center';
      for (let i = 0; i <= 5; i++) {
        const v = max * i / 5, y = lerp(y1, y0, i / 5);
        ctx.font = '600 11px system-ui, sans-serif'; ctx.fillStyle = '#9fc6da';
        ctx.fillText(String(Math.round(v)), x, y + 4);
        ctx.fillRect(x + (side < 0 ? -34 : 24), y - 1, 10, 2);
      }
      const y = lerp(y1, y0, clamp(val / max, 0, 1));
      ctx.fillStyle = '#ffb03c';
      ctx.beginPath(); ctx.roundRect(x - 30, y - 15, 60, 30, 7); ctx.fill();
      ctx.font = '800 16px system-ui, sans-serif'; ctx.fillStyle = '#142635';
      ctx.fillText(`${Math.round(val)}${unit}`, x, y + 6);
    }
    // bottom bars: throttle / fuel / heat / hull
    const bw = 150 * u, bx = W / 2 - bw * 2 - 18, by = H - 44;
    panel(bx - 12, by - 26, bw * 4 + 60, 58, 0.55);
    const bars = [['THROTTLE', S.throttle, '#ffb03c'], ['FUEL', S.fuel / 100, S.fuel < 20 ? '#ff6a5e' : '#8ef2c8'],
                  ['ENGINE', S.heat / 120, S.heat > 100 ? '#ff6a5e' : '#7ec8e8'], ['HULL', 1 - S.damage / 100, S.damage > 55 ? '#ff6a5e' : '#c9a8ff']];
    bars.forEach(([label, frac, col], i) => {
      const x = bx + i * (bw + 12);
      ctx.textAlign = 'left'; ctx.font = '700 11px system-ui, sans-serif'; ctx.fillStyle = '#9fc6da';
      ctx.fillText(label, x, by - 10);
      ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.beginPath(); ctx.roundRect(x, by, bw, 11, 5); ctx.fill();
      ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(x, by, bw * clamp(frac, 0, 1), 11, 5); ctx.fill();
    });
  }
  // next-objective marker
  const obj = nextObjective();
  const p = project(obj.x, obj.alt, obj.z);
  if (p && S.mode === 'fly') {
    const x = clamp(p.x, 70, W - 70), y = clamp(p.y, 90, H - 110);
    const dist = Math.max(0, Math.round(obj.z - S.pz));
    ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = '#ffd27a'; ctx.lineWidth = 3;
    ctx.strokeRect(-11, -11, 22, 22); ctx.restore();
    ctx.font = '800 13px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffd27a';
    ctx.fillText(`${obj.label}  ${dist} m`, x, y - 22);
  }
  // stall + message banners
  if (S.mode === 'fly' && S.speed < 33) {
    ctx.font = `800 ${22 * u}px system-ui, sans-serif`; ctx.textAlign = 'center';
    ctx.fillStyle = (S.t % 0.7) < 0.42 ? '#ff6a5e' : 'rgba(255,106,94,0.35)';
    ctx.fillText('⚠ STALL — nose down, add throttle', W / 2, H * 0.20);
  }
  if (S.msgT > 0 && S.msg) {
    ctx.font = `700 ${19 * u}px system-ui, sans-serif`; ctx.textAlign = 'center';
    const wdt = ctx.measureText(S.msg).width + 44;
    panel(W / 2 - wdt / 2, H * 0.115, wdt, 42, 0.66);
    ctx.fillStyle = '#ffffff'; ctx.fillText(S.msg, W / 2, H * 0.115 + 28);
  }
  // snowfall
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  const flakes = diff === 2 ? 220 : 110;
  for (let i = 0; i < flakes; i++) {
    const fx = (hash(i * 3.7) * W + S.t * (26 + windNow() * 7) + i * 13) % W;
    const fy = (hash(i * 9.1) * H + S.t * (54 + S.speed * 0.8)) % H;
    ctx.globalAlpha = 0.25 + hash(i) * 0.6;
    ctx.beginPath(); ctx.arc(fx, fy, 1 + hash(i * 5) * 2.1, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawTitle() {
  const u = Math.min(W, H) / 720;
  ctx.textAlign = 'center';
  ctx.font = `900 ${86 * u}px system-ui, sans-serif`;
  ctx.shadowColor = 'rgba(84,255,196,0.65)'; ctx.shadowBlur = 34;
  ctx.fillStyle = '#f4fbff';
  ctx.fillText('AURORA RESCUE', W / 2, H * 0.205);
  ctx.shadowBlur = 0;
  ctx.font = `600 ${21 * u}px system-ui, sans-serif`; ctx.fillStyle = '#a8e6cf';
  ctx.fillText('A polar-night rescue flight over the frozen fjord', W / 2, H * 0.205 + 40 * u);
  const cw = 640 * u, ch = 238 * u, cx = W / 2 - cw / 2, cy = H * 0.335;
  panel(cx, cy, cw, ch, 0.68);
  ctx.textAlign = 'left';
  ctx.font = `700 ${18.5 * u}px system-ui, sans-serif`; ctx.fillStyle = '#ffd27a';
  ctx.fillText('✚  THE RESCUE RUN', cx + 34 * u, cy + 42 * u);
  ctx.font = `500 ${17 * u}px system-ui, sans-serif`; ctx.fillStyle = '#e6f3fa';
  const lines = [
    'Thread 8 aurora gates above the ice, drop supply crates (SPACE)',
    'to 4 stranded camps, dodge the ice spires — then put the',
    'ski-plane down on the lit ice runway, slow and centred.',
    '',
    'Mouse or ← → ↑ ↓ / WASD — steer      SHIFT / CTRL / wheel — throttle',
    'C — chase / cockpit      SPACE — drop crate      P — pause      M — mute',
  ];
  lines.forEach((line, i) => ctx.fillText(line, cx + 34 * u, cy + (78 + i * 27) * u));
  // difficulty chips
  DIFFS.forEach((d, i) => {
    const x = W / 2 + (i - 1) * 196 * u - 88 * u, y = cy + ch + 22 * u;
    ctx.fillStyle = i === diff ? 'rgba(255,176,60,0.92)' : 'rgba(5,22,36,0.62)';
    ctx.beginPath(); ctx.roundRect(x, y, 176 * u, 44 * u, 11); ctx.fill();
    ctx.strokeStyle = 'rgba(140,210,240,0.4)'; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = `800 ${16 * u}px system-ui, sans-serif`;
    ctx.fillStyle = i === diff ? '#142635' : '#cfe9f6';
    ctx.fillText(`${i + 1} · ${d.name}`, x + 88 * u, y + 28 * u);
  });
  ctx.textAlign = 'center';
  ctx.font = `800 ${24 * u}px system-ui, sans-serif`;
  ctx.fillStyle = (S.t % 1.4) < 0.95 ? '#ffffff' : 'rgba(255,255,255,0.45)';
  ctx.fillText('Press ENTER or click to take off', W / 2, cy + ch + 112 * u);
}
function grade() {
  const total = S.gatesHit * 12 + S.campsFed * 14 + (S.landed ? 24 : 0) - S.damage * 0.35;
  return total >= 88 ? 'S' : total >= 70 ? 'A' : total >= 50 ? 'B' : total >= 32 ? 'C' : 'D';
}
function drawEnd() {
  const u = Math.min(W, H) / 720;
  ctx.fillStyle = 'rgba(4,16,28,0.45)'; ctx.fillRect(0, 0, W, H);
  const cw = 600 * u, ch = 380 * u, cx = W / 2 - cw / 2, cy = H / 2 - ch / 2;
  panel(cx, cy, cw, ch, 0.82);
  ctx.textAlign = 'center';
  if (S.mode === 'done') {
    ctx.font = `900 ${54 * u}px system-ui, sans-serif`; ctx.fillStyle = '#8ef2c8';
    ctx.fillText('RESCUE COMPLETE', W / 2, cy + 76 * u);
    ctx.font = `600 ${19 * u}px system-ui, sans-serif`; ctx.fillStyle = '#e6f3fa';
    ctx.fillText('The camps are fed and the ski-plane is home on the ice.', W / 2, cy + 112 * u);
    ctx.font = `900 ${92 * u}px system-ui, sans-serif`; ctx.fillStyle = '#ffd27a';
    ctx.fillText(grade(), W / 2, cy + 218 * u);
    ctx.font = `600 ${16 * u}px system-ui, sans-serif`; ctx.fillStyle = '#9fc6da';
    ctx.fillText('RESCUE GRADE', W / 2, cy + 246 * u);
  } else {
    ctx.font = `900 ${54 * u}px system-ui, sans-serif`; ctx.fillStyle = '#ff8a7a';
    ctx.fillText('DOWN IN THE SNOW', W / 2, cy + 76 * u);
    ctx.font = `600 ${19 * u}px system-ui, sans-serif`; ctx.fillStyle = '#e6f3fa';
    ctx.fillText(S.reason, W / 2, cy + 116 * u);
    ctx.font = `700 ${20 * u}px system-ui, sans-serif`; ctx.fillStyle = '#ffd9a0';
    ctx.fillText('The aurora is still up. So are the camps — fly again.', W / 2, cy + 164 * u);
  }
  ctx.font = `600 ${18 * u}px system-ui, sans-serif`; ctx.fillStyle = '#e6f3fa';
  const mm = String(Math.floor(S.t / 60)).padStart(2, '0'), ss = String(Math.floor(S.t % 60)).padStart(2, '0');
  ctx.fillText(`Score ${S.score}   ·   Gates ${S.gatesHit}/8   ·   Camps ${S.campsFed}/4   ·   Time ${mm}:${ss}`, W / 2, cy + 292 * u);
  ctx.fillText(`Fuel left ${Math.round(S.fuel)}%   ·   Hull ${Math.max(0, Math.round(100 - S.damage))}%   ·   ${DIFFS[diff].name}`, W / 2, cy + 324 * u);
  ctx.font = `800 ${20 * u}px system-ui, sans-serif`; ctx.fillStyle = '#ffffff';
  ctx.fillText('Press ENTER for the title screen', W / 2, cy + 362 * u);
}
function drawPause() {
  const u = Math.min(W, H) / 720;
  ctx.fillStyle = 'rgba(4,16,28,0.5)'; ctx.fillRect(0, 0, W, H);
  panel(W / 2 - 300 * u, H / 2 - 170 * u, 600 * u, 340 * u, 0.85);
  ctx.textAlign = 'center';
  ctx.font = `900 ${44 * u}px system-ui, sans-serif`; ctx.fillStyle = '#ffffff';
  ctx.fillText('PAUSED', W / 2, H / 2 - 96 * u);
  ctx.font = `500 ${18 * u}px system-ui, sans-serif`; ctx.fillStyle = '#e6f3fa';
  ['Mouse or arrows / WASD — steer', 'SHIFT / CTRL / wheel — throttle', 'SPACE — drop a supply crate over a camp',
   'C — chase / cockpit view', 'Land slow (< 97 kt), centred, wings level', 'P or ENTER — resume'].forEach((line, i) =>
    ctx.fillText(line, W / 2, H / 2 - 44 * u + i * 34 * u));
}
function render() {
  const chase = S.view === 'chase' || S.mode === 'title';
  cam = chase
    ? { x: S.px * 0.86 + centreX(S.pz) * 0.14, y: S.alt + 26, z: S.pz - 105 }
    : { x: S.px, y: S.alt + 5, z: S.pz };
  drawSky();
  ctx.save();
  if (S.shake > 0) ctx.translate((hash(Math.floor(S.t * 40)) - 0.5) * 16 * S.shake, (hash(Math.floor(S.t * 40) + 9) - 0.5) * 12 * S.shake);
  ctx.translate(W / 2, H * 0.47); ctx.rotate(-S.bank * 0.055); ctx.translate(-W / 2, -H * 0.47);
  drawTerrain();
  drawRunway();
  drawObjects();
  ctx.restore();
  if (chase) drawPlaneChase(); else drawCockpit();
  drawHUD();
  if (S.mode === 'title') drawTitle();
  if (S.mode === 'pause') drawPause();
  if (S.mode === 'done' || S.mode === 'crashed') drawEnd();
}

// ---- screenshot staging (real renders of this same code) --------------
reset('title');
if (SHOT) {
  const stage = {
    title: () => { S.pz = 1500; S.px = centreX(1800); S.alt = 190; S.t = 7.3; },
    chase: () => { reset('fly'); S.pz = 1420; S.px = gates[1].x - 60; S.alt = 205; S.bank = 0.32; S.speed = 58; S.throttle = 0.72; S.score = 284; S.gatesHit = 1; S.t = 31; say('Aurora gate threaded  +284'); },
    cockpit: () => { reset('fly'); S.view = 'cockpit'; S.pz = 4620; S.px = centreX(4620) - 120; S.alt = 238; S.bank = -0.18; S.speed = 61; S.throttle = 0.78; S.score = 1240; S.gatesHit = 4; S.campsFed = 2; S.crates = 4; S.fuel = 63; S.t = 84; },
    approach: () => { reset('fly'); S.pz = 8020; S.px = RUNWAY_X - 150; S.alt = 54; S.bank = 0.10; S.pitch = -0.12; S.speed = 42; S.throttle = 0.34; S.score = 2980; S.gatesHit = 7; S.campsFed = 4; S.crates = 2; S.fuel = 41; S.t = 168; say('ICE RUNWAY 36 — slow, centred, wings level'); },
    finish: () => { reset('fly'); S.pz = 8560; S.px = RUNWAY_X + 8; S.alt = 6; S.speed = 38; S.score = 3912; S.gatesHit = 8; S.campsFed = 4; S.crates = 2; S.fuel = 38; S.t = 191; S.landed = { centre: 0.9, soft: 0.9, speed: 38 }; S.mode = 'done'; },
  }[SHOT];
  if (stage) stage();
}
window.__aurora = S;   // smoke-test handle

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!SHOT) step(dt); else { S.t += dt * 0.25; if (S.msgT > 0) S.msgT -= dt * 0.25; }
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
