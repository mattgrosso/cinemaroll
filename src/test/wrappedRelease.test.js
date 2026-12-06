import { describe, it, expect } from 'vitest';
import { wrappedReleaseAt, wrappedIsOpen, wrappedOpensLabel } from '@/assets/javascript/wrapped.js';

// Report 2026-12-05: Natalie opened Wrapped on Dec 5 and saw her 2026 cards.
// A year's Wrapped opens at the start of Dec 31, local time.
describe('Wrapped release date', () => {
  const dec5 = new Date(2026, 11, 5, 22, 45).getTime();

  it('holds the current year on December 5', () => {
    expect(wrappedIsOpen(2026, dec5)).toBe(false);
  });

  it('leaves past years open', () => {
    expect(wrappedIsOpen(2025, dec5)).toBe(true);
    expect(wrappedIsOpen(2019, dec5)).toBe(true);
  });

  it('opens at the first moment of December 31', () => {
    expect(wrappedIsOpen(2026, new Date(2026, 11, 30, 23, 59, 59).getTime())).toBe(false);
    expect(wrappedIsOpen(2026, new Date(2026, 11, 31, 0, 0, 0).getTime())).toBe(true);
    expect(wrappedReleaseAt(2026).getTime()).toBe(new Date(2026, 11, 31).getTime());
  });

  it('labels the date for the pill', () => {
    expect(wrappedOpensLabel(2026)).toBe('Dec 31');
  });
});
