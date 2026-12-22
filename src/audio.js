// All sound is synthesized with the Web Audio API: no audio files.
let ctx = null;
let master;
let musicBus;
let sfxBus;
let noiseBuf;
let muted = false;
const vol = { master: 0.8, music: 1, sfx: 1 };
let held = false; // paused: engines and ambience are silenced
const loops = {};
const amb = { night: 0, inside: false, tv: false };

const now = () => ctx.currentTime;

function gainNode(value, dest) {
  const g = ctx.createGain();
  g.gain.value = value;
  if (dest) g.connect(dest);
  return g;
}

/** A single pitched blip with a fast attack and exponential decay. */
function tone(freq, dur, { type = 'sine', vol = 0.2, slideTo, delay = 0, dest = sfxBus, attack = 0.005 } = {}) {
  if (!ctx) return;
  const t = now() + delay;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + dur + 0.05);
}

/** A burst of filtered noise. */
function noise(dur, { vol = 0.2, filter = 'bandpass', freq = 1000, q = 1, slideTo, delay = 0, dest = sfxBus, attack = 0.004 } = {}) {
  if (!ctx) return;
  const t = now() + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = filter;
  f.frequency.setValueAtTime(freq, t);
  if (slideTo) f.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(dest);
  src.start(t, Math.random());
  src.stop(t + dur + 0.05);
}

// ---------------- Music: a laid-back generative loop ----------------
const BPM = 84;
const STEP = 60 / BPM / 2; // eighth notes
const midi = (n) => 440 * 2 ** ((n - 69) / 12);
// Cmaj7 - Am7 - Fmaj7 - G7, one bar each
const CHORDS = [[48, 52, 55, 59], [45, 48, 52, 55], [41, 45, 48, 52], [43, 47, 50, 53]];
const ARP = [0, 2, 1, 3, 2, 1, 3, 2];
const MELODY = [72, 74, 76, 79, 81, 84];
let step = 0;
let nextStepAt = 0;

function scheduleHome(i, t) {
  const bar = Math.floor(i / 8) % 4;
  const s = i % 8;
  const chord = CHORDS[bar];
  const d = t - now();
  if (s === 0) {
    for (const n of chord) tone(midi(n + 12), STEP * 8.2, { type: 'triangle', vol: 0.05, delay: d, dest: musicBus, attack: 0.25 }); // pad
  }
  if (s === 0 || s === 3 || s === 6) tone(midi(chord[0] - 12), STEP * 1.8, { type: 'sine', vol: 0.3, delay: d, dest: musicBus, attack: 0.01 }); // bass
  tone(midi(chord[ARP[s]] + 24), STEP * 1.4, { type: 'sine', vol: 0.06, delay: d, dest: musicBus }); // arpeggio
  if (s === 0 || s === 4) tone(110, 0.16, { vol: 0.35, slideTo: 42, delay: d, dest: musicBus }); // kick
  if (s === 2 || s === 6) noise(0.09, { vol: 0.07, filter: 'highpass', freq: 5000, delay: d, dest: musicBus }); // snare-ish
  if (s % 2 === 1) noise(0.03, { vol: 0.03, filter: 'highpass', freq: 8000, delay: d, dest: musicBus }); // hat
  // A sparse wandering melody on every other pass through the progression
  if (Math.floor(i / 32) % 2 === 1 && (s === 0 || s === 3 || s === 5) && Math.random() < 0.7) {
    const n = MELODY[Math.floor(Math.random() * MELODY.length)];
    tone(midi(n), STEP * 2.5, { type: 'triangle', vol: 0.07, delay: d, dest: musicBus, attack: 0.02 });
  }
}

// ---------------- Town music: a faster, funkier groove for outdoors ----------------
const TOWN_STEP = 60 / 112 / 4; // sixteenth notes
// Am7 - D7 - Fmaj7 - E7, one bar each
const TOWN_CHORDS = [[45, 48, 52, 55], [50, 54, 57, 60], [41, 45, 48, 52], [40, 44, 47, 50]];
const TOWN_BASS = [0, null, null, 0, null, 12, null, 0, null, 7, null, null, 0, null, 10, 12];
const TOWN_RIFF = [[69, 72, 74, 76, 79, 81], [69, 72, 74, 78, 81, 84], [69, 72, 76, 77, 81, 84], [68, 71, 74, 76, 80, 83]];

