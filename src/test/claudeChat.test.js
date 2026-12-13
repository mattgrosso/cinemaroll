import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildPrompt, claudeChatUrl, myTake, myReviews, REVIEW_ROOM } from '../assets/javascript/claudeChat.js';

// Matt, 2026-12-13: "a button on a movie details page that starts a Claude
// chat about the movie … gather as much discourse as it can … push back on my
// takes … but the conversation should be fun."
describe('Talk it over: the opening message', () => {
  const rating = { calculatedTotal: 5.1834, direction: 6, imagery: 8, story: 4, performance: 6, soundtrack: 5, love: 3, overall: 5, stickiness: 2 };

  it('names the film and says where I stand by my own scores', () => {
    const prompt = buildPrompt({ title: 'La Bola Negra', year: '2026', directors: ['Javier Ambrossi', 'Javier Calvo'], rating, rank: '1115th', watches: 1, lastWatched: 'Dec 13, 2026' });
    expect(prompt).toContain('La Bola Negra (2026), directed by Javier Ambrossi and Javier Calvo');
    expect(prompt).toContain('I scored it 5.18 out of 10, which puts it 1115th of everything I have rated.');
    expect(prompt).toContain('story 4/10');
    expect(prompt).toContain('how much it has stuck with me 2/5');
    expect(prompt).toContain('I last watched it on Dec 13, 2026.');
  });

  it('asks for the discourse, for honesty without a fight, for fun, and for short turns', () => {
    const prompt = buildPrompt({ title: 'Heat', rating });
    expect(prompt).toMatch(/search the web and gather as much of the discourse/);
    // Willing to disagree, not sent to find a fight (his note after the first chat).
    expect(prompt).toMatch(/Be honest with me rather than agreeable/);
    expect(prompt).toMatch(/do not go looking for a disagreement/);
    expect(prompt).not.toMatch(/Push back on me|defend myself/);
    expect(prompt).toMatch(/Keep it fun/);
    expect(prompt).toMatch(/Keep your turns short/);
    expect(prompt).toMatch(/Do not hand me a report/);
  });

  it('a film I have not rated asks me what I made of it', () => {
    expect(myTake({})).toBe('');
    expect(buildPrompt({ title: 'Heat', year: '1995' })).toContain('I have not rated it yet');
  });

  it('opens Claude with the message in the link, short enough to be one', () => {
    const prompt = buildPrompt({ title: 'Dr. Strangelove or: How I Learned to Stop Worrying and Love the Bomb', year: '1964', directors: ['Stanley Kubrick'], rating, rank: '3rd', watches: 4, lastWatched: 'Jan 1, 2026' });
    const url = claudeChatUrl(prompt);
    expect(url.startsWith('https://claude.ai/new?q=')).toBe(true);
    expect(decodeURIComponent(url.split('?q=')[1])).toBe(prompt);
    expect(url.length).toBeLessThan(4000);
  });

  // Matt, the same day: "include my letterbox review, so at least it has sort
  // of a start of my opinion".
  it('my Letterboxd reviews go in, newest first, as where my thinking starts', () => {
    const reviews = [
      { review: 'Older thoughts.', watchedDate: '2022-05-29' },
      { review: '  Loved the   ending,\nhated the middle. ', watchedDate: '2024-02-17' },
      { review: '', watchedDate: '2025-01-01' }
    ];
    const prompt = buildPrompt({ title: 'Titanic', year: '1997', rating, reviews });
    expect(prompt).toContain('newest first:\n(2024-02-17) "Loved the ending, hated the middle."\n(2022-05-29) "Older thoughts."');
    expect(prompt).toMatch(/put what I wrote next to the most interesting thing other people have said/);
    expect(buildPrompt({ title: 'Titanic', rating })).not.toMatch(/Letterboxd/);
    expect(buildPrompt({ title: 'Titanic', reviews })).toContain('I have not scored it yet.');
  });

  it('a very long review is cut at a word, and the link stays a link', () => {
    const long = Array.from({ length: 900 }, (_, i) => `word${i}`).join(' ');
    const text = myReviews([{ review: long, watchedDate: '2026-01-01' }, { review: 'An older one.', watchedDate: '2020-01-01' }]);
    expect(text).toMatch(/word\d+…"/);
    expect(text).not.toContain('An older one.');
    expect(text.length).toBeLessThan(REVIEW_ROOM + 250);
    const url = claudeChatUrl(buildPrompt({ title: 'Titanic', year: '1997', directors: ['James Cameron'], rating, rank: '3rd', watches: 2, lastWatched: 'Feb 17, 2024', reviews: [{ review: long, watchedDate: '2026-01-01' }] }));
    expect(url.length).toBeLessThan(7000);
  });

  it('is on the film page as a tile and as a band of the shell\'s column', () => {
    const page = readFileSync('src/components/MovieDetail.vue', 'utf8');
    expect(page).toMatch(/class="action-tile action-talk"[^>]*@click="talkItOver"/);
    expect(page).toContain("{ id: 'talk', label: 'Talk it over', icon: 'bi-chat-dots', action: () => this.talkItOver() }");
  });
});
