import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  wrapLines, layoutWrappedShare, posterBoxes, shareFooter, shareFileName,
  TONE_STOPS, toneStops, SHARE_WIDTH, SHARE_HEIGHT
} from '@/assets/javascript/wrappedShare.js';

// A stand-in for canvas measureText: every character half the font size wide.
const sizeOf = (spec) => Number(/(\d+)px/.exec(spec)[1]);
const measure = (text, spec) => text.length * sizeOf(spec) * 0.5;

const card = {
  key: 'best',
  kicker: 'Your best of 2026',
  big: '9.42',
  headline: 'The one you loved most this year was a long film with a long title.',
  detail: 'Seen twice, in a theater once. Nobody else in the club has seen it yet, which is their loss.',
  posters: [{ id: 1, title: 'One', poster_path: '/one.jpg' }]
};

describe('wrapping words to a line', () => {
  it('keeps every line inside the width and every word', () => {
    const text = 'the quick brown fox jumps over the lazy dog again and again';
    const lines = wrapLines(text, 200, measure, '20px x');
    expect(lines.length).toBeGreaterThan(1);
    lines.forEach((line) => expect(measure(line, '20px x')).toBeLessThanOrEqual(200));
    expect(lines.join(' ')).toBe(text);
  });

  it('breaks one word wider than the line instead of running off the picture', () => {
    const lines = wrapLines('Supercalifragilistic', 100, measure, '20px x');
    expect(lines.join('')).toBe('Supercalifragilistic');
    lines.forEach((line) => expect(measure(line, '20px x')).toBeLessThanOrEqual(100));
  });

  it('nothing for nothing', () => {
    expect(wrapLines('', 100, measure, '20px x')).toEqual([]);
    expect(wrapLines(null, 100, measure, '20px x')).toEqual([]);
  });
});

describe('laying out a card as a picture', () => {
  it('is phone-story shaped', () => {
    const layout = layoutWrappedShare(card, { year: 2026, measure });
    expect([layout.width, layout.height]).toEqual([1080, 1920]);
  });

  it("carries the card's words in order, and the Cinema Roll line last", () => {
    const layout = layoutWrappedShare(card, { year: 2026, measure });
    const text = layout.ops.filter((op) => op.type === 'text').map((op) => op.text).join(' ');
    expect(text.startsWith('YOUR BEST OF 2026 9.42 The one you loved')).toBe(true);
    expect(text).toContain('their loss.');
    expect(layout.ops.at(-1).text).toBe('Cinema Roll · 2026 Wrapped');
  });

  it('has none of the deck controls on it', () => {
    const layout = layoutWrappedShare({ ...card, final: true }, { year: 2026, measure });
    const text = layout.ops.map((op) => op.text || '').join(' ');
    expect(text).not.toMatch(/Tap to go on|See the full page|Watch again|Share/);
  });

  it('keeps everything on the picture, top to bottom with nothing overlapping', () => {
    const layout = layoutWrappedShare({ ...card, photo: '/p.jpg', posters: card.posters.concat(card.posters, card.posters) }, { year: 2026, measure });
    let bottom = 0;
    layout.ops.forEach((op) => {
      const height = op.type === 'text' ? op.size : op.type === 'photo' ? op.size : op.height;
      const width = op.type === 'text' ? measure(op.text, op.font) : op.type === 'photo' ? op.size : op.width;
      const left = op.type === 'text' ? op.x - width / 2 : op.x;
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left + width).toBeLessThanOrEqual(SHARE_WIDTH);
      expect(op.y).toBeGreaterThanOrEqual(0);
      expect(op.y + height).toBeLessThanOrEqual(SHARE_HEIGHT);
      if (op.type !== 'poster' || op.x === layout.ops.find((o) => o.type === 'poster').x) {
        expect(op.y).toBeGreaterThanOrEqual(bottom);
        bottom = op.y + height;
      }
    });
  });

  it('centres a short card rather than hanging it from the top', () => {
    const layout = layoutWrappedShare({ key: 'intro', kicker: 'Your year', big: '2026', headline: '90 films.' }, { year: 2026, measure });
    expect(layout.ops[0].y).toBeGreaterThan(500);
  });

  it('draws one poster large and up to three side by side', () => {
    expect(posterBoxes(1).width).toBeGreaterThan(posterBoxes(2).width);
    const three = { ...card, posters: [1, 2, 3, 4].map((id) => ({ id, title: `T${id}`, poster_path: null })) };
    const posters = layoutWrappedShare(three, { year: 2026, measure }).ops.filter((op) => op.type === 'poster');
    expect(posters).toHaveLength(3);
    expect(posters[0].title).toBe('T1');
    expect(posters[0].path).toBeNull();
  });

  it("uses the card's own colour for the big number, gold otherwise", () => {
    const gold = layoutWrappedShare(card, { year: 2026, measure }).ops.find((op) => op.text === '9.42');
    expect(gold.color).toBe('#ffc107');
    const own = layoutWrappedShare({ ...card, color: '#7fd1ff' }, { year: 2026, measure }).ops.find((op) => op.text === '9.42');
    expect(own.color).toBe('#7fd1ff');
  });

  it('a long big line is set smaller', () => {
    const ops = layoutWrappedShare({ ...card, big: 'The Night Owl Completist' }, { year: 2026, measure }).ops;
    const big = ops.find((op) => op.text.startsWith('The Night'));
    expect(big.size).toBeLessThan(190);
  });
});

describe('the picture matches the card on screen', () => {
  it('has the same six tones as the deck, in order', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/components/WrappedDeck.vue'), 'utf8');
    const fromCss = [...css.matchAll(/\.wrapped-tone-(\d) \{ background: linear-gradient\(160deg, (#\w+) 0%, (#\w+) 60%, (#\w+) 100%\); \}/g)]
      .map((m) => [m[2], m[3], m[4]]);
    expect(fromCss).toEqual(TONE_STOPS);
    expect(toneStops(7)).toEqual(TONE_STOPS[1]);
  });
});

describe('names', () => {
  it('footer and file name', () => {
    expect(shareFooter(2026)).toBe('Cinema Roll · 2026 Wrapped');
    expect(shareFileName({ key: 'boxOffice' }, 2026)).toBe('cinemaroll-2026-wrapped-boxoffice.png');
  });
});