function scheduleTown(i, t) {
  const bar = Math.floor(i / 16) % 4;
  const s = i % 16;
  const chord = TOWN_CHORDS[bar];
  const d = t - now();
  const swing = s % 2 ? TOWN_STEP * 0.18 : 0;
  // Chord stabs on the off-beats
  if (s === 2 || s === 7 || s === 10 || s === 13) {
    for (const n of chord) tone(midi(n + 12), TOWN_STEP * 1.3, { type: 'square', vol: 0.022, delay: d + swing, dest: musicBus, attack: 0.004 });
  }
  const b = TOWN_BASS[s];
  if (b !== null) tone(midi(chord[0] - 12 + b), TOWN_STEP * 1.6, { type: 'triangle', vol: 0.3, delay: d + swing, dest: musicBus, attack: 0.006 }); // bass line
  if (s % 4 === 0) tone(120, 0.14, { vol: 0.38, slideTo: 44, delay: d, dest: musicBus }); // four on the floor
  if (s === 4 || s === 12) { // clap
    noise(0.11, { vol: 0.1, filter: 'bandpass', freq: 1700, q: 0.8, delay: d, dest: musicBus });
    noise(0.05, { vol: 0.06, filter: 'highpass', freq: 4000, delay: d + 0.012, dest: musicBus });
  }
  if (s % 4 === 2) noise(0.06, { vol: 0.05, filter: 'highpass', freq: 7000, delay: d, dest: musicBus }); // open hat
  else if (s % 2 === 1) noise(0.025, { vol: 0.025, filter: 'highpass', freq: 9000, delay: d + swing, dest: musicBus }); // shaker
  // A lead that comes and goes: plays for two passes, rests for one
  if (Math.floor(i / 64) % 3 !== 2 && [0, 3, 6, 8, 11, 14].includes(s) && Math.random() < 0.75) {
    const scale = TOWN_RIFF[bar];
    const n = scale[Math.floor(Math.random() * scale.length)];
    tone(midi(n), TOWN_STEP * 2.2, { type: 'sawtooth', vol: 0.028, delay: d + swing, dest: musicBus, attack: 0.008 });
    tone(midi(n + 12), TOWN_STEP * 1.2, { type: 'sine', vol: 0.03, delay: d + swing, dest: musicBus });
  }
}

const TRACKS = {
  home: { len: STEP, bar: 8, play: scheduleHome },
  town: { len: TOWN_STEP, bar: 16, play: scheduleTown },
};
let track = TRACKS.home;

function musicTick() {
  if (!ctx || ctx.state !== 'running') return;
  if (nextStepAt < now()) nextStepAt = now() + 0.05;
  while (nextStepAt < now() + 0.35) {
    // Change tune at the next bar line once Ben steps in or out of the house.
    const want = amb.inside === false ? TRACKS.town : TRACKS.home;
    if (want !== track && step % track.bar === 0) { track = want; step = 0; }
    track.play(step++, nextStepAt);
    nextStepAt += track.len;
  }
}

// ---------------- Continuous loops (engines, crowd) ----------------
function makeEngine(baseFreq, cutoff) {
  const out = gainNode(0, sfxBus);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = cutoff;
  lp.connect(out);
  const a = ctx.createOscillator();
  a.type = 'sawtooth';
  a.frequency.value = baseFreq;
  const b = ctx.createOscillator();
  b.type = 'square';
  b.frequency.value = baseFreq * 1.5;
  const bg = gainNode(0.4, lp);
  a.connect(lp);
  b.connect(bg);
  // Chugging: a slow oscillator wobbles the volume
  const chug = ctx.createOscillator();
  chug.frequency.value = baseFreq / 4;
  const chugDepth = ctx.createGain();
  chugDepth.gain.value = 0.35;
  const tremolo = gainNode(0.65, out);
  lp.disconnect();
  lp.connect(tremolo);
  chug.connect(chugDepth).connect(tremolo.gain);
  a.start();
  b.start();
  chug.start();
  return { out, a, b, chug };
}

// ---------------- The football broadcast ----------------
// Everything on the TV goes through `tvIn`, which thins it out like a television speaker.
let tvIn = null;
let tvOut = null;

