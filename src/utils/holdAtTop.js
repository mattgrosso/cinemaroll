// Keeping Home at the top while a search sent from a film's page draws.
//
// Report 2026-12-14: tapping a film's year landed Home part-way down. The
// router leaves Home's scroll alone on the way back from a film (that is how
// Back returns you to where you were in the grid), and Home scrolled to the
// top once, before the results had drawn; anything that moved the page after
// that (the grid growing, the year row centring itself) stuck. So for a
// search handoff Home scrolls to the top now and again as the page settles,
// and stops the moment the reader touches, scrolls with a wheel or presses a
// key: a hold must never fight a finger.
import { scrollWindowTo } from './scrollWindowTo.js';

export const HOLD_AT_TOP_MS = [0, 120, 400, 900];

const STOP_EVENTS = ['touchstart', 'wheel', 'keydown', 'pointerdown'];

export function holdAtTop (times = HOLD_AT_TOP_MS) {
  const timers = [];
  let done = false;
  const release = () => {
    if (done) return;
    done = true;
    timers.forEach(clearTimeout);
    STOP_EVENTS.forEach((name) => window.removeEventListener(name, release, true));
  };
  STOP_EVENTS.forEach((name) => window.addEventListener(name, release, { capture: true, passive: true }));
  times.forEach((ms, index) => {
    timers.push(setTimeout(() => {
      if (done) return;
      scrollWindowTo(0);
      if (index === times.length - 1) release();
    }, ms));
  });
  return release;
}

// Where the year row should sit sideways so the chosen pill is in its middle.
// Only the row scrolls: scrollIntoView would scroll every box around the pill,
// the page included.
export function yearPillScrollLeft (row, pill) {
  const rowBox = row.getBoundingClientRect();
  const pillBox = pill.getBoundingClientRect();
  const left = row.scrollLeft + (pillBox.left - rowBox.left) - (row.clientWidth - pillBox.width) / 2;
  return Math.max(0, Math.round(left));
}
