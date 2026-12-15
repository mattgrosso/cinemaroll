import { describe, it, expect, vi, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import axios from 'axios';
import MoviePreview from '@/components/MoviePreview.vue';
import { tasteFor, tasteLines, buildPreviewPrompt, claudeChatUrl, TASTE_CAPS } from '../assets/javascript/claudeChat.js';

vi.mock('axios', () => ({ default: { get: vi.fn() } }));

// "Talk it over" before seeing it (2026-12-15): the unseen-film sheet opens
// Claude with no spoilers and my scores for nearby films, so it can say
// honestly whether the film is for me.

const person = (id, name) => ({ id, name });
const entry = (title, year, { directors = [], cast = [], genres = [] } = {}, score = '8.00', rank = '') => ({ title, year, directors, cast, genres, score, rank });

describe('tasteFor', () => {
  const lynch = person(5602, 'David Lynch');
  const laura = person(6972, 'Laura Dern');
  const library = [
    entry('Mulholland Drive', '2001', { directors: [lynch], cast: [person(1, 'Naomi Watts')], genres: ['Mystery'] }, '9.40', '3rd'),
    entry('Blue Velvet', '1986', { directors: [lynch], cast: [laura], genres: ['Thriller'] }, '8.90', '12th'),
    entry('Jurassic Park', '1993', { directors: [person(488, 'Steven Spielberg')], cast: [laura], genres: ['Adventure'] }, '8.10', '80th'),
    entry('Marriage Story', '2019', { cast: [{ name: 'laura dern' }], genres: ['Drama'] }, '7.20', '300th'),
    entry('Chinatown', '1974', { genres: ['Mystery', 'Drama'] }, '9.10', '5th'),
    entry('The Conversation', '1974', { genres: ['Drama'] }, '8.70', '20th'),
    entry('Twin Peaks: Fire Walk with Me', '1992', { directors: [lynch], cast: [], genres: ['Mystery'] }, '7.00', '400th')
  ];

  it('finds the director by id, the leads by id or name, and never lists a film twice', () => {
    const taste = tasteFor({ film: { year: '1990', directors: [lynch], leads: [laura], genres: ['Mystery'] }, library });
    expect(taste.byDirector.map((e) => e.title)).toEqual(['Mulholland Drive', 'Blue Velvet', 'Twin Peaks: Fire Walk with Me']);
    // Blue Velvet already counted for Lynch; Marriage Story matched by name.
    expect(taste.byLead.map((e) => e.title)).toEqual(['Jurassic Park', 'Marriage Story']);
    // Genre and decade would be Twin Peaks (already used); then genre alone: Chinatown. The Conversation shares neither.
    expect(taste.alike.map((e) => e.title)).toEqual(['Chinatown']);
  });

  it('is capped so the message fits in a link', () => {
    const big = Array.from({ length: 50 }, (_, i) => entry(`Film ${i}`, '1990', { directors: [lynch], cast: [laura, person(9, 'B'), person(10, 'C'), person(11, 'D')], genres: ['Mystery'] }));
    const taste = tasteFor({ film: { year: '1990', directors: [lynch], leads: [laura, person(9, 'B'), person(10, 'C'), person(11, 'D')], genres: ['Mystery'] }, library: big });
    expect(taste.byDirector.length).toBe(Math.min(TASTE_CAPS.perDirector, TASTE_CAPS.director));
    expect(taste.byLead.length).toBeLessThanOrEqual(TASTE_CAPS.lead);
    expect(new Set(taste.byLead.map((e) => e.person)).size).toBe(TASTE_CAPS.leads);
    expect(taste.alike.length).toBe(TASTE_CAPS.alike);
    const long = 'A Very Long Film Title That Goes On And On For A While';
    const wide = big.map((e) => ({ ...e, title: long }));
    const prompt = buildPreviewPrompt({ title: long, year: '1990', directors: ['David Lynch'], leads: ['Laura Dern', 'B', 'C'], genres: ['Mystery'], taste: tasteFor({ film: { year: '1990', directors: [lynch], leads: [laura, person(9, 'B'), person(10, 'C')], genres: ['Mystery'] }, library: wide }), libraryCount: 1500 });
    expect(claudeChatUrl(prompt).length).toBeLessThan(7000);
  });

  it('says nothing about taste when the library has nothing near the film', () => {
    expect(tasteLines(tasteFor({ film: { year: '1950', genres: ['Western'] }, library }))).toBe('');
  });
});

describe('buildPreviewPrompt', () => {
  it('asks for no spoilers, an honest verdict from my scores, and what to watch for', () => {
    const prompt = buildPreviewPrompt({
      title: 'Inland Empire', year: '2006', directors: ['David Lynch'], leads: ['Laura Dern'], genres: ['Mystery'],
      taste: { byDirector: [{ person: 'David Lynch', title: 'Blue Velvet', year: '1986', score: '8.90', rank: '12th' }], byLead: [], alike: [] },
      libraryCount: 1509
    });
    expect(prompt).toContain('I have not seen it yet');
    expect(prompt).toContain('No spoilers past the setup');
    expect(prompt).toContain('David Lynch: Blue Velvet (1986): 8.90, 12th');
    expect(prompt).toContain('out of the 1,509 films I have rated');
    expect(prompt).toContain('whether this is for me');
    expect(prompt).toContain('what should I watch for');
    expect(prompt).not.toContain('I have seen it');
  });
});

describe('MoviePreview: Talk it over', () => {
  afterEach(() => vi.restoreAllMocks());

  it('opens Claude with the unseen film and my scores for its director', async () => {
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
    expect(text).toContain('I am thinking about watching Inland Empire (2006), directed by David Lynch.');
    expect(text).toMatch(/David Lynch: Blue Velvet \(1986\): \d+\.\d\d, 1st/);
    expect(text).toContain('It stars Laura Dern.');
  });
});