/** The stadium: a low, steady roar that slowly swells and settles, not hiss. */
function makeCrowd() {
  tvOut = gainNode(0, sfxBus);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 220;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 3600;
  hp.connect(lp).connect(tvOut);
  tvIn = hp;

  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  // Two soft bands (the body of the roar and a little air on top) behind a steep low-pass.
  const body = ctx.createBiquadFilter();
  body.type = 'bandpass';
  body.frequency.value = 480;
  body.Q.value = 0.9;
  const air = ctx.createBiquadFilter();
  air.type = 'bandpass';
  air.frequency.value = 1300;
  air.Q.value = 1.2;
  const airGain = gainNode(0.25, null);
  const roll = ctx.createBiquadFilter();
  roll.type = 'lowpass';
  roll.frequency.value = 1700;
  const swell = gainNode(0.3, tvIn);
  src.connect(body).connect(roll);
  src.connect(air).connect(airGain).connect(roll);
  roll.connect(swell);
  // Two slow, unrelated wobbles so the crowd breathes.
  for (const [rate, depth] of [[0.13, 0.1], [0.37, 0.06]]) {
    const lfo = ctx.createOscillator();
    lfo.frequency.value = rate;
    const d = ctx.createGain();
    d.gain.value = depth;
    lfo.connect(d).connect(swell.gain);
    lfo.start();
  }
  src.start();
  return { out: tvOut, swell };
}

/** One syllable of commentary: a buzzy voice pitch pushed through a vowel-shaped filter. */
function syllable(at, pitch, vowel, dur, vol) {
  const o = ctx.createOscillator();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(pitch, at);
  o.frequency.linearRampToValueAtTime(pitch * (0.9 + Math.random() * 0.25), at + dur);
  const f1 = ctx.createBiquadFilter();
  f1.type = 'bandpass';
  f1.frequency.value = vowel[0];
  f1.Q.value = 6;
  const f2 = ctx.createBiquadFilter();
  f2.type = 'bandpass';
  f2.frequency.value = vowel[1];
  f2.Q.value = 8;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(f1).connect(g);
  o.connect(f2).connect(g);
  g.connect(tvIn);
  o.start(at);
  o.stop(at + dur + 0.05);
}

const VOWELS = [[700, 1200], [400, 2000], [300, 2300], [500, 900], [350, 800], [600, 1700]];
/** A commentator saying a sentence nobody can make out. `excited` raises his voice. */
function commentary(excited = false) {
  let at = now() + 0.05;
  const words = 3 + Math.floor(Math.random() * (excited ? 4 : 6));
  const base = (Math.random() < 0.5 ? 115 : 150) * (excited ? 1.35 : 1);
  for (let w = 0; w < words; w++) {
    const n = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const dur = (excited ? 0.09 : 0.11) + Math.random() * 0.08;
      syllable(at, base * (0.92 + Math.random() * 0.22), VOWELS[Math.floor(Math.random() * VOWELS.length)], dur, excited ? 0.5 : 0.32);
      at += dur * 0.85;
    }
    at += 0.05 + Math.random() * 0.1;
  }
}

/** The referee: a pea whistle, which is a high tone with a fast warble. */
function whistle(long = false) {
  const t = now();
  const dur = long ? 0.9 : 0.35;
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.value = 2850;
  const warble = ctx.createOscillator();
  warble.frequency.value = 38;
  const depth = ctx.createGain();
  depth.gain.value = 180;
  warble.connect(depth).connect(o.frequency);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.11, t + 0.02);
  g.gain.setValueAtTime(0.11, t + dur - 0.06);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(tvIn);
  o.start(t);
  warble.start(t);
  o.stop(t + dur + 0.05);
  warble.stop(t + dur + 0.05);
}

/** The crowd rises for a big play, then settles. */
function crowdRoar(size = 1) {
  const g = loops.crowd.swell.gain;
  const t = now();
  g.setTargetAtTime(0.3 + 0.6 * size, t, 0.25);
  g.setTargetAtTime(0.3, t + 1.2 + size, 0.9);
}

