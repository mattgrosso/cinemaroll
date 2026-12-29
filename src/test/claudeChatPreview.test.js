import { describe, it, expect, vi, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import axios from 'axios';
import MoviePreview from '@/components/MoviePreview.vue';
import { buildPreviewPrompt, claudeChatUrl } from '../assets/javascript/claudeChat.js';

vi.mock('axios', () => ({ default: { get: vi.fn() } }));

// "Talk it over" before seeing it: the unseen-film sheet opens Claude for
// spoiler-free context, never a guess at whether I'll like it (report
// 2026-12-29: "I don't need to like guess at what my rating's gonna be").

describe('buildPreviewPrompt', () => {
  const prompt = buildPreviewPrompt({ title: 'Bicycle Thieves', year: '1948', directors: ['Vittorio De Sica'], leads: ['Lamberto Maggiorani'], genres: ['Drama'] });

  it('asks for no spoilers, the context of its making and reception, and what to watch for', () => {
    expect(prompt).toContain('I have not seen it yet');
    expect(prompt).toContain('No spoilers past the setup');
    expect(prompt).toContain('when and how it was made');
    expect(prompt).toContain('who made it and what they were after');
    expect(prompt).toContain('film history');
    expect(prompt).toContain('how people received it');
    expect(prompt).toContain('things to watch for');
    expect(prompt).not.toContain('I have seen it');
  });

  it('never asks whether the film is for me or carries my scores', () => {
    expect(prompt).not.toMatch(/is for me|is this for me|my scores|bounce off/i);
    expect(prompt).not.toMatch(/films I have rated/);
  });

  it('stays a short link', () => {
    expect(claudeChatUrl(prompt).length).toBeLessThan(3000);
  });
});

describe('MoviePreview: Talk it over', () => {
  afterEach(() => vi.restoreAllMocks());

  it('opens Claude asking for context on the unseen film, without my scores', async () => {
    axios.get.mockImplementation((url) => url.includes('/watch/providers')
      ? Promise.resolve({ data: { results: {} } })
      : Promise.resolve({ data: {
        id: 7001, title: 'Inland Empire', release_date: '2006-09-06', genres: [{ id: 9648, name: 'Mystery' }],
        credits: { crew: [{ id: 5602, job: 'Director', name: 'David Lynch' }], cast: [{ id: 6972, name: 'Laura Dern', order: 0 }] }
      } }));
    const rating = { date: '2020-01-01', love: 9, overall: 9, stickiness: 8, story: 9, direction: 9, imagery: 9, performance: 9, soundtrack: 9 };
    const rankedLibrary = [{ dbKey: 'a', movie: { id: 1, title: 'Blue Velvet', release_date: '1986-09-19', crew: [{ id: 5602, job: 'Director', name: 'David Lynch' }], cast: [], genres: [] }, ratings: [rating] }];
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const wrapper = mount(MoviePreview, {
      props: { movie: { id: 7001, title: 'Inland Empire' } },
      global: { stubs: { teleport: true }, mocks: { $store: { getters: { filmClubProfiles: {}, rankedLibrary } } } }
    });
    await flushPromises();
    await wrapper.find('.mp-talk').trigger('click');
    expect(open).toHaveBeenCalledTimes(1);
    const url = open.mock.calls[0][0];
    expect(url.startsWith('https://claude.ai/new?q=')).toBe(true);
    const text = decodeURIComponent(url.split('?q=')[1]);
    expect(text).toContain('I am about to watch Inland Empire (2006), directed by David Lynch.');
    expect(text).not.toContain('Blue Velvet');
    expect(text).toContain('when and how it was made');
    expect(text).toContain('It stars Laura Dern.');
  });
});
