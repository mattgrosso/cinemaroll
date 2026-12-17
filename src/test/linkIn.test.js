import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseLinkTarget, linkDestination, isReturnablePath, rememberReturn, takeReturn } from '../utils/linkIn.js';

function memoryStorage () {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k)
  };
}

describe('links in from other sites (public/developers.html)', () => {
  it('reads a TMDB id or an IMDb id, and nothing else', () => {
    expect(parseLinkTarget({ id: '603', source: 'tmdb' })).toEqual({ tmdbId: '603' });
    expect(parseLinkTarget({ id: 'tt0133093', source: 'imdb' })).toEqual({ imdbId: 'tt0133093' });
    expect(parseLinkTarget({ id: '0133093', source: 'imdb' })).toBeNull();
    expect(parseLinkTarget({ id: 'tt0133093', source: 'tmdb' })).toBeNull();
    expect(parseLinkTarget({ id: '<script>', source: 'tmdb' })).toBeNull();
    expect(parseLinkTarget({})).toBeNull();
  });

  it('film opens your page when you have logged it, otherwise the log screen; log always logs', () => {
    expect(linkDestination('film', '603', true)).toEqual({ path: '/movie/603' });
    expect(linkDestination('film', '603', false)).toEqual({ rate: true });
    expect(linkDestination('log', '603', true)).toEqual({ rate: true });
  });

  it('only in-app paths come back after sign-in', () => {
    expect(isReturnablePath('/log/603')).toBe(true);
    expect(isReturnablePath('/watchlist?tab=years')).toBe(true);
    for (const bad of ['/', '/login', '/login?testToken=x', '/native-signin', '//evil.example', 'https://evil.example', null]) {
      expect(isReturnablePath(bad)).toBe(false);
    }
  });

  it('remembers a link once, for half an hour', () => {
    const storage = memoryStorage();
    rememberReturn('/film/imdb/tt0133093', { storage, now: 1000 });
    expect(takeReturn({ storage, now: 2000 })).toBe('/film/imdb/tt0133093');
    expect(takeReturn({ storage, now: 3000 })).toBeNull();

    rememberReturn('/log/603', { storage, now: 0 });
    expect(takeReturn({ storage, now: 31 * 60 * 1000 })).toBeNull();
  });

  it('the router offers both kinds of link for both ids, and sign-in uses the remembered one', () => {
    const router = readFileSync('src/router/index.js', 'utf8');
    expect(router).toMatch(/\['film', 'log'\]\.flatMap/);
    expect(router).toMatch(/\/\$\{mode\}\/imdb\/:id/);
    expect(router).toMatch(/rememberReturn\(to\.fullPath\)/);
    const store = readFileSync('src/store/index.js', 'utf8');
    expect(store).toMatch(/pushRoute\(takeReturn\(\) \|\| '\/'\)/);
  });
});