let tvVoiceIn = 1;
let tvPlayIn = 4;
/** Runs a few times a second while the game is on and Ben is in the house. */
function tvTick() {
  if (!ctx || ctx.state !== 'running' || !amb.tv || !amb.inside || held) return;
  const dt = 0.3;
  tvVoiceIn -= dt;
  tvPlayIn -= dt;
  if (tvVoiceIn <= 0) {
    commentary();
    tvVoiceIn = 2.2 + Math.random() * 3.5;
  }
  if (tvPlayIn <= 0) {
    tvPlayIn = 7 + Math.random() * 8;
    // A play: the snap count, the hit, then the whistle and the crowd's verdict.
    const big = Math.random() < 0.35;
    for (let i = 0; i < 2; i++) tone(150, 0.09, { type: 'square', vol: 0.12, slideTo: 110, delay: i * 0.28, dest: tvIn }); // "hut, hut"
    noise(0.16, { vol: 0.4, filter: 'lowpass', freq: 500, delay: 1.1, dest: tvIn }); // pads
    noise(0.1, { vol: 0.3, filter: 'bandpass', freq: 1400, q: 1.5, delay: 1.16, dest: tvIn });
    setTimeout(() => { if (amb.tv && amb.inside && !held) { whistle(big); crowdRoar(big ? 1 : 0.35); } }, 2300);
    setTimeout(() => { if (amb.tv && amb.inside && !held) commentary(big); }, 3000);
    tvVoiceIn = 5.5;
  }
}

const ramp = (param, value, time = 0.15) => param.setTargetAtTime(value, now(), time);

/** Rain: looped noise through a soft filter (the hiss) plus a low band (the roar on roofs). */
function makeRain() {
  const out = gainNode(0, sfxBus);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const hiss = ctx.createBiquadFilter();
  hiss.type = 'highpass';
  hiss.frequency.value = 1400;
  const soft = ctx.createBiquadFilter();
  soft.type = 'lowpass';
  soft.frequency.value = 7000;
  const roar = ctx.createBiquadFilter();
  roar.type = 'lowpass';
  roar.frequency.value = 500;
  const roarGain = gainNode(0.6, out);
  src.connect(hiss).connect(soft).connect(out);
  src.connect(roar).connect(roarGain);
  src.start();
  return { out, soft };
}

/** Thunder: a crack (when close) and a long, low, rolling rumble. `far` is 0 (overhead) .. 1. */
export function thunder(far = 0.5) {
  if (!ctx || held) return;
  const near = 1 - far;
  if (near > 0.5) noise(0.25, { vol: 0.25 * near, filter: 'highpass', freq: 900 });
  for (let i = 0; i < 5; i++) {
    noise(1.6 + Math.random() * 1.4, { vol: (0.35 - i * 0.05) * (0.5 + near * 0.5), filter: 'lowpass', freq: 90 + Math.random() * 120 + near * 120, delay: i * (0.25 + far * 0.3) + Math.random() * 0.2, attack: 0.08 + far * 0.3, slideTo: 50 });
  }
}

/** How hard it is raining (0..1), and whether Ben hears it from indoors. */
export function setRain(amount, inside) {
  if (!ctx) return;
  ramp(loops.rain.out.gain, held ? 0 : amount * (inside ? 0.05 : 0.11), 0.6);
  ramp(loops.rain.soft.frequency, inside ? 1800 : 7000, 0.4);
}

