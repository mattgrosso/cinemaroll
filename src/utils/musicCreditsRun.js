// Runs the one-time music credits backfill (backfillMusicCredits.js) at most
// once at a time, from whichever music list opens first. Module-level, like
// letterboxdImportRun.js, so leaving the screen doesn't stop it and opening
// the other list joins the run instead of starting a second.
import { reactive } from 'vue';
import { backfillMusicCredits, collectMoviesNeedingMusicCredits } from '../assets/javascript/backfillMusicCredits.js';
import { writeMovieFieldBatch } from './movieFieldBatch.js';

export const musicCreditsRun = reactive({ status: 'idle', completed: 0, total: 0, failed: 0 });

let running = null;

export function musicCreditsWaiting (store) {
  return collectMoviesNeedingMusicCredits(store.state.movieLog).length;
}

/** Start (or join) the backfill. Resolves when it ends; never throws. */
export function ensureMusicCredits (store, { fetchFn } = {}) {
  if (running) return running;
  if (store.state.isOnline === false) return Promise.resolve(null);
  const total = musicCreditsWaiting(store);
  if (!total) return Promise.resolve(null);

  Object.assign(musicCreditsRun, { status: 'running', completed: 0, total, failed: 0 });
  running = backfillMusicCredits(
    store.state.movieLog,
    (batch) => writeMovieFieldBatch(store, batch, (item) => item.fields),
    {
      ...(fetchFn ? { fetchFn } : {}),
      onProgress: (progress) => Object.assign(musicCreditsRun, progress)
    }
  ).then((result) => {
    Object.assign(musicCreditsRun, { status: 'done', ...result });
    return result;
  }).catch(() => {
    Object.assign(musicCreditsRun, { status: 'done' });
    return null;
  }).finally(() => {
    running = null;
  });
  return running;
}

// Tests only.
export function resetMusicCreditsRun () {
  running = null;
  Object.assign(musicCreditsRun, { status: 'idle', completed: 0, total: 0, failed: 0 });
}
