import { describe, it, expect } from 'vitest';
import { stickinessVerdict } from '@/assets/javascript/stickinessVerdict.js';

// Report 2026-12-26: told only after the lock, and only in words.
describe('stickinessVerdict', () => {
  it('calls a change the two shown decimals cannot see "didn\'t move"', () => {
    expect(stickinessVerdict(7.4321, 7.4341)).toEqual({ direction: 'same', text: "That didn't move its score." });
  });

  it('grades the size of a move each way', () => {
    expect(stickinessVerdict(7, 7.05).text).toBe('That nudged its score up a little.');
    expect(stickinessVerdict(7, 6.95).text).toBe('That nudged its score down a little.');
    expect(stickinessVerdict(7, 7.2).text).toBe('That raised its score a bit.');
    expect(stickinessVerdict(7, 6.8).direction).toBe('down');
    expect(stickinessVerdict(7, 7.5).text).toBe('That gave its score a real lift.');
    expect(stickinessVerdict(7, 6.5).text).toBe('That pulled its score down a fair way.');
  });

  it('never carries a number', () => {
    for (const after of [6.2, 6.9, 7, 7.1, 7.9]) {
      expect(stickinessVerdict(7, after).text).not.toMatch(/\d/);
    }
  });

  it('has nothing to say without both scores', () => {
    expect(stickinessVerdict(null, 7)).toBeNull();
    expect(stickinessVerdict(7, undefined)).toBeNull();
  });
});
