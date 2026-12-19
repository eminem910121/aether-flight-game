'use strict';
/* Aether Flight — an original, dependency-free browser flight game.
   Pure Canvas 2D + WebAudio. No assets, no network, no keys. */

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const $ = id => document.getElementById(id);
const els = {
  hud: $('hud'), title: $('titleScreen'), pause: $('pauseScreen'), over: $('overScreen'),
  score: $('score'), combo: $('combo'), levelLabel: $('levelLabel'), levelProgress: $('levelProgress'),
  distance: $('distance'), speed: $('speed'), bestHud: $('bestHud'), instruments: $('instruments'),
  hullBar: $('hullBar'), boostBar: $('boostBar'), toast: $('toast'), damage: $('damageFlash'),
  bestTitle: $('bestTitle'), touchHint: $('touchHint'), muteBtn: $('muteBtn'),
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;

/* ---------- sky palettes: dawn → day → gold → dusk → night ---------- */
const PALETTES = [
  { name: 'DAWN',  top: [44, 66, 138],  mid: [222, 128, 132], low: [255, 192, 132], sun: [255, 190, 120], sunY: 0.66, stars: 0.15, mtnFar: [110, 105, 160], mtnNear: [64, 62, 110], cloud: [255, 226, 205] },
  { name: 'DAY',   top: [38, 110, 205], mid: [110, 190, 245], low: [205, 240, 255], sun: [255, 248, 205], sunY: 0.20, stars: 0.0,  mtnFar: [120, 160, 195], mtnNear: [62, 105, 140], cloud: [255, 255, 255] },
  { name: 'GOLDEN',top: [70, 80, 165],  mid: [245, 155, 95],  low: [255, 215, 140], sun: [255, 175, 85],  sunY: 0.58, stars: 0.05, mtnFar: [125, 95, 140],  mtnNear: [70, 55, 105],  cloud: [255, 220, 180] },
  { name: 'DUSK',  top: [32, 34, 92],   mid: [150, 80, 140],  low: [250, 140, 110], sun: [255, 130, 95],  sunY: 0.74, stars: 0.45, mtnFar: [78, 64, 120],   mtnNear: [40, 36, 78],   cloud: [235, 190, 210] },
  { name: 'NIGHT', top: [6, 12, 42],    mid: [22, 42, 92],    low: [52, 82, 140],   sun: [225, 238, 255], sunY: 0.24, stars: 1.0,  mtnFar: [34, 48, 88],    mtnNear: [16, 26, 56],   cloud: [170, 195, 235] },
];
const mix3 = (a, b, t) => [lerp(a[0], b[0], t) | 0, lerp(a[1], b[1], t) | 0, lerp(a[2], b[2], t) | 0];
const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
function paletteAt(level, progress) {
  const a = PALETTES[(level - 1) % PALETTES.length];
  const b = PALETTES[level % PALETTES.length];
  const t = clamp((progress - 0.72) / 0.28, 0, 1); // blend late in the level
  const out = { name: a.name };
  for (const k of ['top', 'mid', 'low', 'sun', 'mtnFar', 'mtnNear', 'cloud']) out[k] = mix3(a[k], b[k], t);
  out.sunY = lerp(a.sunY, b.sunY, t);
  out.stars = lerp(a.stars, b.stars, t);
  out.night = (level - 1) % PALETTES.length === 4 && t < 0.5;
  return out;
}

/* ---------- audio: everything synthesized ---------- */
const AudioFX = {
  ctx: null, master: null, engine: null, engineGain: null, filter: null,
  muted: localStorage.getItem('aetherMuted') === '1',
  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(this.ctx.destination);
    // engine hum: two detuned saws through a lowpass
    this.filter = this.ctx.createBiquadFilter();
    this.filter.type = 'lowpass'; this.filter.frequency.value = 420; this.filter.Q.value = 2;
    this.engineGain = this.ctx.createGain(); this.engineGain.gain.value = 0;
    this.filter.connect(this.engineGain); this.engineGain.connect(this.master);
    this.engine = [55, 55.7, 110.4].map(f => {
      const o = this.ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      o.connect(this.filter); o.start(); return o;
    });
  },
  setEngine(on, speedNorm, boosting) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(on ? 0.05 + speedNorm * 0.05 : 0, t, 0.15);
    const base = 52 + speedNorm * 46 + (boosting ? 26 : 0);
    this.engine[0].frequency.setTargetAtTime(base, t, 0.1);
    this.engine[1].frequency.setTargetAtTime(base * 1.013, t, 0.1);
    this.engine[2].frequency.setTargetAtTime(base * 2.01, t, 0.1);
    this.filter.frequency.setTargetAtTime(360 + speedNorm * 700 + (boosting ? 500 : 0), t, 0.12);
  },
  tone(freq, dur, type = 'sine', vol = 0.22, slideTo = null, delay = 0) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.master); o.start(t0); o.stop(t0 + dur + 0.05);
  },
  noise(dur, vol = 0.3, freq = 800) {
    if (!this.ctx) return;
    const n = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
    const g = this.ctx.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.master); src.start();
  },
  ring(perfect, combo) {
    const base = 660 + Math.min(combo, 12) * 45;
    this.tone(base, 0.28, 'sine', 0.24);
    this.tone(base * 1.5, 0.34, 'sine', 0.18, null, 0.06);
    if (perfect) { this.tone(base * 2, 0.45, 'triangle', 0.2, null, 0.12); this.tone(base * 3, 0.4, 'sine', 0.1, null, 0.18); }
  },
  star() { this.tone(1180, 0.16, 'triangle', 0.16, 1760); },
  hit() { this.noise(0.35, 0.42, 500); this.tone(140, 0.35, 'square', 0.16, 55); },
  nearMiss() { this.noise(0.22, 0.13, 2400); },
  levelUp() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.34, 'triangle', 0.18, null, i * 0.09)); },
  gameOver() { this.noise(0.9, 0.45, 380); this.tone(220, 1.1, 'sawtooth', 0.14, 42); },
  click() { this.tone(880, 0.08, 'triangle', 0.12); },
  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('aetherMuted', this.muted ? '1' : '0');
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.55;
    return this.muted;
  },
};

