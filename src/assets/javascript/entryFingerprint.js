// The latest viewing's fingerprint for one library entry, read from the store.
// Shared by the glyph behind the score (ScoreFingerprint) and the Fingerprint
// row's closed summary (MovieDetail), so the two can never disagree.
import { fingerprintOf, latestRating, libraryNorms, isImportedRating } from './ratingFingerprint.js';
import { withoutShorts, includeShortsSetting } from './shorts.js';

export const entryFingerprint = (entry, store) => {
  const rating = latestRating(entry);
  const weights = store?.state?.weights;
  // A Letterboxd import scores every criterion alike: it has no shape.
  if (!rating || !weights || isImportedRating(rating)) return null;
  const library = withoutShorts(store.getters.allMediaAsArray, includeShortsSetting(store.state));
  return fingerprintOf(rating, libraryNorms(library), (key) => weights.find((w) => w.name === key)?.weight ?? 0);
};
