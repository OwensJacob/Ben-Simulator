// Pictures of keys and mouse buttons, used wherever the game names a control.

const MOUSE = {
  // Whole mouse with motion arrows
  move: '<path d="M3 12h3M2 12l2-2M2 12l2 2M27 12h-3M28 12l-2-2M28 12l-2 2" stroke="#ffd23c" stroke-width="1.6" fill="none" stroke-linecap="round"/>',
  // Left button lit
  left: '<path d="M15 3.2c-3.4 0-5.6 2.2-5.6 5.6V11H15Z" fill="#ffd23c"/>',
  // Right button lit
  right: '<path d="M15 3.2c3.4 0 5.6 2.2 5.6 5.6V11H15Z" fill="#ffd23c"/>',
  // Wheel lit, with up/down ticks
  wheel: '<rect x="13.4" y="5" width="3.2" height="6" rx="1.6" fill="#ffd23c"/><path d="M24 7l2-2 2 2M24 17l2 2 2-2" stroke="#ffd23c" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
};

/** An inline SVG mouse. `kind`: move | left | right | wheel. */
export function mouseIcon(kind) {
  return `<svg class="mouse" viewBox="0 0 30 24" aria-label="mouse ${kind}"><rect x="9.4" y="2.6" width="11.2" height="18.8" rx="5.6" fill="#2a2f3d" stroke="#aab2c8" stroke-width="1.4"/>`
    + `<path d="M9.4 11h11.2M15 2.6V11" stroke="#aab2c8" stroke-width="1.1"/>`
    + (kind === 'wheel' ? '' : '<rect x="14" y="5.4" width="2" height="4" rx="1" fill="#aab2c8"/>')
    + `${MOUSE[kind] ?? ''}</svg>`;
}

const WIDE = new Set(['Shift', 'Space', 'Esc', 'Enter', 'Tab']);

/** A single key cap. */
export function keycap(label) {
  return `<kbd class="key${WIDE.has(label) ? ' wide' : ''}">${label}</kbd>`;
}

/**
 * Key pictures for a control spec: tokens separated by spaces, e.g. "W A S D",
 * "mouse:left / F" ("/" reads as "or"), "Shift".
 */
export function keysHTML(spec) {
  return `<span class="keys">${spec.split(' ').map((t) => {
    if (t === '/') return '<i>or</i>';
    if (t.startsWith('mouse:')) return mouseIcon(t.slice(6));
    return keycap(t);
  }).join('')}</span>`;
}

/** The controls, in the order players need them. */
export const CONTROLS = [
  ['W A S D', 'Move', 'Walk / drive'],
  ['mouse:move', 'Look', 'Look around (click the game to capture the mouse)'],
  ['Shift', 'Jog', 'Jog (ugh)'],
  ['Space', 'Jump', 'Jump (on foot) / handbrake and drift (driving)'],
  ['E', 'Interact', 'Interact'],
  ['Q', 'Weapon', 'Switch weapon / put it away'],
  ['mouse:left / F', 'Fire', 'Fire'],
  ['mouse:wheel', 'Zoom', 'Zoom in and out'],
  ['M', null, 'Mute sound'],
  ['Esc', 'Pause', 'Pause / close a menu'],
];

/** Fill the corner hint with key pictures. */
export function renderHelp(el) {
  el.innerHTML = CONTROLS.filter((c) => c[1]).map(([spec, short]) => `<div>${keysHTML(spec.split(' / ')[0])}<span>${short}</span></div>`).join('');
}