/* ---------- game state ---------- */
const LEVEL_LENGTH = 1500; // metres
const G = {
  state: 'title', // title | playing | paused | dying | over
  time: 0, score: 0, best: +(localStorage.getItem('aetherBest') || 0),
  distance: 0, level: 1, levelDist: 0,
  hull: 100, boostEnergy: 100, boosting: false,
  comboCount: 0, comboTimer: 0, maxComboMult: 1,
  rings: 0, perfect: 0, starsCollected: 0,
  speed: 0, shake: 0, invuln: 0, deathTimer: 0, hintTimer: 0,
  player: { x: 0, y: 0, vx: 0, vy: 0 },
  entities: [], clouds: [], particles: [], floaters: [], stars: [],
  spawn: { ring: 0.6, rock: 2.4, star: 4.5 },
  lastRing: { x: 0, y: 0 },
  pointer: { active: false, x: 0, y: 0, boost: false, seen: false },
  keys: new Set(),
};
const comboMult = () => clamp(1 + Math.floor(G.comboCount / 4), 1, 8);

let W = 0, H = 0, DPR = 1, vignette = null;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  vignette = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.78);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, 'rgba(2,8,26,0.42)');
}
window.addEventListener('resize', resize); resize();

for (let i = 0; i < 170; i++) G.stars.push({ x: Math.random(), y: Math.random() * 0.72, r: rand(0.6, 1.9), tw: rand(0, TAU) });
function makeCloud(z) {
  return { x: rand(-2.4, 2.4), y: rand(-1.35, 1.25), z: z ?? rand(8, 120), s: rand(0.34, 0.95), puffs: Array.from({ length: 6 }, () => ({ dx: rand(-1, 1), dy: rand(-0.32, 0.32), r: rand(0.45, 1) })) };
}
for (let i = 0; i < 34; i++) G.clouds.push(makeCloud());

/* ---------- spawning ---------- */
function spawnRing(z = 118) {
  const x = clamp(G.lastRing.x + rand(-0.85, 0.85), -0.92, 0.92);
  const y = clamp(G.lastRing.y + rand(-0.7, 0.7), -0.62, 0.78);
  G.lastRing = { x, y };
  G.entities.push({ type: 'ring', x, y, z, r: 0.30, spin: rand(0, TAU), hue: Math.random() < 0.5 ? 'gold' : 'cyan', resolved: false });
}
function spawnRock(z = 118) {
  const verts = Array.from({ length: 9 }, (_, i) => ({ a: (i / 9) * TAU, d: rand(0.68, 1.12) }));
  // a share of rocks drift toward the jet's current lane, so dodging matters
  const aimed = Math.random() < 0.38;
  G.entities.push({
    type: 'rock',
    x: aimed ? clamp(G.player.x + rand(-0.5, 0.5), -1.05, 1.05) : rand(-1.05, 1.05),
    y: aimed ? clamp(G.player.y + rand(-0.42, 0.42), -0.72, 0.85) : rand(-0.72, 0.85), z,
    r: rand(0.16, 0.27), rot: rand(0, TAU), vr: rand(-0.7, 0.7), verts, seed: Math.random() * 100, resolved: false,
  });
}
function spawnStarArc(z = 118) {
  const cx = rand(-0.75, 0.75), cy = rand(-0.45, 0.62), tilt = rand(-0.35, 0.35);
  for (let i = 0; i < 5; i++) {
    G.entities.push({ type: 'star', x: clamp(cx + (i - 2) * 0.17, -1, 1), y: clamp(cy + (i - 2) * tilt * 0.4 + Math.sin(i / 4 * Math.PI) * 0.12, -0.7, 0.85), z: z + i * 5, r: 0.075, spin: rand(0, TAU), resolved: false });
  }
}

/* ---------- flow ---------- */
function resetRun() {
  Object.assign(G, {
    score: 0, distance: 0, level: 1, levelDist: 0, hull: 100, boostEnergy: 100,
    comboCount: 0, comboTimer: 0, maxComboMult: 1, rings: 0, perfect: 0, starsCollected: 0,
    shake: 0, invuln: 0, entities: [], particles: [], floaters: [],
    spawn: { ring: 0.5, rock: 3.2, star: 2.2 }, lastRing: { x: 0, y: 0 },
  });
  G.player = { x: 0, y: 0, vx: 0, vy: 0 };
}
function showOnly(which) {
  els.title.classList.toggle('hidden', which !== 'title');
  els.pause.classList.toggle('hidden', which !== 'pause');
  els.over.classList.toggle('hidden', which !== 'over');
  els.hud.classList.toggle('hidden', !(which === 'playing' || which === 'pause' || which === 'dying'));
}
function startGame() {
  AudioFX.ensure(); AudioFX.click();
  resetRun();
  G.state = 'playing'; G.hintTimer = 4.5;
  showOnly('playing');
  els.touchHint.classList.remove('hidden');
  toast('LEVEL 1 · DAWN');
  updateHud(true);
}
function pauseGame() {
  if (G.state !== 'playing') return;
  G.state = 'paused'; showOnly('pause'); AudioFX.setEngine(false, 0, false);
}
function resumeGame() {
  if (G.state !== 'paused') return;
  AudioFX.ensure(); G.state = 'playing'; showOnly('playing');
}
function toTitle() {
  G.state = 'title'; resetRun(); showOnly('title');
  AudioFX.setEngine(false, 0, false);
  refreshBestLabels();
}
function gameOver() {
  G.state = 'over'; showOnly('over');
  AudioFX.setEngine(false, 0, false);
  const isBest = G.score > G.best;
  if (isBest) { G.best = G.score; localStorage.setItem('aetherBest', String(G.best)); }
  $('newBest').classList.toggle('hidden', !isBest);
  $('overTitle').textContent = G.level >= 5 ? 'Legend of the sky' : G.level >= 3 ? 'Fine flying' : 'Touchdown';
  $('finalScore').textContent = G.score.toLocaleString();
  $('finalBest').textContent = G.best.toLocaleString();
  $('finalDistance').textContent = Math.round(G.distance).toLocaleString() + ' m';
  $('finalRings').textContent = G.rings;
  $('finalPerfect').textContent = G.perfect;
  $('finalCombo').textContent = '×' + G.maxComboMult;
  refreshBestLabels();
}
function refreshBestLabels() {
  els.bestTitle.textContent = G.best > 0 ? `★ BEST ${G.best.toLocaleString()}` : '';
  els.bestHud.textContent = 'BEST ' + G.best.toLocaleString();
}
let toastTimer = null;
function toast(text) {
  els.toast.textContent = text;
  els.toast.classList.remove('show'); void els.toast.offsetWidth;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 1300);
}

