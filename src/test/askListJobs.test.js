// The phone's part of a list made on the server (2026-12-22): one packed copy
// of the library, and the last few lists kept on the device.
import { describe, it, expect } from 'vitest';
import { gunzipSync } from 'zlib';
import { gzipBase64, withRecent, RECENT_MAX, unfinished, rowsSignature, firstAskOf } from '@/utils/askListJobs.js';

describe('packing the library', () => {
  it('is gzip the server can read back', async () => {
    const text = JSON.stringify([{ id: 1, title: 'Heat', cast: Array.from({ length: 200 }, (_, i) => `Actor ${i}`) }]);
    const packed = await gzipBase64(text);
    expect(packed.length).toBeLessThan(text.length);
    expect(gunzipSync(Buffer.from(packed, 'base64')).toString('utf8')).toBe(text);
  });
});

describe('the recent lists', () => {
  it('newest first, one entry a job, at most five', () => {
    let recent = [];
    for (let i = 1; i <= 7; i++) recent = withRecent(recent, { id: `j${i}`, prompt: `ask ${i}`, status: 'working', createdAt: i });
    expect(recent.map((item) => item.id)).toEqual(['j7', 'j6', 'j5', 'j4', 'j3']);
    expect(recent).toHaveLength(RECENT_MAX);
    recent = withRecent(recent, { id: 'j5', prompt: 'ask 5', status: 'done', createdAt: 5, list: { title: 'Five', films: [] } });
    expect(recent.filter((item) => item.id === 'j5')).toEqual([{ id: 'j5', prompt: 'ask 5', status: 'done', createdAt: 5, asks: [], from: null, list: { title: 'Five', films: [] }, error: null }]);
  });

  it('only a queued or working job is unfinished', () => {
    expect(['queued', 'working', 'done', 'failed'].map((status) => unfinished({ status }))).toEqual([true, true, false, false]);
  });
});

describe('changing a list', () => {
  it('fingerprints the rows so a film rated since means sending them again', () => {
    const a = JSON.stringify([{ id: 1, score: 9.5 }]);
    expect(rowsSignature(a)).toBe(rowsSignature(a));
    expect(rowsSignature(a)).not.toBe(rowsSignature(JSON.stringify([{ id: 1, score: 9.4 }])));
  });

  it('remembers the asks, so Ask again asks the first one', () => {
    const [entry] = withRecent([], { id: 'j', prompt: 'make it 20', asks: ['my top 10'], from: { id: 'k', title: 'My top 10' }, status: 'done', list: { films: [] } });
    expect(entry.from).toEqual({ id: 'k', title: 'My top 10' });
    expect(firstAskOf(entry)).toBe('my top 10');
    expect(firstAskOf({ prompt: 'my top 10' })).toBe('my top 10');
  });
});
