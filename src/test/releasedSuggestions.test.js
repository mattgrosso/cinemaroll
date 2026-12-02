import { describe, it, expect } from 'vitest';
import { isReleased, ratableSuggestions } from '@/assets/javascript/releasedSuggestions.js';

// Bug report, 2026-12-02: "Suggest more movies to rate" offered Avengers:
// Doomsday, which hadn't come out yet. TMDB's popular list includes
// upcoming films; you can't rate what you haven't been able to see.
describe('releasedSuggestions', () => {
  const today = new Date(2026, 11, 2, 15, 0); // Dec 2, 2026, local

  it('keeps a film released before or on today', () => {
    expect(isReleased({ release_date: '1999-03-31' }, today)).toBe(true);
    expect(isReleased({ release_date: '2026-12-02' }, today)).toBe(true);
  });

  it('drops a film released after today', () => {
    expect(isReleased({ release_date: '2026-12-03' }, today)).toBe(false);
    expect(isReleased({ release_date: '2026-12-18' }, today)).toBe(false);
  });

  it('drops a film with no release date', () => {
    expect(isReleased({ release_date: '' }, today)).toBe(false);
    expect(isReleased({}, today)).toBe(false);
    expect(isReleased(null, today)).toBe(false);
  });

  it('drops unreleased and already-rated films from a TMDB page', () => {
    const page = [
      { id: 1, title: 'Avengers: Doomsday', release_date: '2026-12-18' },
      { id: 2, title: 'Rated already', release_date: '2010-01-01' },
      { id: 3, title: 'Fair game', release_date: '2024-06-01' },
      { id: 4, title: 'No date', release_date: '' }
    ];
    expect(ratableSuggestions(page, [2], today).map((m) => m.id)).toEqual([3]);
  });

  it('copes with a missing page', () => {
    expect(ratableSuggestions(undefined, [], today)).toEqual([]);
  });
});
