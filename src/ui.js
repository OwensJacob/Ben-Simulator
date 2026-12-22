// DOM HUD: stat bars, clock, toasts, prompts, menus and screen fades.
const $ = (id) => document.getElementById(id);

let menuOpen = false;
let fading = false;
let lastPrompt = null;

export const isBusy = () => menuOpen || fading;
export const isMenuOpen = () => menuOpen;

const BARS = [
  { key: 'fullness', label: 'Hunger', color: '#f0a33a' },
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

export function toast(text, kind = '') {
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
  const el = $('end');
  $('endTitle').textContent = title;
  $('endBody').textContent = body;
  el.classList.remove('hidden');
}
