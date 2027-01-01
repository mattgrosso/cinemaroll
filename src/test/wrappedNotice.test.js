import { describe, it, expect, beforeEach } from 'vitest';
import { createRequire } from 'node:module';
import {
  wrappedYearToAnnounce, viewingsIn, wrappedNoticeSignature, wrappedNoticeText,
  readWrappedSeen, markWrappedSeen, WRAPPED_SEEN_KEY
} from '@/assets/javascript/wrappedNotice.js';
import { NOTICE_ORDER, pickNotice } from '@/assets/javascript/homeNotices.js';
import { buildPushDigest } from '@/assets/javascript/pushDigest.js';

const require = createRequire(import.meta.url);
const { wrappedYearDue, shouldSendWrapped, wrappedLogCount, composeWrappedMessage } = require('../../aws-lambda/pushCadence.js');
const { fitNotification } = require('../../aws-lambda/pushFit.js');

// Report 2027-01-01 (Matt): "I was expecting my cinema roll wrapped to appear
// in my app this morning, but it did not arrive." It had opened on Dec 31 and
// said nothing. Then: "this needs to announce itself to everyone."
const local = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();
const film = (dates, runtime = 100) => ({ movie: { id: 1, runtime }, ratings: dates.map((date) => ({ date })) });

describe('Wrapped on Home', () => {
  it('announces a year from the day it opens for 31 days', () => {
    expect(wrappedYearToAnnounce(local(2026, 12, 30, 23))).toBe(null);
    expect(wrappedYearToAnnounce(local(2026, 12, 31, 0))).toBe(2026);
    expect(wrappedYearToAnnounce(local(2027, 1, 1, 8))).toBe(2026);
    expect(wrappedYearToAnnounce(local(2027, 1, 30, 23))).toBe(2026);
    expect(wrappedYearToAnnounce(local(2027, 1, 31, 0))).toBe(null);
    expect(wrappedYearToAnnounce(local(2027, 6, 1))).toBe(null);
  });

  it('counts the viewings in that year, rewatches included, shorts by the setting', () => {
    const entries = [
      film([local(2026, 3, 1), String(local(2026, 9, 1)), local(2025, 9, 1)]),
      film([local(2026, 5, 5)], 12),
      film([local(2024, 1, 1)]),
      { ratings: [{ date: local(2026, 1, 1) }] }
    ];
    expect(viewingsIn(entries, 2026)).toBe(2);
    expect(viewingsIn(entries, 2026, { includeShorts: true })).toBe(3);
    expect(viewingsIn(entries, 2023)).toBe(0);
  });

  it('is due on New Year’s morning for someone who watched films, until they open it', () => {
    const now = local(2027, 1, 1, 8);
    expect(wrappedNoticeSignature({ now, viewings: 214, seenYear: 0 })).toBe('2026');
    expect(wrappedNoticeSignature({ now, viewings: 214, seenYear: 2025 })).toBe('2026');
    expect(wrappedNoticeSignature({ now, viewings: 214, seenYear: 2026 })).toBe(null);
    expect(wrappedNoticeSignature({ now, viewings: 0, seenYear: 0 })).toBe(null);
    expect(wrappedNoticeSignature({ now: local(2027, 3, 1), viewings: 214, seenYear: 0 })).toBe(null);
    expect(wrappedNoticeText(2026, 1214)).toBe('You logged 1,214 viewings in 2026. Your year in films is ready to play.');
    expect(wrappedNoticeText(2026, 1)).toContain('1 viewing in');
  });

  it('takes its turn in Home’s one slot: after Showtimes, ahead of the newsletter and the chores', () => {
    expect(NOTICE_ORDER.indexOf('wrapped')).toBeGreaterThan(NOTICE_ORDER.indexOf('showtimes'));
    expect(NOTICE_ORDER.indexOf('wrapped')).toBeLessThan(NOTICE_ORDER.indexOf('newsletter'));
    expect(pickNotice({ wrapped: '2026', newsletter: '2027-W01', stickiness: 'stickiness' }, {}, local(2027, 1, 1))).toBe('wrapped');
  });

  describe('remembering it was opened', () => {
    beforeEach(() => localStorage.removeItem(WRAPPED_SEEN_KEY));

    it('keeps the newest year and never moves back', () => {
      expect(readWrappedSeen()).toBe(0);
      expect(markWrappedSeen(2026)).toBe(2026);
      expect(markWrappedSeen(2024)).toBe(2026);
      expect(readWrappedSeen()).toBe(2026);
    });

    it('tells the sweep through the digest, and says nothing when nothing was opened', () => {
      const base = { entries: [], settings: {}, getRating: () => null, now: local(2027, 1, 1) };
      expect(buildPushDigest({ ...base, wrappedSeenYear: 2026 }).wrappedSeenYear).toBe(2026);
      expect('wrappedSeenYear' in buildPushDigest({ ...base, wrappedSeenYear: 0 })).toBe(false);
      expect('wrappedSeenYear' in buildPushDigest(base)).toBe(false);
    });
  });
});

