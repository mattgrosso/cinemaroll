import { describe, it, expect, vi } from 'vitest';

// Report 2026-12-05: "I've watched 1509 movies, but when I sort my movies by
// rating and put the worst one first, my least favorite movie is listed as my
// 1549th favorite movie ... I have include shorts turned off." The overall
// rank counted every entry, shorts included. It now follows the setting.

vi.mock('@/services/ErrorLogService', () => ({
  default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), log: vi.fn(), setSignedInCheck: vi.fn() },
  setSignedInCheck: vi.fn(),
}));

const loadStore = async () => (await import('@/store/index.js')).default;

const film = (title, overall, runtime) => ({
  ratings: [{ date: '2026-01-15', love: overall, overall, story: overall, direction: overall, imagery: overall, stickiness: 3, performance: overall, soundtrack: overall }],
  movie: { id: title.length + overall, title, runtime },
});

const library = {
  best: film('Best Feature', 10, 120),
  shortGood: film('Good Short', 9, 12),
  middle: film('Middle Feature', 7, 95),
  shortBad: film('Bad Short', 2, 8),
  worst: film('Worst Feature', 3, 100),
};

describe('overall rank follows "Include short films"', () => {
  it('with shorts off, the worst feature ranks by the films you can see, and shorts have no rank', async () => {
    const store = await loadStore();
    store.commit('setMovieLog', library);
    store.commit('setDbLoaded', true);
    store.state.settings = { includeShorts: false };

    const ranks = store.getters.overallRankByDbKey;
    expect(ranks.get('best')).toBe(1);
    expect(ranks.get('middle')).toBe(2);
    expect(ranks.get('worst')).toBe(3); // was 5: two hidden shorts counted
    expect(ranks.has('shortGood')).toBe(false);
    expect(ranks.has('shortBad')).toBe(false);
  });

  it('with shorts on, shorts rank alongside everything else', async () => {
    const store = await loadStore();
    store.commit('setMovieLog', { ...library });
    store.commit('setDbLoaded', true);
    store.state.settings = { includeShorts: true };

    const ranks = store.getters.overallRankByDbKey;
    expect(ranks.get('worst')).toBe(4);
    expect(ranks.get('shortBad')).toBe(5);
    expect(ranks.size).toBe(5);
  });
});
