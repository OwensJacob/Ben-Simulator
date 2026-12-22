// Pause menu (Escape) and the player's settings, which are remembered between visits.
import { sfx } from './audio.js';

const KEY = 'benSimulatorSettings';
const DEFAULTS = {
  master: 0.8, // 0..1
  music: 1,
  effectsVolume: 1,
  muted: false,
  effects: true, // ambient occlusion and bloom
  shadows: true,
  sensitivity: 1, // camera drag speed multiplier
  invertY: false,
  showHelp: true, // the controls hint in the corner
};

function load() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export const settings = load();

let paused = false;
let hooks = {};
let root;
let box;

export const isPaused = () => paused;

/** Change one setting, remember it, and tell the game to apply it. */
export function set(key, value) {
  settings[key] = value;
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch { /* private browsing: settings just won't persist */ }
  hooks.apply?.(settings);
}

const CONTROLS = [
  ['W A S D', 'Walk / drive'],
  ['Shift', 'Jog (ugh)'],
  ['Space', 'Jump (on foot) / brake (driving)'],
  ['Mouse', 'Look around (click the game to capture the mouse)'],
  ['Mouse wheel', 'Zoom'],
  ['E', 'Interact'],
  ['Esc', 'Pause / close a menu'],
  ['M', 'Mute sound'],
  ['Q', 'Switch weapon / put it away'],
  ['Left click / F', 'Fire'],
];

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(label, onClick, cls = 'opt') {
  const b = el('button', cls);
  b.append(el('span', 'opt-label', label));
  b.onclick = () => { sfx.click(); onClick(); };
  return b;
}

function slider(label, key, min, max, step, format) {
  const row = el('label', 'set-row');
  const value = el('span', 'set-value', format(settings[key]));
  const input = el('input');
  Object.assign(input, { type: 'range', min, max, step, value: settings[key] });
  input.oninput = () => {
    set(key, Number(input.value));
    value.textContent = format(settings[key]);
  };
  row.append(el('span', 'set-label', label), input, value);
  return row;
}

function toggle(label, key, invert = false) {
  const row = el('label', 'set-row');
  const input = el('input');
  input.type = 'checkbox';
  input.checked = invert ? !settings[key] : settings[key];
  input.onchange = () => { sfx.click(); set(key, invert ? !input.checked : input.checked); };
  row.append(el('span', 'set-label', label), input, el('span', 'set-value'));
  return row;
}

const percent = (v) => `${Math.round(v * 100)}%`;

function show(title, sub, children) {
  box.replaceChildren(el('h2', '', title), el('p', '', sub), ...children);
}

function mainView() {
  show('Paused', 'Ben appreciates the break.', [
    button('Resume', resume),
    button('Settings', settingsView),
    button('Controls', controlsView),
    button('Start over', confirmRestartView),
  ]);
}

function settingsView() {
  show('Settings', 'Saved automatically.', [
    el('h3', 'set-head', 'Sound'),
    toggle('Sound on', 'muted', true),
    slider('Master volume', 'master', 0, 1, 0.05, percent),
    slider('Music', 'music', 0, 1, 0.05, percent),
    slider('Sound effects', 'effectsVolume', 0, 1, 0.05, percent),
    el('h3', 'set-head', 'Graphics'),
    toggle('Lighting effects (turn off if the game runs slowly)', 'effects'),
    toggle('Shadows', 'shadows'),
    el('h3', 'set-head', 'Camera'),
    slider('Look sensitivity', 'sensitivity', 0.3, 2.5, 0.1, (v) => `${v.toFixed(1)}×`),
    toggle('Invert vertical look', 'invertY'),
    el('h3', 'set-head', 'Display'),
    toggle('Show the controls hint', 'showHelp'),
    button('Back', mainView, 'opt leave'),
  ]);
}

function controlsView() {
  const table = el('div', 'key-table');
  for (const [key, what] of CONTROLS) table.append(el('kbd', '', key), el('span', '', what));
  show('Controls', 'Everything Ben can be made to do.', [table, button('Back', mainView, 'opt leave')]);
}

function confirmRestartView() {
  show('Start over?', 'Ben goes back to day 1. This run is lost.', [
    button('Yes, start over', () => location.reload()),
    button('No, keep going', mainView, 'opt leave'),
  ]);
}

export function pause() {
  if (paused) return;
  paused = true;
  mainView();
  root.classList.remove('hidden');
  hooks.onPause?.();
}

export function resume() {
  if (!paused) return;
  paused = false;
  root.classList.add('hidden');
  hooks.onResume?.();
}

export function initPause(h) {
  hooks = h;
  root = document.getElementById('pause');
  box = root.querySelector('.modal-box');
  hooks.apply?.(settings);
}