describe('Wrapped as a notification', () => {
  const NY = 'America/New_York';
  const utc = (y, m, d, h) => Date.UTC(y, m - 1, d, h);

  it('goes by the account’s own day: Dec 31 through Jan 30', () => {
    expect(wrappedYearDue(NY, utc(2026, 12, 31, 3))).toBe(null); // still Dec 30 in New York
    expect(wrappedYearDue(NY, utc(2026, 12, 31, 6))).toBe(2026);
    expect(wrappedYearDue(NY, utc(2027, 1, 1, 15))).toBe(2026);
    expect(wrappedYearDue(NY, utc(2027, 1, 30, 15))).toBe(2026);
    expect(wrappedYearDue(NY, utc(2027, 1, 31, 15))).toBe(null);
    expect(wrappedYearDue('Pacific/Auckland', utc(2026, 12, 30, 12))).toBe(2026); // already the 31st there
  });

  it('sends once, in waking hours, unless switched off or already opened', () => {
    const now = utc(2027, 1, 1, 15); // 10 AM in New York
    const ask = (more = {}) => shouldSendWrapped({ prefs: {}, now, tz: NY, localHour: 10, ...more });
    expect(ask()).toEqual({ send: true, reason: 'wrapped', year: 2026 });
    expect(ask({ announcedYear: 2026 }).send).toBe(false);
    expect(ask({ seenYear: 2026 })).toMatchObject({ send: false, reason: 'seen', year: 2026 });
    expect(ask({ announcedYear: 2025, seenYear: 2025 }).send).toBe(true);
    expect(ask({ localHour: 3 })).toMatchObject({ send: false, reason: 'outside-window' });
    expect(ask({ localHour: 21 }).send).toBe(false);
    expect(ask({ prefs: { enabled: false } }).send).toBe(false);
    expect(ask({ prefs: { wrapped: false } }).send).toBe(false);
    expect(shouldSendWrapped({ prefs: {}, now: utc(2027, 3, 1, 15), tz: NY, localHour: 10 }).send).toBe(false);
  });

  it('counts a year’s log entries from their keys, in the account’s own time', () => {
    const keys = [`${utc(2026, 6, 1, 12)}-abc`, `${utc(2027, 1, 1, 2)}-def`, `${utc(2025, 6, 1, 12)}-ghi`, 'not-a-key', `${utc(2027, 1, 1, 12)}-jkl`];
    expect(wrappedLogCount(keys, 2026, NY)).toBe(2); // 2 AM UTC on Jan 1 is still Dec 31 in New York
    expect(wrappedLogCount(keys, 2024, NY)).toBe(0);
    expect(wrappedLogCount(null, 2026, NY)).toBe(0);
  });

  it('fits the watch and opens that year’s cards', () => {
    const message = composeWrappedMessage(2026);
    expect(fitNotification(message)).toMatchObject({ title: message.title, body: message.body });
    expect(message.title.length).toBeLessThanOrEqual(24);
    expect(message.body.length).toBeLessThanOrEqual(60);
    expect(message.navigate).toBe('/year-in-review?year=2026');
  });
});
