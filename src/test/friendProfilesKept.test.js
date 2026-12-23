import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('axios');
vi.mock('@sentry/vue');
vi.mock('@/assets/javascript/GetRating.js', () => ({ getRating: vi.fn(() => ({ calculatedTotal: 7 })) }));
const calls = vi.hoisted(() => []);
const dbValues = vi.hoisted(() => ({}));
vi.mock('firebase/database', () => ({
  serverTimestamp: () => ({ '.sv': 'timestamp' }),
  getDatabase: vi.fn(() => ({})),
  ref: vi.fn((db, path) => path),
  onValue: vi.fn(),
  set: vi.fn((path, value) => { calls.push(['set', path, value]); return Promise.resolve(); }),
  update: vi.fn((path, value) => { calls.push(['update', path, value]); return Promise.resolve(); }),
  query: vi.fn((t) => t),
  orderByChild: vi.fn(), orderByKey: vi.fn(), startAt: vi.fn(), limitToFirst: vi.fn(), push: vi.fn(() => ({ key: 'k' })),
  get: vi.fn((path) => { calls.push(['get', path]); return Promise.resolve({ val: () => (path in dbValues ? dbValues[path] : null) }); })
}));
vi.mock('firebase/app', () => ({ initializeApp: vi.fn(() => ({})) }));
vi.mock('firebase/auth', () => ({
  getAuth: vi.fn(), GoogleAuthProvider: vi.fn(), OAuthProvider: vi.fn(), signInWithPopup: vi.fn(), signInWithEmailAndPassword: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(), sendPasswordResetEmail: vi.fn(), sendEmailVerification: vi.fn(() => Promise.resolve()), signOut: vi.fn(),
  onAuthStateChanged: vi.fn((auth, callback) => { callback(null); return vi.fn(); })
}));
vi.mock('@/utils/pendingWriteQueue.js', () => ({
  listPendingWrites: vi.fn(() => Promise.resolve([])), removePendingWrite: vi.fn(), updatePendingWrite: vi.fn(),
  enqueueWrite: vi.fn((entry) => Promise.resolve({ id: 'queued-id', ...entry }))
}));
const snapshots = vi.hoisted(() => ({}));
vi.mock('@/utils/offlineStore.js', () => ({
  loadSnapshot: vi.fn((key, kind) => Promise.resolve(snapshots[`${key}/${kind}`] ?? null)),
  saveSnapshot: vi.fn((key, kind, data) => { snapshots[`${key}/${kind}`] = data; return Promise.resolve(); })
}));

// 2026-12-23: friends' profiles were kept only in memory, so every open of the
// app downloaded every friend's whole profile again (about 750 KB for Matt's
// ten), the largest read an open still made. They are kept on the phone now,
// and an open asks only for each one's stamp.
const ME = 'me-example-com';
const profile = (name, updatedAt) => ({ name, updatedAt, ratings: { 1: { r: 9 } } });
const gets = () => calls.filter(([k]) => k === 'get').map(([, p]) => p);
let store;
const launch = async () => {
  vi.resetModules();
  store = (await import('@/store/index.js')).default;
  store.commit('setDatabaseTopKey', ME);
  store.state.isOnline = true;
  store.state.socialEdges = { [ME]: { ann: true, bo: 'day' }, ann: { [ME]: true }, bo: { [ME]: 'day' } };
};
beforeEach(async () => {
  calls.length = 0;
  for (const k of Object.keys(dbValues)) delete dbValues[k];
  for (const k of Object.keys(snapshots)) delete snapshots[k];
  dbValues['social/profiles/ann'] = profile('Ann', 100);
  dbValues['social/profiles/ann/updatedAt'] = 100;
  dbValues['social/dayProfiles/bo'] = profile('Bo', 200);
  dbValues['social/dayProfiles/bo/updatedAt'] = 200;
  await launch();
});
afterEach(() => { vi.useRealTimers(); });

describe('friends’ profiles kept on the phone', () => {
  it('the next open shows the kept copies and reads only the stamps', async () => {
    await store.dispatch('fetchFriendProfiles');
    expect(gets().sort()).toEqual(['social/dayProfiles/bo', 'social/profiles/ann']);
    expect(snapshots[`${ME}/friendProfiles`].ann.name).toBe('Ann');

    await launch();
    calls.length = 0;
    await store.dispatch('fetchFriendProfiles');
    expect(store.state.socialFriendProfiles.bo.name).toBe('Bo');
    expect(gets().sort()).toEqual(['social/dayProfiles/bo/updatedAt', 'social/profiles/ann/updatedAt']);
  });

  it('a friend who logged something since is read again, and kept', async () => {
    await store.dispatch('fetchFriendProfiles');
    dbValues['social/profiles/ann'] = profile('Ann B', 150);
    dbValues['social/profiles/ann/updatedAt'] = 150;
    await launch();
    calls.length = 0;
    await store.dispatch('fetchFriendProfiles');
    expect(gets()).toContain('social/profiles/ann');
    expect(gets()).not.toContain('social/dayProfiles/bo');
    expect(store.state.socialFriendProfiles.ann.name).toBe('Ann B');
    expect(snapshots[`${ME}/friendProfiles`].ann.updatedAt).toBe(150);
  });

  it('callers that overlap on a cold start read each profile once', async () => {
    await Promise.all([store.dispatch('fetchFriendProfiles'), store.dispatch('fetchFriendProfiles'), store.dispatch('fetchFriendProfiles')]);
    expect(gets().filter((p) => p === 'social/profiles/ann')).toHaveLength(1);
  });
});