/* ---------- scoring / events ---------- */
function addScore(base, x, y, label) {
  const pts = base * comboMult();
  G.score += pts;
  G.floaters.push({ x, y, z: 4, text: (label ? label + ' ' : '') + '+' + pts, life: 1, gold: base >= 250 });
  return pts;
}
function bumpCombo() {
  G.comboCount++; G.comboTimer = 4;
  G.maxComboMult = Math.max(G.maxComboMult, comboMult());
  els.combo.classList.remove('pop'); void els.combo.offsetWidth; els.combo.classList.add('pop');
}
function burst(x, y, color, n = 22, power = 1) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), sp = rand(0.25, 1.15) * power;
    G.particles.push({ x, y, z: rand(0, 3), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rand(0.45, 1), maxLife: 1, r: rand(0.012, 0.04), color });
  }
}
function resolveEntity(e) {
  const dx = e.x - G.player.x, dy = e.y - G.player.y;
  const dist = Math.hypot(dx, dy);
  if (e.type === 'ring') {
    if (dist < e.r) {
      const perfect = dist < 0.115;
      G.rings++; if (perfect) G.perfect++;
      bumpCombo();
      addScore(perfect ? 250 : 100, e.x, e.y + 0.32, perfect ? 'PERFECT' : 'RING');
      G.hull = clamp(G.hull + (perfect ? 3 : 1), 0, 100);
      burst(e.x, e.y, perfect ? '#ffd166' : '#7ee7ff', perfect ? 34 : 20, 1.1);
      AudioFX.ring(perfect, G.comboCount);
      if (perfect) toast('PERFECT! ×' + comboMult());
    } else if (G.comboCount > 0) {
      G.comboCount = 0; G.comboTimer = 0;
      G.floaters.push({ x: e.x, y: e.y + 0.3, z: 4, text: 'MISSED', life: 0.8, dim: true });
    }
  } else if (e.type === 'star') {
    if (dist < 0.20) {
      G.starsCollected++; bumpCombo();
      addScore(50, e.x, e.y + 0.18);
      G.boostEnergy = clamp(G.boostEnergy + 22, 0, 100);
      G.hull = clamp(G.hull + 1.5, 0, 100);
      burst(e.x, e.y, '#ffe66d', 14, 0.7);
      AudioFX.star();
    }
  } else if (e.type === 'rock') {
    if (dist < e.r * 0.92 && G.invuln <= 0) {
      G.hull -= 22; G.invuln = 1.25; G.shake = 1;
      G.comboCount = 0; G.comboTimer = 0;
      burst(G.player.x, G.player.y, '#ff8fa3', 30, 1.25);
      burst(G.player.x, G.player.y, '#ffb703', 16, 0.9);
      els.damage.classList.remove('show'); void els.damage.offsetWidth; els.damage.classList.add('show');
      AudioFX.hit();
      toast(G.hull > 0 ? 'HULL BREACH!' : 'MAYDAY!');
      if (G.hull <= 0) { G.hull = 0; G.state = 'dying'; G.deathTimer = 1.15; AudioFX.gameOver(); burst(G.player.x, G.player.y, '#ffffff', 60, 1.8); }
    } else if (dist < e.r + 0.22 && G.invuln <= 0) {
      addScore(25, G.player.x, G.player.y + 0.3, 'NEAR MISS');
      AudioFX.nearMiss();
    }
  }
}

