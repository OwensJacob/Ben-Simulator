// DOM HUD: stat bars, clock, toasts, prompts, menus and screen fades.
import { sfx } from './audio.js';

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
  el.textContent = text;
  box.appendChild(el);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(() => el.classList.add('out'), 5200);
  setTimeout(() => el.remove(), 5800);
}

export function setPrompt(text) {
  if (text === lastPrompt) return;
  lastPrompt = text;
  const el = $('prompt');
  el.textContent = text;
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

export function endScreen(title, body) {
  closeMenu();
  sfx.gameOver();
  const el = $('end');
  $('endTitle').textContent = title;
  $('endBody').textContent = body;
  el.classList.remove('hidden');
}
