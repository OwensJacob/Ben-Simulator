// The saved game, kept in the browser's localStorage (like a cookie, but with room for the
// whole run, and never sent anywhere).
const KEY = 'benSimulatorSave';
const VERSION = 1;

export function readSave() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || 'null');
    return d && d.v === VERSION ? d : null;
  } catch {
    return null;
  }
}

export function writeSave(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...data, v: VERSION, at: Date.now() }));
    return true;
  } catch {
    return false; // private browsing or storage full: the game just won't be saved
  }
}

export function clearSave() {
  try { localStorage.removeItem(KEY); } catch { /* nothing to clear */ }
}

// Loading from the pause menu reloads the page and continues from the save straight away.
const LOAD_FLAG = 'benSimulatorLoadNow';
export function loadOnNextStart() { try { sessionStorage.setItem(LOAD_FLAG, '1'); } catch { /* ignore */ } }
export function takeLoadFlag() {
  try {
    const on = sessionStorage.getItem(LOAD_FLAG) === '1';
    sessionStorage.removeItem(LOAD_FLAG);
    return on;
  } catch {
    return false;
  }
}
