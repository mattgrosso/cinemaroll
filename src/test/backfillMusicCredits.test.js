import { describe, it, expect, vi } from 'vitest';
import {
  collectMoviesNeedingMusicCredits,
  fetchMusicCredits,
  mergeCrew,
  backfillMusicCredits
} from '@/assets/javascript/backfillMusicCredits.js';

const okResponse = (data) => Promise.resolve({ data });

describe('collectMoviesNeedingMusicCredits', () => {
  it('selects only films not yet checked, and skips placeholders', () => {
    const log = {
      never: { movie: { id: 1 } },
      checked: { movie: { id: 2, musicCrewChecked: true } },
      placeholder: { movie: { id: 'offline-abc', isPendingReconciliation: true } }
    };
    expect(collectMoviesNeedingMusicCredits(log).map((c) => c.dbKey)).toEqual(['never']);
    expect(collectMoviesNeedingMusicCredits(null)).toEqual([]);
  });
});

describe('fetchMusicCredits', () => {
  it('keeps only the score-as-"Music" and music supervisor credits', async () => {
    const fetchFn = vi.fn(() => okResponse({
      crew: [
        { job: 'Music Supervisor', name: 'Mary Ramos', department: 'Sound' },
        { job: 'Music', name: 'Tomoyasu Hotei' },
        { job: 'Music Editor', name: 'Jay B. Richardson' },
        { job: 'Director', name: 'Quentin Tarantino' }
      ]
    }));
    expect(await fetchMusicCredits(24, fetchFn)).toEqual([
      { job: 'Music Supervisor', name: 'Mary Ramos' },
      { job: 'Music', name: 'Tomoyasu Hotei' }
    ]);
    expect(fetchFn.mock.calls[0][0]).toContain('/movie/24/credits');
  });
});

describe('mergeCrew', () => {
  it('adds what is missing and never duplicates', () => {
    const crew = [{ job: 'Director', name: 'Q' }, { job: 'Music', name: 'H' }];
    expect(mergeCrew(crew, [{ job: 'Music', name: 'H' }, { job: 'Music Supervisor', name: 'M' }]))
      .toEqual([...crew, { job: 'Music Supervisor', name: 'M' }]);
    expect(mergeCrew(crew, [{ job: 'Music', name: 'H' }])).toBe(crew);
  });
});

describe('backfillMusicCredits', () => {
  it('writes the merged crew and the checked mark, and only the mark when nothing was added', async () => {
    const log = {
      a: { movie: { id: 1, crew: [{ job: 'Director', name: 'Q' }] } },
      b: { movie: { id: 2, crew: [{ job: 'Director', name: 'L' }] } }
    };
    const fetchFn = vi.fn((url) => okResponse({
      crew: url.includes('/movie/1/') ? [{ job: 'Music Supervisor', name: 'M' }] : []
    }));
    const written = [];
    const result = await backfillMusicCredits(log, async (batch) => { written.push(...batch); }, { fetchFn });

    expect(result).toEqual({ completed: 2, total: 2, failed: 0 });
    const byKey = Object.fromEntries(written.map((item) => [item.dbKey, item.fields]));
    expect(byKey.a).toEqual({
      crew: [{ job: 'Director', name: 'Q' }, { job: 'Music Supervisor', name: 'M' }],
      musicCrewChecked: true
    });
    expect(byKey.b).toEqual({ musicCrewChecked: true });
  });
});