/* ---------- update ---------- */
function update(dt) {
  G.time += dt;
  const playing = G.state === 'playing';
  const title = G.state === 'title' || G.state === 'over';
  const baseSpeed = title ? 17 : 25 + (G.level - 1) * 2.4;
  const wantBoost = playing && (G.keys.has(' ') || G.keys.has('shift') || G.pointer.boost);
  G.boosting = wantBoost && G.boostEnergy > 1;
  if (G.boosting) G.boostEnergy = clamp(G.boostEnergy - 33 * dt, 0, 100);
  else if (playing) G.boostEnergy = clamp(G.boostEnergy + 12.5 * dt, 0, 100);
  const targetSpeed = G.state === 'paused' ? 0 : G.state === 'dying' ? 7 : baseSpeed * (G.boosting ? 1.78 : 1);
  G.speed = lerp(G.speed, targetSpeed, 1 - Math.exp(-dt * 2.6));

  if (playing || title || G.state === 'dying') {
    G.distance += G.speed * dt * 3.1;
    if (playing) {
      G.levelDist += G.speed * dt * 3.1;
      if (G.levelDist >= LEVEL_LENGTH) {
        G.levelDist -= LEVEL_LENGTH; G.level++;
        G.hull = clamp(G.hull + 10, 0, 100);
        toast(`LEVEL ${G.level} · ${paletteAt(G.level, 0).name}`);
        AudioFX.levelUp();
      }
      if (G.comboTimer > 0) { G.comboTimer -= dt; if (G.comboTimer <= 0) G.comboCount = 0; }
      if (G.invuln > 0) G.invuln -= dt;
      if (G.hintTimer > 0) { G.hintTimer -= dt; if (G.hintTimer <= 0) els.touchHint.classList.add('hidden'); }
      // spawns — density rises with level
      const diff = 1 + (G.level - 1) * 0.16;
      G.spawn.ring -= dt; G.spawn.rock -= dt; G.spawn.star -= dt;
      if (G.spawn.ring <= 0) { spawnRing(); G.spawn.ring = rand(1.9, 2.7) / Math.min(diff, 1.7); }
      if (G.spawn.rock <= 0) { spawnRock(); if (G.level >= 3 && Math.random() < 0.4) spawnRock(126); G.spawn.rock = rand(1.15, 2.0) / diff; }
      if (G.spawn.star <= 0) { spawnStarArc(); G.spawn.star = rand(3.6, 6.2); }
    }
    if (title) { // gentle attract mode behind the panels
      G.spawn.ring -= dt;
      if (G.spawn.ring <= 0) { spawnRing(); if (Math.random() < 0.5) spawnStarArc(); G.spawn.ring = rand(2.4, 3.6); }
    }
  }

  // steering
  const p = G.player;
  if (playing) {
    const ax = (G.keys.has('arrowright') || G.keys.has('d') ? 1 : 0) - (G.keys.has('arrowleft') || G.keys.has('a') ? 1 : 0);
    const ay = (G.keys.has('arrowup') || G.keys.has('w') ? 1 : 0) - (G.keys.has('arrowdown') || G.keys.has('s') ? 1 : 0);
    if (ax || ay) { G.pointer.active = false; }
    if (G.pointer.active) {
      const tx = clamp(G.pointer.x, -1, 1), ty = clamp(G.pointer.y, -0.72, 0.85);
      p.vx = lerp(p.vx, (tx - p.x) * 5.2, 1 - Math.exp(-dt * 9));
      p.vy = lerp(p.vy, (ty - p.y) * 5.2, 1 - Math.exp(-dt * 9));
    } else {
      p.vx = lerp(p.vx, ax * 1.65, 1 - Math.exp(-dt * 7));
      p.vy = lerp(p.vy, ay * 1.45, 1 - Math.exp(-dt * 7));
    }
    p.x = clamp(p.x + p.vx * dt, -1, 1);
    p.y = clamp(p.y + p.vy * dt, -0.72, 0.85);
  } else if (title) {
    p.x = Math.sin(G.time * 0.45) * 0.42;
    p.y = Math.sin(G.time * 0.7) * 0.20 + 0.05;
    p.vx = Math.cos(G.time * 0.45) * 0.19; p.vy = Math.cos(G.time * 0.7) * 0.14;
  } else if (G.state === 'dying') {
    p.y -= dt * 0.55; p.vx = lerp(p.vx, 0.6, dt * 2);
    G.deathTimer -= dt;
    if (Math.random() < 0.7) burst(p.x + rand(-0.1, 0.1), p.y + rand(-0.1, 0.1), Math.random() < 0.5 ? '#ff9e5e' : '#8a93a6', 3, 0.55);
    if (G.deathTimer <= 0) gameOver();
  }

  // world motion
  if (G.state !== 'paused') {
    for (const e of G.entities) {
      e.z -= G.speed * dt;
      if (e.type === 'rock') e.rot += e.vr * dt;
      if (e.spin !== undefined) e.spin += dt * 1.6;
      if (playing && !e.resolved && e.z <= 0) { e.resolved = true; resolveEntity(e); }
    }
    G.entities = G.entities.filter(e => e.z > -9);
    for (const c of G.clouds) {
      c.z -= G.speed * dt * 0.92;
      if (c.z < -14) Object.assign(c, makeCloud(rand(105, 130)));
    }
    for (const pt of G.particles) {
      pt.life -= dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.z -= G.speed * dt * 0.55;
      pt.vx *= (1 - dt * 1.6); pt.vy *= (1 - dt * 1.6);
    }
    G.particles = G.particles.filter(pt => pt.life > 0 && pt.z > -6);
    for (const f of G.floaters) { f.life -= dt * 0.85; f.y += dt * 0.22; }
    G.floaters = G.floaters.filter(f => f.life > 0);
    // contrails
    if ((playing || title) && Math.random() < 0.85) {
      const bank = clamp(-p.vx * 0.4, -0.6, 0.6);
      for (const side of [-1, 1]) {
        G.particles.push({
          x: p.x + side * 0.21 * Math.cos(bank), y: p.y - 0.05 + side * 0.21 * Math.sin(bank) * -1,
          z: 1.5, vx: rand(-0.03, 0.03), vy: rand(-0.05, -0.01),
          life: rand(0.5, 0.9), maxLife: 0.9, r: rand(0.012, 0.028),
          color: G.boosting ? '#9be7ff' : 'rgba(255,255,255,0.85)', trail: true,
        });
      }
    }
  }
  G.shake = Math.max(0, G.shake - dt * 2.2);
  AudioFX.setEngine(playing || G.state === 'dying', clamp(G.speed / 62, 0, 1), G.boosting);
  if (playing || G.state === 'dying') updateHud();
}

