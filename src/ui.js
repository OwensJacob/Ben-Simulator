// DOM HUD: stat bars, clock, toasts, prompts, menus and screen fades.
import { sfx } from './audio.js';
import benFaceUrl from './assets/ben-face.jpg';
import { keycap } from './keys.js';

const $ = (id) => document.getElementById(id);

let menuOpen = false;
let fading = false;
let lastPrompt = null;

export const isBusy = () => menuOpen || fading;
export const isMenuOpen = () => menuOpen;

const BARS = [
  { key: 'fullness', label: 'Hunger', color: '#f0a33a' },
  { key: 'bladder', label: 'Bladder', color: '#e8d44f' },
  { key: 'hygiene', label: 'Hygiene', color: '#5fd3c4' },
  { key: 'energy', label: 'Energy', color: '#4fb6e8' },
  { key: 'fun', label: 'Fun', color: '#8bd450' },
  { key: 'stress', label: 'Stress', color: '#e8574f', invert: true },
  { key: 'patience', label: "Parents' Patience", color: '#c58be8' },
];

export function initHUD() {
  const bars = $('bars');
  bars.innerHTML = '';
  for (const b of [...BARS, { key: 'anxiety', label: 'Woman Anxiety', color: '#ff5fa2' }]) {
    const row = document.createElement('div');
    row.className = 'bar-row';
    row.id = `row-${b.key}`;
    row.innerHTML = `<span class="bar-label">${b.label}</span><div class="bar"><div class="fill" id="bar-${b.key}" style="background:${b.color}"></div></div>`;
    bars.appendChild(row);
  }
}

export function updateHUD(S, info) {
  for (const b of BARS) {
    const v = S[b.key];
    const el = $(`bar-${b.key}`);
    el.style.width = `${v}%`;
    const bad = b.invert ? v > 75 : v < 20;
    el.parentElement.classList.toggle('warn', bad);
  }
  $('bar-anxiety').style.width = `${S.anxiety}%`;
  $('row-anxiety').style.display = S.anxiety > 1 ? '' : 'none';

  $('clock').textContent = `${info.dayName} ${info.time}`;
  $('dayinfo').textContent = S.daysTo40 > 0
    ? `Day ${S.dayCount} · ${S.daysTo40} days until 40`
    : 'Happy 40th, Ben';
  $('money').textContent = `$${S.money.toFixed(2)}`;
  $('status').innerHTML = info.status.map((s) => `<div>${s}</div>`).join('');
  $('objective').innerHTML = info.objectives.map((s) => `<div>${s}</div>`).join('');
}

/** The weather line under the clock. */
export function setWeather(info) {
  const el = $('weather');
  const text = `${info.icon} ${info.label}`;
  if (el && el.textContent !== text) el.textContent = text;
}

// ---- Speech bubbles ----
// Speakers are registered as functions returning a world position just above the head.
const speakers = {};
const bubbles = []; // { el, anchor }
let cam = null;

export function setSpeakers(map) { Object.assign(speakers, map); }

function onScreen(pos) {
  if (!cam) return null;
  const v = pos.clone().project(cam);
  if (v.z > 1 || Math.abs(v.x) > 0.96 || v.y > 0.8 || v.y < -0.96) return null;
  return v;
}

/** Shows text in a bubble above a character. Returns false if they are off screen. */
export function say(anchor, text) {
  if (!onScreen(anchor())) return false;
  let b = bubbles.find((x) => x.anchor === anchor);
  if (!b) {
    const el = document.createElement('div');
    el.className = 'bubble-stack';
    $('bubbles').appendChild(el);
    b = { el, anchor };
    bubbles.push(b);
  }
  const line = document.createElement('div');
  line.className = 'bubble';
  line.textContent = text;
  b.el.appendChild(line);
  sfx.pop();
  while (b.el.children.length > 2) b.el.firstChild.remove();
  const life = 3200 + text.length * 45;
  setTimeout(() => line.classList.add('out'), life);
  setTimeout(() => {
    line.remove();
    if (!b.el.children.length) {
      b.el.remove();
      const i = bubbles.indexOf(b);
      if (i >= 0) bubbles.splice(i, 1);
    }
  }, life + 400);
  return true;
}

