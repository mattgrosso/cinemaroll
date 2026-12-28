// Reading a friend's feed, v2: the reader itself lives in
// src/assets/javascript/filmClubSyncReader.js so the push sweep runs the very
// same code (Film Club issue #7). The app's reads go through fetchWithTimeout.
import { refreshExternalFeed as refresh, feedFromSyncCache } from '../assets/javascript/filmClubSyncReader.js';
import { fetchWithTimeout } from './networkHealth.js';

export { feedFromSyncCache };

export function refreshExternalFeed ({ fetchFn = fetchWithTimeout, ...rest } = {}) {
  return refresh({ ...rest, fetchFn });
}