let lastHud = '';
function updateHud(force = false) {
  const key = [G.score, comboMult(), G.level, Math.round(G.distance), Math.round(G.speed * 11.4), Math.round(G.hull), Math.round(G.boostEnergy), Math.round(G.player.y * 20), Math.round(G.player.x * 20)].join('|');
  if (!force && key === lastHud) return;
  lastHud = key;
  els.score.textContent = G.score.toLocaleString();
  els.combo.textContent = '×' + comboMult() + ' COMBO';
  els.levelLabel.textContent = `LEVEL ${G.level} · ${paletteAt(G.level, 0).name}`;
  els.levelProgress.style.width = clamp(G.levelDist / LEVEL_LENGTH * 100, 0, 100) + '%';
  els.distance.textContent = Math.round(G.distance).toLocaleString() + ' m';
  const altitude = Math.round(850 + G.player.y * 430 + (G.level - 1) * 60);
  const heading = Math.round((90 + G.player.x * 36 + G.player.vx * 14 + 360) % 360);
  els.instruments.textContent = `ALT ${altitude.toLocaleString()} m · HDG ${String(heading).padStart(3, '0')}°`;
  els.speed.textContent = Math.round(G.speed * 11.4);
  els.hullBar.style.width = clamp(G.hull, 0, 100) + '%';
  els.hullBar.classList.toggle('low', G.hull <= 32);
  els.boostBar.style.width = clamp(G.boostEnergy, 0, 100) + '%';
}

