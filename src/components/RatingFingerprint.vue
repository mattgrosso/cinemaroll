<template>
  <!-- A rating's fingerprint (Matt, 2026-11-29): how one viewing departs from
       how you usually rate, criterion by criterion. Self-contained on purpose
       — "we'll probably put it somewhere else" — it needs only the library
       entry; the norms and every other film's print come from the store and
       are worked out once per library (ratingFingerprint.js). -->
  <div v-if="print" class="rating-fingerprint">
    <div class="fp-head">
      <span class="fp-title">Fingerprint</span>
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
    </div>

    <button
      type="button"
      class="fp-print-button"
      :aria-expanded="open"
      :aria-label="`${sentence} Tap for the breakdown.`"
      @click="open = !open"
    >
      <svg class="fp-svg" :viewBox="`0 0 ${view} ${view}`" role="img" aria-hidden="true">
        <path
          v-for="ridge in paths"
          :key="ridge.key"
          class="fp-ridge"
          :class="ridge.up ? 'fp-ridge--up' : 'fp-ridge--down'"
          :d="ridge.d"
          :stroke="ridge.color"
          :stroke-width="ridge.strokeWidth"
          :style="{ opacity: ridgeOpacity(ridge) }"
        />
        <!-- Each criterion's compass point: the print leans toward it when
             you rated that criterion above your usual. -->
        <circle
          v-for="ridge in paths"
          :key="`mark-${ridge.key}`"
          class="fp-mark"
          :cx="ridge.mark.x"
          :cy="ridge.mark.y"
          r="3"
          :fill="ridge.color"
        />
        <circle :cx="view / 2" :cy="view / 2" r="3" class="fp-core" />
      </svg>
      <span class="fp-sentence">{{ sentence }}</span>
      <span class="fp-hint">{{ open ? 'Hide the breakdown' : 'Tap for the breakdown' }}</span>
    </button>

    <ul v-if="open" class="fp-rows">
      <li v-for="row in rows" :key="row.key" class="fp-row" :class="`fp-row--${row.direction}`">
        <span class="fp-row-label"><span class="fp-dot" :style="{ background: row.color }" aria-hidden="true"></span>{{ row.label }} <strong>{{ row.value }}</strong></span>
        <span class="fp-row-words">{{ row.words }}</span>
        <span class="fp-row-pull">{{ row.pull }}</span>
      </li>
      <li class="fp-legend">
        Each colour is one criterion, and its dot marks its direction: the print
        leans out toward what you rated above your usual and dips in where you
        rated below. Thicker ridges count for more; bright ones are above your
        usual, faded ones below. The last column is what each difference is
        worth to the score.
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
</template>

<script>
import {
  criterionNorms,
  fingerprintOf,
  fingerprintPaths,
  fingerprintRows,
  fingerprintSentence,
  libraryFingerprints,
  closestFingerprints,
  latestRating,
  VIEW
} from '../assets/javascript/ratingFingerprint.js';
import { memoByIdentity } from '../utils/memoByIdentity.js';
import { withoutShorts, includeShortsSetting } from '../assets/javascript/shorts.js';

// One library, one set of norms: keyed on the (shorts-filtered) library
// array's identity, so every movie page reuses them until a rating changes.
const normsMemo = memoByIdentity((entries) => criterionNorms(entries));

export const CLOSEST_COUNT = 4;

export default {
  name: 'RatingFingerprint',
  props: {
    entry: { type: Object, required: true }
  },
  data () {
    return {
      selected: null, // index into `viewings`; null = the latest
      open: false,
      view: VIEW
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
    paths () {
      return fingerprintPaths(this.print);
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
    // Bright above your norm, faded below — never under 60%, where every
    // criterion's colour still clears 3:1 against the dark panel.
    ridgeOpacity (ridge) {
      return ridge.up ? (0.85 + 0.15 * ridge.strength).toFixed(2) : (0.65 - 0.05 * ridge.strength).toFixed(2);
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

.rating-fingerprint {
  background: rgba(255, 255, 255, 0.05);
  border-radius: 8px;
  color: #fff;
  margin-bottom: 6px;
  padding: 0.6rem;
}

.fp-head {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  justify-content: space-between;
}

.fp-title,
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

.fp-print-button {
  align-items: center;
  background: none;
  border: 0;
  border-radius: 8px;
  color: #fff;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 0.4rem 0 0.2rem;
  width: 100%;

  &:active { background: rgba(255, 255, 255, 0.05); }
}

.fp-svg {
  height: auto;
  max-width: 220px;
  width: 62%;
}

.fp-ridge {
  fill: none;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* Each ridge's stroke is its criterion's colour (ratingFingerprint.js):
   6.5–10.5:1 on the panel at full strength, 3.3:1 or better faded to 60%. */
.fp-core { fill: #ccc; }

.fp-dot {
  border-radius: 50%;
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
  text-align: center;
}

.fp-hint {
  color: #ccc;
  font-size: ds(0.7rem);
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