// ---------------- Public API ----------------
export function init() {
  if (ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = gainNode(muted ? 0 : vol.master, ctx.destination);
  musicBus = gainNode(0.32 * vol.music, master);
  sfxBus = gainNode(0.9 * vol.sfx, master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  loops.mower = makeEngine(58, 520);
  loops.car = makeEngine(46, 320);
  loops.crowd = makeCrowd();
  loops.rain = makeRain();
  setInterval(musicTick, 100);
  setInterval(ambientTick, 450);
  setInterval(tvTick, 300);
}

/** Apply the player's volume settings (each 0..1) and mute switch. Safe to call before init(). */
export function setVolumes({ master: m, music, sfx: effects, muted: mute }) {
  Object.assign(vol, { master: m, music, sfx: effects });
  muted = mute;
  if (!ctx) return;
  ramp(master.gain, muted ? 0 : vol.master, 0.05);
  ramp(sfxBus.gain, 0.9 * vol.sfx, 0.05);
  setAmbient({});
}

/** While paused the engines, crowd and wildlife go quiet; the music keeps playing softly. */
export function setPaused(on) {
  held = on;
  if (!ctx) return;
  if (on) for (const l of Object.values(loops)) ramp(l.out.gain, 0, 0.08);
  setAmbient({});
}

export function setMower(on, moving) {
  if (!ctx) return;
  ramp(loops.mower.out.gain, on ? (moving ? 0.2 : 0.13) : 0);
  ramp(loops.mower.a.frequency, moving ? 66 : 58);
  ramp(loops.mower.b.frequency, moving ? 99 : 87);
}

export function setCar(on, speed) {
  if (!ctx) return;
  const f = 44 + Math.abs(speed) * 5;
  ramp(loops.car.out.gain, on ? 0.05 + Math.min(0.05, Math.abs(speed) * 0.003) : 0); // a quiet, well-kept sedan
  ramp(loops.car.a.frequency, f, 0.1);
  ramp(loops.car.b.frequency, f * 1.5, 0.1);
  ramp(loops.car.chug.frequency, f / 4, 0.1);
}

export function setAmbient(state) {
  Object.assign(amb, state);
  if (!ctx) return;
  ramp(loops.crowd.out.gain, amb.tv && amb.inside && !held ? 0.55 : 0, 0.5);
  // Music is quieter outdoors at night and ducks under the TV.
  ramp(musicBus.gain, (held ? 0.14 : amb.tv && amb.inside ? 0.16 : 0.32) * vol.music, 0.4);
}

function ambientTick() {
  if (!ctx || ctx.state !== 'running' || amb.inside || held) return;
  if (amb.night > 0.6) {
    // Crickets: a quick trill of high chirps
    if (Math.random() < 0.55) for (let i = 0; i < 4; i++) tone(4300 + Math.random() * 200, 0.03, { vol: 0.012, delay: i * 0.055 });
  } else if (amb.night < 0.3 && Math.random() < 0.16) {
    // Birds: two or three sliding whistles
    const base = 2200 + Math.random() * 1400;
    const n = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < n; i++) tone(base, 0.09, { vol: 0.018, slideTo: base * (1.2 + Math.random() * 0.3), delay: i * 0.13 });
  }
}

export const sfx = {
  step: () => noise(0.06, { vol: 0.07, filter: 'lowpass', freq: 500 + Math.random() * 300 }),
  click: () => tone(660, 0.05, { type: 'triangle', vol: 0.08 }),
  open: () => { tone(520, 0.06, { type: 'triangle', vol: 0.08 }); tone(780, 0.08, { type: 'triangle', vol: 0.08, delay: 0.05 }); },
  pop: () => tone(900, 0.07, { vol: 0.07, slideTo: 1500 }),
  // Money leaving Ben's wallet: a cash register, then a sad little slide
  buy: () => {
    tone(1568, 0.12, { type: 'square', vol: 0.05 });
    tone(2093, 0.3, { type: 'square', vol: 0.05, delay: 0.09 });
    tone(392, 0.45, { type: 'triangle', vol: 0.09, slideTo: 196, delay: 0.42 });
  },
  crunch: () => { for (let i = 0; i < 3; i++) noise(0.05, { vol: 0.22, filter: 'highpass', freq: 1800 + Math.random() * 1500, delay: i * 0.06 }); },
  gulp: () => tone(300, 0.14, { vol: 0.2, slideTo: 130 }),
  ahh: () => noise(0.6, { vol: 0.06, filter: 'bandpass', freq: 1400, q: 0.8, slideTo: 700, attack: 0.08 }),
  sputter: () => { for (let i = 0; i < 6; i++) noise(0.07, { vol: 0.2, filter: 'lowpass', freq: 300, delay: i * 0.085 + Math.random() * 0.02 }); },
  rev: () => tone(40, 0.7, { type: 'sawtooth', vol: 0.18, slideTo: 95 }),
  cut: () => noise(0.12, { vol: 0.08, filter: 'bandpass', freq: 3000, q: 0.7, slideTo: 1200 }),
  // The big game: the stadium erupts and the commentator loses it.
  cheer: () => {
    if (!ctx) return;
    crowdRoar(1);
    commentary(true);
    setTimeout(() => { if (ctx) commentary(true); }, 1400);
  },
  // A woman says hi: a tense little stab
  gasp: () => { tone(622, 0.35, { type: 'sawtooth', vol: 0.05 }); tone(659, 0.35, { type: 'sawtooth', vol: 0.05 }); },
  panic: () => { for (let i = 0; i < 5; i++) tone(880 + i * 90, 0.09, { type: 'square', vol: 0.05, delay: i * 0.08 }); },
  done: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.25, { type: 'triangle', vol: 0.1, delay: i * 0.1 })),
  nag: () => { tone(440, 0.18, { type: 'square', vol: 0.05 }); tone(349, 0.3, { type: 'square', vol: 0.05, delay: 0.18 }); },
  door: () => { noise(0.12, { vol: 0.12, filter: 'lowpass', freq: 400 }); tone(90, 0.12, { vol: 0.15, delay: 0.02 }); },
  bump: () => { noise(0.25, { vol: 0.3, filter: 'lowpass', freq: 600 }); tone(70, 0.25, { vol: 0.3, slideTo: 40 }); },
  shower: (secs) => { noise(secs, { vol: 0.09, filter: 'highpass', freq: 2600, attack: 0.3 }); noise(secs, { vol: 0.05, filter: 'bandpass', freq: 900, q: 0.4, attack: 0.3 }); },
  skid: (amount = 1) => { noise(0.22, { vol: 0.05 + 0.09 * amount, filter: 'bandpass', freq: 1500 + Math.random() * 500, q: 5, slideTo: 1100 }); },
  plop: () => tone(240, 0.12, { vol: 0.16, slideTo: 80 }),
  splash: () => { noise(0.7, { vol: 0.5, filter: 'lowpass', freq: 2400, slideTo: 300 }); noise(0.25, { vol: 0.3, filter: 'highpass', freq: 3000 }); tone(180, 0.4, { vol: 0.25, slideTo: 50 }); },
  flush: () => { noise(1.8, { vol: 0.22, filter: 'lowpass', freq: 1600, slideTo: 180, attack: 0.05 }); tone(180, 1.2, { vol: 0.05, slideTo: 60, delay: 0.3 }); },
  key: () => noise(0.025, { vol: 0.07, filter: 'bandpass', freq: 2400 + Math.random() * 1200, q: 2 }),
  dig: () => { noise(0.16, { vol: 0.22, filter: 'lowpass', freq: 500 }); noise(0.22, { vol: 0.1, filter: 'bandpass', freq: 2600, q: 2, slideTo: 1200, delay: 0.02 }); tone(70, 0.14, { vol: 0.16, slideTo: 40 }); },
  toss: () => { noise(0.3, { vol: 0.09, filter: 'bandpass', freq: 900, q: 0.8, slideTo: 300, delay: 0.05 }); },
  loot: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.3, { type: 'triangle', vol: 0.08, delay: i * 0.07 })),
  heart: () => [659, 880, 1319].forEach((f, i) => tone(f, 0.35, { vol: 0.07, delay: i * 0.09 })),
  yelp: () => { tone(500, 0.35, { type: 'sawtooth', vol: 0.07, slideTo: 1300 }); tone(1300, 0.4, { type: 'sawtooth', vol: 0.05, slideTo: 700, delay: 0.33 }); },
  thud: () => { noise(0.18, { vol: 0.28, filter: 'lowpass', freq: 350 }); tone(90, 0.2, { vol: 0.25, slideTo: 45 }); },
  jump: () => { tone(220, 0.22, { vol: 0.09, slideTo: 520 }); noise(0.15, { vol: 0.05, filter: 'bandpass', freq: 900, slideTo: 2200 }); },
  // A car horn: two detuned square notes, a little nasal.
  honk: (vol = 1) => { for (const f of [392, 494]) tone(f, 0.38, { type: 'square', vol: 0.035 * vol, attack: 0.01 }); },
  // A bullet punching sheet metal.
  clank: () => { tone(1900 + Math.random() * 900, 0.09, { type: 'triangle', vol: 0.09, slideTo: 900 }); noise(0.06, { vol: 0.12, filter: 'highpass', freq: 3000 }); },
  shot: () => { noise(0.16, { vol: 0.4, filter: 'bandpass', freq: 1800, q: 0.6, slideTo: 300 }); tone(160, 0.12, { vol: 0.3, slideTo: 50 }); },
  shotgun: () => { noise(0.32, { vol: 0.55, filter: 'lowpass', freq: 2600, slideTo: 200 }); tone(110, 0.22, { vol: 0.4, slideTo: 38 }); },
  whoosh: () => { noise(0.9, { vol: 0.3, filter: 'bandpass', freq: 500, q: 0.7, slideTo: 2600, attack: 0.03 }); tone(90, 0.3, { vol: 0.25, slideTo: 40 }); },
  boom: () => { noise(1.4, { vol: 0.7, filter: 'lowpass', freq: 900, slideTo: 60 }); tone(70, 0.9, { vol: 0.55, slideTo: 24 }); noise(0.25, { vol: 0.4, filter: 'highpass', freq: 2500 }); },
  holster: () => noise(0.08, { vol: 0.12, filter: 'bandpass', freq: 1400, q: 1.5 }),
  gameOver: () => [392, 370, 349, 262].forEach((f, i) => tone(f, 0.5, { type: 'triangle', vol: 0.1, delay: i * 0.3 })),
};