/* ---------- drawing ---------- */
function project(x, y, z) {
  const persp = 18 / (Math.max(z, -6) + 18);
  const off = Math.pow(persp, 0.62);
  const camX = G.player.x * 0.38, camY = G.player.y * 0.32;
  return {
    x: W / 2 + (x - camX) * W * 0.46 * off,
    y: H * 0.52 - (y - camY) * H * 0.46 * off,
    persp, scale: Math.min(W, H) * 0.46 * persp,
  };
}
function ridge(baseY, amp, offset, seed, color) {
  ctx.fillStyle = color;
  const step = 92, pts = [];
  for (let sx = -step; sx <= W + step * 2; sx += step) {
    const i = Math.floor((sx + offset) / step);
    const h = 0.30 + 0.70 * Math.abs(Math.sin(i * 1.35 + seed) * 0.62 + Math.sin(i * 0.47 + seed * 2) * 0.38);
    pts.push([sx - (offset % step), baseY - h * amp]);
  }
  ctx.beginPath(); ctx.moveTo(-4, H + 4); ctx.lineTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
  }
  ctx.lineTo(W + 4, H + 4); ctx.closePath(); ctx.fill();
}
function drawCloud(c, pal) {
  const pr = project(c.x, c.y, c.z);
  const s = pr.scale * c.s;
  if (pr.x < -s * 2.4 || pr.x > W + s * 2.4 || pr.y < -s || pr.y > H + s) return;
  const alpha = clamp(pr.persp * 0.95, 0.04, 0.34) * (c.z < 4 ? clamp(c.z / 4, 0, 1) : 1);
  for (const puff of c.puffs) {
    const px = pr.x + puff.dx * s, py = pr.y + puff.dy * s * 0.55, r = puff.r * s * 0.62;
    ctx.save(); ctx.translate(px, py); ctx.scale(1.5, 0.72);
    const g = ctx.createRadialGradient(0, -r * 0.35, r * 0.08, 0, 0, r);
    g.addColorStop(0, css(pal.cloud, alpha));
    g.addColorStop(0.55, css(pal.cloud, alpha * 0.6));
    g.addColorStop(1, css(pal.cloud, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
    ctx.restore();
  }
}
function drawRing(e) {
  const pr = project(e.x, e.y, e.z);
  const r = Math.max(2, e.r * pr.scale * 1.55);
  const fade = clamp((118 - e.z) / 26, 0, 1) * (e.z < 0 ? clamp(1 + e.z / 7, 0, 1) : 1);
  const gold = e.hue === 'gold';
  const main = gold ? '#ffd166' : '#4cc9f0';
  ctx.save(); ctx.globalAlpha = fade;
  ctx.shadowColor = main; ctx.shadowBlur = r * 0.45;
  ctx.lineWidth = Math.max(1.6, r * 0.13);
  ctx.strokeStyle = main;
  ctx.beginPath(); ctx.ellipse(pr.x, pr.y, r, r * 0.96, 0, 0, TAU); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.lineWidth = Math.max(1, r * 0.045);
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.setLineDash([r * 0.34, r * 0.22]); ctx.lineDashOffset = -e.spin * r * 0.55;
  ctx.beginPath(); ctx.ellipse(pr.x, pr.y, r * 0.9, r * 0.865, 0, 0, TAU); ctx.stroke();
  ctx.setLineDash([]);
  // orbiting sparkles
  ctx.fillStyle = '#fff';
  for (let i = 0; i < 3; i++) {
    const a = e.spin * 1.7 + i * TAU / 3;
    ctx.beginPath(); ctx.arc(pr.x + Math.cos(a) * r, pr.y + Math.sin(a) * r * 0.96, Math.max(1, r * 0.045), 0, TAU); ctx.fill();
  }
  ctx.restore();
}
function drawStar(e) {
  const pr = project(e.x, e.y, e.z);
  const r = Math.max(2.5, e.r * pr.scale * 1.9) * (1 + Math.sin(G.time * 6 + e.spin) * 0.14);
  const fade = clamp((118 - e.z) / 26, 0, 1);
  ctx.save(); ctx.globalAlpha = fade; ctx.translate(pr.x, pr.y); ctx.rotate(e.spin);
  ctx.shadowColor = '#ffe66d'; ctx.shadowBlur = r * 1.5;
  ctx.fillStyle = '#ffe66d';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, rr = i % 2 === 0 ? r : r * 0.34;
    i === 0 ? ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr) : ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0; ctx.fillStyle = '#fffbe6';
  ctx.beginPath(); ctx.arc(0, 0, r * 0.3, 0, TAU); ctx.fill();
  ctx.restore();
}
function drawRock(e) {
  const pr = project(e.x, e.y, e.z);
  const r = Math.max(3, e.r * pr.scale * 1.5);
  const fade = clamp((118 - e.z) / 24, 0, 1);
  ctx.save(); ctx.globalAlpha = fade; ctx.translate(pr.x, pr.y); ctx.rotate(e.rot);
  const g = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.15, 0, 0, r * 1.25);
  g.addColorStop(0, '#9a8bb0'); g.addColorStop(0.55, '#5d5178'); g.addColorStop(1, '#2c2747');
  ctx.fillStyle = g;
  ctx.beginPath();
  e.verts.forEach((v, i) => {
    const px = Math.cos(v.a) * r * v.d, py = Math.sin(v.a) * r * v.d;
    i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
  });
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(190,170,230,0.5)'; ctx.lineWidth = Math.max(1, r * 0.035); ctx.stroke();
  // glowing storm cracks
  const pulse = 0.55 + Math.sin(G.time * 5 + e.seed) * 0.45;
  ctx.strokeStyle = `rgba(255,150,80,${0.75 * pulse})`;
  ctx.shadowColor = '#ff8c42'; ctx.shadowBlur = r * 0.35 * pulse;
  ctx.lineWidth = Math.max(1, r * 0.05);
  ctx.beginPath();
  ctx.moveTo(-r * 0.5, -r * 0.15); ctx.lineTo(-r * 0.12, r * 0.08); ctx.lineTo(r * 0.2, -r * 0.12); ctx.lineTo(r * 0.52, r * 0.22);
  ctx.moveTo(-r * 0.12, r * 0.08); ctx.lineTo(r * 0.02, r * 0.48);
  ctx.stroke();
  ctx.restore();
}
function drawPlane() {
  const p = G.player;
  // matches project(player.x, player.y, 0)
  const sx = W / 2 + (p.x - p.x * 0.38) * W * 0.46;
  const sy = H * 0.52 - (p.y - p.y * 0.32) * H * 0.46 + Math.sin(G.time * 2.2) * 3;
  const s = clamp(Math.min(W, H) * 0.115, 46, 104);
  const bank = clamp(-p.vx * 0.42, -0.72, 0.72);
  const blink = G.invuln > 0 && Math.floor(G.time * 14) % 2 === 0;
  ctx.save();
  ctx.translate(sx, sy); ctx.rotate(bank);
  ctx.scale(1, 1 - clamp(p.vy * 0.09, -0.1, 0.12));
  ctx.globalAlpha = blink ? 0.35 : 1;
  // soft shadow-glow beneath
  const glow = ctx.createRadialGradient(0, s * 0.22, 4, 0, s * 0.22, s * 1.5);
  glow.addColorStop(0, 'rgba(20,40,90,0.16)'); glow.addColorStop(1, 'rgba(20,40,90,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.ellipse(0, s * 0.24, s * 1.15, s * 0.32, 0, 0, TAU); ctx.fill();
  // engine flame
  const flame = s * (G.boosting ? rand(0.85, 1.2) : rand(0.4, 0.58));
  const fg = ctx.createLinearGradient(0, s * 0.34, 0, s * 0.34 + flame);
  fg.addColorStop(0, 'rgba(255,255,255,0.95)');
  fg.addColorStop(0.3, G.boosting ? 'rgba(110,220,255,0.9)' : 'rgba(255,190,90,0.9)');
  fg.addColorStop(1, 'rgba(255,110,60,0)');
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.moveTo(-s * 0.11, s * 0.34); ctx.quadraticCurveTo(0, s * 0.34 + flame, s * 0.11, s * 0.34);
  ctx.closePath(); ctx.fill();
  // wings
  for (const side of [-1, 1]) {
    const wg = ctx.createLinearGradient(0, 0, side * s * 1.25, s * 0.4);
    wg.addColorStop(0, '#dcecfb'); wg.addColorStop(0.55, '#6f9fd2'); wg.addColorStop(1, '#2c548c');
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.moveTo(side * s * 0.10, -s * 0.10);
    ctx.quadraticCurveTo(side * s * 0.85, s * 0.06, side * s * 1.28, s * 0.38);
    ctx.quadraticCurveTo(side * s * 0.80, s * 0.34, side * s * 0.16, s * 0.30);
    ctx.closePath(); ctx.fill();
    // wing stripe
    ctx.strokeStyle = side < 0 ? 'rgba(255,93,115,0.9)' : 'rgba(46,230,168,0.9)';
    ctx.lineWidth = s * 0.045; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(side * s * 0.55, s * 0.13); ctx.quadraticCurveTo(side * s * 0.95, s * 0.22, side * s * 1.20, s * 0.36);
    ctx.stroke();
    // tail fin
    ctx.fillStyle = '#4a74ad';
    ctx.beginPath();
    ctx.moveTo(side * s * 0.07, s * 0.26);
    ctx.lineTo(side * s * 0.44, s * 0.52);
    ctx.lineTo(side * s * 0.10, s * 0.46);
    ctx.closePath(); ctx.fill();
  }
  // fuselage (seen from behind-above)
  const bg = ctx.createLinearGradient(-s * 0.22, 0, s * 0.22, 0);
  bg.addColorStop(0, '#5d84b8'); bg.addColorStop(0.38, '#f4f9ff'); bg.addColorStop(0.62, '#d7e8fb'); bg.addColorStop(1, '#4a6ea3');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.78);
  ctx.quadraticCurveTo(s * 0.20, -s * 0.42, s * 0.19, s * 0.05);
  ctx.quadraticCurveTo(s * 0.17, s * 0.34, s * 0.10, s * 0.42);
  ctx.lineTo(-s * 0.10, s * 0.42);
  ctx.quadraticCurveTo(-s * 0.17, s * 0.34, -s * 0.19, s * 0.05);
  ctx.quadraticCurveTo(-s * 0.20, -s * 0.42, 0, -s * 0.78);
  ctx.fill();
  // canopy
  const cg = ctx.createRadialGradient(-s * 0.05, -s * 0.42, s * 0.03, 0, -s * 0.34, s * 0.24);
  cg.addColorStop(0, '#c8f4ff'); cg.addColorStop(0.45, '#2e7fc2'); cg.addColorStop(1, '#123a6e');
  ctx.fillStyle = cg;
  ctx.beginPath(); ctx.ellipse(0, -s * 0.34, s * 0.115, s * 0.26, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.ellipse(-s * 0.045, -s * 0.45, s * 0.035, s * 0.10, -0.3, 0, TAU); ctx.fill();
  // spine stripe + exhaust
  ctx.fillStyle = '#ffb703';
  ctx.beginPath(); ctx.ellipse(0, s * 0.10, s * 0.045, s * 0.24, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#1c2c47';
  ctx.beginPath(); ctx.ellipse(0, s * 0.40, s * 0.105, s * 0.07, 0, 0, TAU); ctx.fill();
  // nav lights
  const on = Math.floor(G.time * 2.4) % 2 === 0;
  ctx.fillStyle = on ? '#ff5d73' : 'rgba(255,93,115,0.35)';
  ctx.shadowColor = '#ff5d73'; ctx.shadowBlur = on ? 14 : 0;
  ctx.beginPath(); ctx.arc(-s * 1.26, s * 0.38, s * 0.045, 0, TAU); ctx.fill();
  ctx.fillStyle = on ? 'rgba(46,230,168,0.35)' : '#2ee6a8';
  ctx.shadowColor = '#2ee6a8'; ctx.shadowBlur = on ? 0 : 14;
  ctx.beginPath(); ctx.arc(s * 1.26, s * 0.38, s * 0.045, 0, TAU); ctx.fill();
  ctx.restore();
}
function draw() {
  const progress = G.state === 'title' || G.state === 'over' ? (G.time * 0.008) % 1 : G.levelDist / LEVEL_LENGTH;
  const pal = paletteAt(G.state === 'title' || G.state === 'over' ? 1 + Math.floor(G.time * 0.008) : G.level, progress);
  ctx.save();
  if (G.shake > 0) ctx.translate(rand(-1, 1) * G.shake * 13, rand(-1, 1) * G.shake * 10);
  // sky
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, css(pal.top)); sky.addColorStop(0.55, css(pal.mid)); sky.addColorStop(1, css(pal.low));
  ctx.fillStyle = sky; ctx.fillRect(-20, -20, W + 40, H + 40);
  // stars
  if (pal.stars > 0.02) {
    for (const st of G.stars) {
      const a = pal.stars * (0.45 + 0.55 * Math.abs(Math.sin(G.time * 1.6 + st.tw)));
      ctx.fillStyle = `rgba(255,255,255,${a})`;
      ctx.beginPath(); ctx.arc(st.x * W, st.y * H, st.r, 0, TAU); ctx.fill();
    }
  }
  // sun / moon
  const sunX = W * 0.72 - G.player.x * W * 0.03, sunY = H * pal.sunY - G.player.y * H * 0.02;
  const sunR = Math.min(W, H) * (pal.night ? 0.045 : 0.075);
  const halo = ctx.createRadialGradient(sunX, sunY, sunR * 0.4, sunX, sunY, sunR * 6.5);
  halo.addColorStop(0, css(pal.sun, pal.night ? 0.35 : 0.55));
  halo.addColorStop(1, css(pal.sun, 0));
  ctx.fillStyle = halo; ctx.fillRect(sunX - sunR * 6.5, sunY - sunR * 6.5, sunR * 13, sunR * 13);
  const sunGrad = ctx.createRadialGradient(sunX - sunR * 0.3, sunY - sunR * 0.3, sunR * 0.1, sunX, sunY, sunR);
  sunGrad.addColorStop(0, 'rgba(255,255,255,0.98)');
  sunGrad.addColorStop(0.55, css(pal.sun));
  sunGrad.addColorStop(1, css(pal.sun, 0.92));
  ctx.fillStyle = sunGrad;
  ctx.shadowColor = css(pal.sun); ctx.shadowBlur = sunR * 0.9;
  ctx.beginPath(); ctx.arc(sunX, sunY, sunR, 0, TAU); ctx.fill();
  ctx.shadowBlur = 0;
  if (pal.night) { // crescent shadow + craters
    ctx.fillStyle = css(pal.top, 0.85);
    ctx.beginPath(); ctx.arc(sunX + sunR * 0.42, sunY - sunR * 0.22, sunR * 0.86, 0, TAU); ctx.fill();
  }
  // far clouds, then mountains, then world
  const sortedClouds = [...G.clouds].sort((a, b) => b.z - a.z);
  for (const c of sortedClouds) if (c.z > 55) drawCloud(c, pal);
  ridge(H * 1.0, H * 0.20, G.distance * 0.55, 3.1, css(pal.mtnFar, 0.62));
  ridge(H * 1.04, H * 0.145, G.distance * 1.25, 7.7, css(pal.mtnNear, 0.88));
  // cloud sea at the bottom
  for (let i = 0; i < 9; i++) {
    const cx = ((i * 0.173 + (G.distance * 0.00035) % 0.173) % 1.15) * W - W * 0.07;
    const cy = H * (0.965 + Math.sin(i * 2.3) * 0.018), r = W * 0.11;
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    g.addColorStop(0, css(pal.cloud, 0.34)); g.addColorStop(1, css(pal.cloud, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(cx, cy, r, r * 0.34, 0, 0, TAU); ctx.fill();
  }
  const sorted = [...G.entities].sort((a, b) => b.z - a.z);
  for (const e of sorted) {
    if (e.type === 'ring') drawRing(e);
    else if (e.type === 'star') drawStar(e);
    else drawRock(e);
  }
  // particles behind plane, then plane, then near clouds over everything
  for (const pt of G.particles) {
    const pr = project(pt.x, pt.y, Math.max(pt.z, 0));
    const a = clamp(pt.life / (pt.maxLife || 1), 0, 1);
    ctx.globalAlpha = a * (pt.trail ? 0.34 : 0.95);
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(pr.x, pr.y, Math.max(1, pt.r * pr.scale * (pt.trail ? 0.85 : 1.6)), 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (G.state !== 'over') drawPlane();
  for (const c of sortedClouds) if (c.z <= 55) drawCloud(c, pal);
  // boost speed lines
  if (G.boosting || G.speed > 46) {
    ctx.strokeStyle = `rgba(255,255,255,${clamp((G.speed - 40) / 60, 0.08, 0.4)})`;
    ctx.lineWidth = 2; ctx.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * TAU + Math.sin(G.time * 3 + i) * 0.05;
      const r0 = Math.min(W, H) * rand(0.34, 0.52), len = rand(26, 74);
      const cx = W / 2 + Math.cos(a) * r0 * 1.35, cy = H / 2 + Math.sin(a) * r0;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len); ctx.stroke();
    }
  }
  // floating score text
  ctx.textAlign = 'center';
  for (const f of G.floaters) {
    const pr = project(f.x, f.y, 2);
    ctx.globalAlpha = clamp(f.life, 0, 1);
    ctx.font = `900 ${f.gold ? 27 : 20}px "Avenir Next","Segoe UI",system-ui,sans-serif`;
    ctx.fillStyle = f.dim ? 'rgba(220,230,245,0.85)' : f.gold ? '#ffd166' : '#ffffff';
    ctx.shadowColor = 'rgba(0,25,60,0.75)'; ctx.shadowBlur = 8;
    ctx.fillText(f.text, pr.x, pr.y);
  }
  ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  ctx.restore();
  ctx.fillStyle = vignette; ctx.fillRect(0, 0, W, H);
}

/* ---------- input ---------- */
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (e.repeat) return;
  G.keys.add(k);
  if (k === 'm') toggleMute();
  if ((k === 'p' || k === 'escape')) {
    if (G.state === 'playing') pauseGame();
    else if (G.state === 'paused') resumeGame();
  }
  if (k === 'enter' || (k === ' ' && G.state !== 'playing')) {
    if (G.state === 'title' || G.state === 'over') startGame();
    else if (G.state === 'paused') resumeGame();
  }
  if (k === 'r' && (G.state === 'over' || G.state === 'paused')) startGame();
});
window.addEventListener('keyup', e => G.keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => { G.keys.clear(); if (G.state === 'playing') pauseGame(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && G.state === 'playing') pauseGame(); });

const activePointers = new Map();
function pointerToWorld(e) {
  // invert the plane's screen mapping so the jet follows the finger/cursor
  return {
    x: clamp(((e.clientX - W / 2) / (W * 0.46)) / 0.62, -1.15, 1.15),
    y: clamp(((H * 0.52 - e.clientY) / (H * 0.46)) / 0.68, -0.85, 0.98),
  };
}
canvas.addEventListener('pointerdown', e => {
  AudioFX.ensure();
  activePointers.set(e.pointerId, e.pointerType);
  const w = pointerToWorld(e);
  G.pointer.x = w.x; G.pointer.y = w.y; G.pointer.active = true; G.pointer.seen = true;
  G.pointer.boost = activePointers.size >= 2 || e.pointerType === 'mouse';
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e => {
  if (e.pointerType === 'mouse' && G.state === 'playing') {
    const w = pointerToWorld(e);
    G.pointer.x = w.x; G.pointer.y = w.y; G.pointer.active = true;
  } else if (activePointers.has(e.pointerId)) {
    const w = pointerToWorld(e);
    G.pointer.x = w.x; G.pointer.y = w.y; G.pointer.active = true;
  }
});
function endPointer(e) {
  activePointers.delete(e.pointerId);
  G.pointer.boost = activePointers.size >= 2;
  if (activePointers.size === 0 && e.pointerType !== 'mouse') G.pointer.active = false;
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

function toggleMute() {
  AudioFX.ensure();
  const muted = AudioFX.toggleMute();
  els.muteBtn.classList.toggle('off', muted);
  els.muteBtn.textContent = muted ? '♪̸' : '♪';
}
els.muteBtn.classList.toggle('off', AudioFX.muted);
els.muteBtn.textContent = AudioFX.muted ? '♪̸' : '♪';
$('startBtn').addEventListener('click', startGame);
$('againBtn').addEventListener('click', startGame);
$('resumeBtn').addEventListener('click', resumeGame);
$('restartFromPauseBtn').addEventListener('click', startGame);
$('pauseBtn').addEventListener('click', () => { AudioFX.ensure(); pauseGame(); });
els.muteBtn.addEventListener('click', toggleMute);
$('quitToTitleBtn').addEventListener('click', toTitle);
$('titleFromOverBtn').addEventListener('click', toTitle);

/* ---------- main loop (fixed-ish timestep, tab-switch safe) ---------- */
let lastTs = performance.now();
function frame(ts) {
  requestAnimationFrame(frame);
  let dt = (ts - lastTs) / 1000;
  lastTs = ts;
  dt = clamp(dt, 0, 0.05);
  if (G.state !== 'paused') update(dt);
  draw();
}
refreshBestLabels();
showOnly('title');
// seed the attract-mode sky so the first frame is already alive
for (let i = 0; i < 5; i++) spawnRing(28 + i * 22);
spawnStarArc(70);
requestAnimationFrame(frame);

// tiny read-only hook for automated smoke tests
window.AetherFlight = { state: () => ({ state: G.state, score: G.score, level: G.level, hull: G.hull, entities: G.entities.length }) };
