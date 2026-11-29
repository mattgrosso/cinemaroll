<template>
  <!-- A rating's fingerprint (Matt, 2026-11-29): how one viewing departs from
       how you usually rate, criterion by criterion. It sits right under the
       score strip ("put it on the movie detail page somewhere near the score
       ... that layout's pretty full right now ... be careful"): closed it is
       ONE slim row, a small meter and a few words, and everything else opens
       in place on a tap. It needs only the library entry; the norms and
       every other film's print come from the store, once per library. -->
  <div v-if="print" class="rating-fingerprint" :class="{ 'rating-fingerprint--open': open }">
    <button
      type="button"
      class="fp-row-button"
      :aria-expanded="open"
      :aria-label="`Fingerprint: ${sentence} ${open ? 'Hide the breakdown.' : 'Show the breakdown.'}`"
      @click="open = !open"
    >
      <FingerprintMeter class="fp-mini" :print="latestPrint" />
      <span class="fp-brief">{{ brief }}</span>
      <i class="bi bi-chevron-down fp-chevron" aria-hidden="true"></i>
    </button>

    <div v-if="open" class="fp-panel">
      <div v-if="viewings.length > 1" class="fp-viewings" role="group" aria-label="Which viewing">
        <button
          v-for="(viewing, i) in viewings"
          :key="i"
          type="button"
          class="fp-viewing"
          :class="{ selected: i === shownIndex }"
          :aria-pressed="i === shownIndex"
          @click="selected = i"
        >{{ viewing.label }}</button>
      </div>
      <FingerprintMeter class="fp-svg" :print="print" />
      <p class="fp-sentence">{{ sentence }}</p>

      <ul class="fp-rows">
        <li v-for="row in rows" :key="row.key" class="fp-row" :class="`fp-row--${row.direction}`">
          <span class="fp-row-label"><span class="fp-dot" :style="{ background: row.color }" aria-hidden="true"></span>{{ row.label }} <strong>{{ row.value }}</strong></span>
          <span class="fp-row-words">{{ row.words }}</span>
          <span class="fp-row-pull">{{ row.pull }}</span>
        </li>
        <li class="fp-legend">
          Each column is one criterion, in its own colour. Blocks light above
          the line where you rated it above your usual, and below the line where
          you rated it below. Wider columns count for more. The last column is
          what each difference is worth to the score.
        </li>
      </ul>

      <div v-if="closest.length" class="fp-closest">
        <span class="fp-closest-title">Closest fingerprints</span>
        <div class="fp-closest-row">
          <button
            v-for="match in closest"
            :key="match.id"
            type="button"
            class="fp-match"
            @click="openFilm(match.id)"
          >
            <img
              v-if="posterFor(match.entry)"
              :src="posterFor(match.entry)"
              :alt="match.entry.movie.title"
              class="fp-match-poster"
              loading="lazy"
            >
            <span v-else class="fp-match-poster fp-match-blank"></span>
            <span class="fp-match-title">{{ match.entry.movie.title }}</span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import {
  criterionNorms,
  fingerprintOf,
  fingerprintRows,
  fingerprintSentence,
  fingerprintBrief,
  libraryFingerprints,
  closestFingerprints,
  latestRating
} from '../assets/javascript/ratingFingerprint.js';
import FingerprintMeter from './FingerprintMeter.vue';
import { memoByIdentity } from '../utils/memoByIdentity.js';
import { withoutShorts, includeShortsSetting } from '../assets/javascript/shorts.js';

// One library, one set of norms: keyed on the (shorts-filtered) library
// array's identity, so every movie page reuses them until a rating changes.
const normsMemo = memoByIdentity((entries) => criterionNorms(entries));

export const CLOSEST_COUNT = 4;

export default {
  name: 'RatingFingerprint',
  components: { FingerprintMeter },
  props: {
    entry: { type: Object, required: true }
  },
  data () {
    return {
      selected: null, // index into `viewings`; null = the latest
      open: false
    };
  },
  computed: {
    library () {
      return withoutShorts(this.$store.getters.allMediaAsArray, includeShortsSetting(this.$store.state));
    },
    norms () {
      return normsMemo(this.library);
    },
    weights () {
      return this.$store.state.weights;
    },
    // The entry's viewings oldest first, labelled by date ("Mar 2024") or,
    // undated, by order ("1st").
    viewings () {
      const ratings = Array.isArray(this.entry?.ratings) ? this.entry.ratings.filter(Boolean) : [];
      const time = (r) => (r.date ? new Date(r.date).getTime() : -Infinity);
      return ratings
        .map((rating, i) => ({ rating, i }))
        .sort((a, b) => time(a.rating) - time(b.rating) || a.i - b.i)
        .map(({ rating }, i) => ({
          rating,
          label: rating.date
            ? new Date(rating.date).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
            : `${i + 1}${['st', 'nd', 'rd'][i] || 'th'}`
        }));
    },
    shownIndex () {
      if (this.selected != null && this.viewings[this.selected]) return this.selected;
      const latest = latestRating(this.entry);
      const index = this.viewings.findIndex((v) => v.rating === latest);
      return index < 0 ? this.viewings.length - 1 : index;
    },
    shownRating () {
      return this.viewings[this.shownIndex]?.rating || null;
    },
    print () {
      if (!this.shownRating || !this.weights) return null;
      return fingerprintOf(this.shownRating, this.norms, (key) => this.weightOf(key));
    },
    // The closed row always shows the LATEST viewing, whichever one the open
    // panel is switched to: it is the film's score that sits above it.
    latestPrint () {
      const latest = latestRating(this.entry);
      if (!latest || !this.weights) return this.print;
      return fingerprintOf(latest, this.norms, (key) => this.weightOf(key));
    },
    brief () {
      return fingerprintBrief(this.latestPrint);
    },
    rows () {
      return fingerprintRows(this.print);
    },
    sentence () {
      return fingerprintSentence(this.print);
    },
    closest () {
      const prints = libraryFingerprints(this.library, this.norms, this.weights);
      return closestFingerprints(this.print, prints, { excludeId: this.entry?.movie?.id, limit: CLOSEST_COUNT });
    }
  },
  watch: {
    // A new film on the same page instance starts on its latest viewing.
    'entry.movie.id' () {
      this.selected = null;
      this.open = false;
    }
  },
  methods: {
    weightOf (key) {
      return this.weights?.find((w) => w.name === key)?.weight ?? 0;
    },
    posterFor (entry) {
      const path = entry?.customPosterPath || entry?.movie?.poster_path;
      return path ? `https://image.tmdb.org/t/p/w154${path}` : null;
    },
    openFilm (id) {
      this.$router.push(`/movie/${id}`);
    }
  }
};
</script>

<style lang="scss" scoped>
@import '@/assets/scss/detail-scale';

/* The score strip's tile look, so it reads as that strip's fourth fact. */
.rating-fingerprint {
  background: rgba(255, 255, 255, 0.06);
  border-radius: 6px;
  color: #fff;
  margin: 0 0 8px;
  overflow: hidden;
}

.fp-row-button {
  align-items: center;
  background: none;
  border: 0;
  color: #fff;
  display: flex;
  gap: 10px;
  min-height: 44px; /* touch target */
  padding: 6px 10px;
  text-align: left;
  width: 100%;

  &:active { background: rgba(255, 255, 255, 0.08); }
}

.fp-mini {
  flex: none;
  width: 52px;
}

.fp-brief {
  flex: 1;
  font-size: ds(0.8rem);
  line-height: 1.25;
  min-width: 0;
}

.fp-chevron {
  color: #ccc;
  flex: none;
  font-size: ds(0.8rem);
  transition: transform 0.15s ease;
}

.rating-fingerprint--open .fp-chevron { transform: rotate(180deg); }

@media (prefers-reduced-motion: reduce) {
  .fp-chevron { transition: none; }
}

.fp-panel {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  padding: 0.6rem;
}

.fp-closest-title {
  color: #6fb8ff;
  font-size: ds(0.62rem);
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.fp-viewings {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  justify-content: center;
  margin-bottom: 0.5rem;
}

.fp-viewing {
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.25);
  border-radius: 999px;
  color: #ccc;
  font-size: ds(0.7rem);
  min-height: 40px; /* touch target */
  padding: 0 12px;

  &.selected {
    background: #6fb8ff;
    border-color: #6fb8ff;
    color: #0d1b2a;
    font-weight: 700;
  }

  &:active { background: rgba(255, 255, 255, 0.12); }
  &.selected:active { background: #8cc6ff; }
}

.fp-svg {
  margin: 0 auto;
  max-width: 260px;
  width: 72%;
}

/* A small block, the meter's own shape (the round dots are gone with the rings). */
.fp-dot {
  border-radius: 2px;
  display: inline-block;
  height: 0.6em;
  margin-right: 0.35em;
  vertical-align: 0.05em;
  width: 0.6em;
}

.fp-sentence {
  color: #fff;
  font-size: ds(0.85rem);
  line-height: 1.3;
  margin: 0.4rem 0 0;
  text-align: center;
}


.fp-rows {
  list-style: none;
  margin: 0.4rem 0 0;
  padding: 0;
}

.fp-row {
  align-items: baseline;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  display: grid;
  font-size: ds(0.8rem);
  gap: 0.5rem;
  grid-template-columns: 7.5em 1fr auto;
  padding: 4px 0;
}

.fp-row-label { color: #fff; }
.fp-row-words { color: #ccc; }
.fp-row-pull {
  font-variant-numeric: tabular-nums;
  font-weight: 700;
}
.fp-row--up .fp-row-pull { color: #6fb8ff; }
.fp-row--down .fp-row-pull { color: #ccc; }
.fp-row--even .fp-row-pull { color: #ccc; }

.fp-legend {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  color: #ccc;
  font-size: ds(0.7rem);
  line-height: 1.35;
  padding-top: 6px;
}

.fp-closest {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  margin-top: 0.5rem;
  padding-top: 0.5rem;
}

.fp-closest-row {
  display: grid;
  gap: 8px;
  align-items: start;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  margin-top: 6px;
}

.fp-match {
  background: none;
  border: 0;
  border-radius: 6px;
  color: #fff;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 0;
  text-align: left;

  &:active { opacity: 0.7; }
}

.fp-match-poster {
  aspect-ratio: 2 / 3;
  border-radius: 4px;
  display: block;
  object-fit: cover;
  width: 100%;
}

.fp-match-blank { background: rgba(255, 255, 255, 0.08); }

.fp-match-title {
  /* Titles wrap freely; the posters keep their edges in line. */
  color: #ccc;
  font-size: ds(0.65rem);
  line-height: 1.2;
  overflow-wrap: anywhere;
}
</style>
