<template>
  <!-- The fingerprint as a glyph behind the score (Matt, 2026-11-29: "the
       power of this little fingerprint is that it is a visual glyph. We don't
       need text ... could it maybe work as a background behind the score in
       that top right box?"). The latest viewing's meter, nothing else: no
       words, no tap of its own (the tile's tap still cycles the score). -->
  <FingerprintMeter v-if="print" class="score-fingerprint" :print="print" stretch />
</template>

<script>
import FingerprintMeter from './FingerprintMeter.vue';
import { fingerprintOf, latestRating, libraryNorms, isImportedRating } from '../assets/javascript/ratingFingerprint.js';
import { withoutShorts, includeShortsSetting } from '../assets/javascript/shorts.js';

export default {
  name: 'ScoreFingerprint',
  components: { FingerprintMeter },
  props: {
    entry: { type: Object, default: null }
  },
  computed: {
    print () {
      const rating = latestRating(this.entry);
      const weights = this.$store.state.weights;
      // A Letterboxd import scores every criterion alike: it has no shape.
      if (!rating || !weights || isImportedRating(rating)) return null;
      const library = withoutShorts(this.$store.getters.allMediaAsArray, includeShortsSetting(this.$store.state));
      return fingerprintOf(rating, libraryNorms(library), (key) => weights.find((w) => w.name === key)?.weight ?? 0);
    }
  }
};
</script>
