import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

// Matt, 2026-12-13, after Talk it over: "I had just written it, but I would
// love to have that be part of the conversation." The sweep reads the feed
// every six hours; the film page now asks for one itself.
const post = vi.fn();
vi.mock('../utils/letterboxdRequest.js', () => ({ postToLetterboxd: (...args) => post(...args) }));

describe('freshenMyLetterboxd', () => {
  beforeEach(() => { vi.resetModules(); post.mockReset(); });

  it('asks for my diary only, and at most once every two minutes', async () => {
    const { freshenMyLetterboxd, FRESHEN_MS } = await import('../utils/letterboxdData.js');
    post.mockResolvedValue({ data: { count: 50, tmdbIds: [265189, '824'] } });
    expect(await freshenMyLetterboxd({ now: 1000 })).toEqual([265189, 824]);
    expect(post).toHaveBeenCalledWith('/sync', { reviewsOnly: true });
    expect(await freshenMyLetterboxd({ now: 1000 + FRESHEN_MS - 1 })).toEqual([]);
    expect(post).toHaveBeenCalledTimes(1);
    await freshenMyLetterboxd({ now: 1000 + FRESHEN_MS });
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('never throws: a failed or refused sync is just nothing new', async () => {
    const { freshenMyLetterboxd } = await import('../utils/letterboxdData.js');
    post.mockRejectedValueOnce(new Error('offline'));
    expect(await freshenMyLetterboxd({ now: 1 })).toEqual([]);
    post.mockResolvedValueOnce({ data: { error: 'Set your Letterboxd username first' } });
    expect(await freshenMyLetterboxd({ now: 10 ** 9 })).toEqual([]);
  });

  it('the Lambda skips the whole-table film read when asked for reviews only', () => {
    const lambda = readFileSync('aws-lambda/newsletter.js', 'utf8');
    const quiet = lambda.indexOf('if (syncBody.reviewsOnly)');
    expect(quiet).toBeGreaterThan(0);
    expect(quiet).toBeLessThan(lambda.indexOf("await dbGet('letterboxdFilms')", quiet - 2000));
    expect(lambda.indexOf("await dbGet('letterboxdFilms')", quiet - 2000)).toBeGreaterThan(quiet);
  });

  it('the film page freshens on open and on coming back to the front', () => {
    const page = readFileSync('src/components/MovieDetail.vue', 'utf8');
    expect(page).toMatch(/this\.freshenLetterboxd\(\);\s*letterboxdFilm\(/);
    expect(page).toMatch(/addEventListener\('visibilitychange', this\.freshenLetterboxd\)/);
    expect(page).toMatch(/removeEventListener\('visibilitychange', this\.freshenLetterboxd\)/);
  });
});