/** Call every frame so bubbles follow their characters. */
export function updateBubbles(camera) {
  cam = camera;
  for (const b of bubbles) {
    const v = b.anchor().clone().project(camera);
    const hidden = v.z > 1;
    b.el.style.visibility = hidden ? 'hidden' : '';
    const x = Math.min(Math.max((v.x * 0.5 + 0.5) * window.innerWidth, 130), window.innerWidth - 130);
    const y = Math.max((-v.y * 0.5 + 0.5) * window.innerHeight, 70);
    b.el.style.transform = `translate(-50%, -100%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }
}

// ---------------- Speaker portraits for the popups ----------------
/** A small cartoon face as an SVG data URL. */
function face({ skin, hair, style = 'short', bg = '#3a4458', glasses, mustache, anime, eye = '#2a2018' }) {
  const back = {
    long: `<path d="M12 34 Q12 8 32 8 Q52 8 52 34 L54 60 L10 60 Z" fill="${hair}"/>`,
    twintails: `<ellipse cx="9" cy="38" rx="7" ry="17" fill="${hair}"/><ellipse cx="55" cy="38" rx="7" ry="17" fill="${hair}"/>`,
    bun: `<circle cx="32" cy="9" r="8" fill="${hair}"/>`,
  }[style] ?? '';
  const top = style === 'receding'
    ? `<path d="M15 30 Q13 16 22 15 Q20 22 21 28 Z M49 30 Q51 16 42 15 Q44 22 43 28 Z" fill="${hair}"/>`
    : anime
      ? `<path d="M14 32 Q12 9 32 9 Q52 9 50 32 L45 22 L41 31 L36 21 L31 31 L26 21 L21 31 L18 23 Z" fill="${hair}"/>`
      : `<path d="M14 30 Q12 10 32 10 Q52 10 50 30 Q44 18 32 18 Q20 18 14 30 Z" fill="${hair}"/>`;
  const eyes = anime
    ? `<ellipse cx="24" cy="35" rx="4.2" ry="5.4" fill="${eye}"/><ellipse cx="40" cy="35" rx="4.2" ry="5.4" fill="${eye}"/><circle cx="25.5" cy="33" r="1.6" fill="#fff"/><circle cx="41.5" cy="33" r="1.6" fill="#fff"/><ellipse cx="19" cy="42" rx="4" ry="2" fill="#ff9aa8" opacity=".7"/><ellipse cx="45" cy="42" rx="4" ry="2" fill="#ff9aa8" opacity=".7"/>`
    : `<circle cx="25" cy="34" r="2.4" fill="${eye}"/><circle cx="39" cy="34" r="2.4" fill="${eye}"/>`;
  const extras = (glasses ? `<g fill="none" stroke="#222" stroke-width="1.6"><circle cx="25" cy="34" r="5.5"/><circle cx="39" cy="34" r="5.5"/><path d="M30.5 34 H33.5"/></g>` : '')
    + (mustache ? `<path d="M24 44 Q32 39 40 44 Q32 46 24 44 Z" fill="${hair}"/>` : '');
  const mouth = mustache ? '' : `<path d="M27 45 Q32 ${anime ? 50 : 48} 37 45" fill="none" stroke="#7a3b2e" stroke-width="1.8" stroke-linecap="round"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${bg}"/>${back}<path d="M14 64 Q14 52 32 52 Q50 52 50 64 Z" fill="${hair === '#b5b5b5' ? '#7a2f2f' : '#55607a'}"/><ellipse cx="32" cy="34" rx="17" ry="19" fill="${skin}"/>${top}${eyes}${extras}${mouth}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
const PORTRAITS = {
  Ben: benFaceUrl,
  Mom: face({ skin: '#efc7a8', hair: '#a9a9a9', style: 'bun', bg: '#5a4470', eye: '#5a6e4a' }),
  Dad: face({ skin: '#e9bf9d', hair: '#b5b5b5', style: 'receding', glasses: true, mustache: true, bg: '#5a3a3a' }),
  Hana: face({ skin: '#f8d8c4', hair: '#ff8fc0', style: 'twintails', anime: true, eye: '#c2408a', bg: '#ffd6e8' }),
  Yuki: face({ skin: '#f8dccb', hair: '#6fa8ff', style: 'long', anime: true, eye: '#3a62c8', bg: '#d6e6ff' }),
  Woman: face({ skin: '#e8b894', hair: '#5a3018', style: 'long', bg: '#8a4a66' }),
  Barista: face({ skin: '#c68a62', hair: '#2a1a10', style: 'bun', bg: '#5a4030' }),
  Guy: face({ skin: '#d9a47c', hair: '#2a2018', bg: '#35584a' }),
  'Big Al': face({ skin: '#e2b08a', hair: '#3a3a3a', style: 'receding', mustache: true, bg: '#5a1f1f' }),
  Boss: face({ skin: '#f0c8a8', hair: '#6a6a6a', glasses: true, bg: '#2f3f66' }),
};
PORTRAITS['Boss email'] = PORTRAITS.Boss;

export function toast(text, kind = '') {
  // Lines written as `Name: "speech"` go to that character's bubble when they are in view.
  const m = /^(\w+): (.+)$/s.exec(text);
  if (m && speakers[m[1]]) {
    const body = /^"[^"]*"$/.test(m[2]) ? m[2].slice(1, -1) : m[2];
    if (say(speakers[m[1]], body)) return;
  }
  const box = $('toasts');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  // `Name: "speech"` from someone we have a face for gets a portrait and a name tag.
  const who = /^([A-Z][\w' ]{1,12}): (.+)$/s.exec(text);
  if (who && PORTRAITS[who[1]]) {
    el.classList.add('spoken');
    const img = document.createElement('img');
    img.src = PORTRAITS[who[1]];
    img.alt = '';
    const body = document.createElement('div');
    const name = document.createElement('b');
    name.textContent = who[1];
    const words = document.createElement('span');
    words.textContent = who[2];
    body.append(name, words);
    el.append(img, body);
  } else {
    el.textContent = text;
  }
  box.appendChild(el);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(() => el.classList.add('out'), 5200);
  setTimeout(() => el.remove(), 5800);
}

export function setPrompt(text) {
  if (text === lastPrompt) return;
  lastPrompt = text;
  const el = $('prompt');
  // A leading [E] is drawn as a key cap.
  const m = /^\[(\w+)\] (.*)$/.exec(text);
  el.textContent = m ? m[2] : text;
  if (m) el.insertAdjacentHTML('afterbegin', keycap(m[1]));
  el.style.display = text ? '' : 'none';
}

/**
 * options: [{ label, sub, disabled, act }]. Picking an option closes the
 * menu, then runs act (which may open another menu).
 */
export function menu(title, sub, options, leaveLabel = 'Leave') {
  menuOpen = true;
  sfx.open();
  setPrompt('');
  $('modalTitle').textContent = title;
  $('modalSub').textContent = sub || '';
  const list = $('modalOptions');
  list.innerHTML = '';
  const all = [...options, { label: leaveLabel, leave: true }];
  for (const o of all) {
    const btn = document.createElement('button');
    btn.className = o.leave ? 'opt leave' : 'opt';
    btn.disabled = !!o.disabled;
    btn.innerHTML = `<span class="opt-label">${o.label}</span>${o.sub ? `<span class="opt-sub">${o.sub}</span>` : ''}`;
    btn.onclick = () => {
      sfx.click();
      closeMenu();
      if (o.act) o.act();
    };
    list.appendChild(btn);
  }
  $('modal').classList.remove('hidden');
}

export function closeMenu() {
  menuOpen = false;
  $('modal').classList.add('hidden');
}

export function fade(mid) {
  fading = true;
  const f = $('fade');
  f.classList.add('on');
  setTimeout(() => {
    mid();
    f.classList.remove('on');
    setTimeout(() => { fading = false; }, 450);
  }, 450);
}

export function endScreen({ win, title, why, advice, stats }) {
  closeMenu();
  sfx.gameOver();
  const el = $('end');
  el.classList.toggle('win', !!win);
  $('endKicker').textContent = win ? 'Ben made it' : 'Game over';
  $('endTitle').textContent = title;
  $('endBody').textContent = why;
  $('endAdviceLabel').textContent = win ? 'What Ben could do better' : 'What Ben could do better';
  $('endAdvice').textContent = advice;
  const box = $('endStats');
  box.textContent = '';
  for (const [value, label] of stats) {
    const cell = document.createElement('div');
    const v = document.createElement('b');
    v.textContent = value;
    const l = document.createElement('span');
    l.textContent = label;
    cell.append(v, l);
    box.append(cell);
  }
  el.classList.remove('hidden');
}
