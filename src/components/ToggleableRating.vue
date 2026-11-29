<template>
  <div class="toggleable-rating" :class="{ stacked }" @click="cycleVisibleRatingType">
    <div v-if="visibleRatingType === 'rating'" class="rating">
      <h3 class="m-0">{{ displayRating }}</h3>
      <!-- The rank sits exactly where "(normalized rating)" sits, and is
           deliberately NOT a link or a button. Bug report 2026-08-25: "The
           whole score is a button that toggles itself between score,
           normalized, stars. So I don't want be accidentally clicking a link
           while I'm trying to toggle." A tap here falls through to the
           toggle like a tap anywhere else on the control. -->
      <label v-if="rankLabel">({{ rankLabel }})</label>
      <!-- Stacked, a film with no rank still reserves the second line, so
           the number doesn't shift as the toggle cycles. -->
      <span v-else-if="stacked" class="sub-line-spacer" aria-hidden="true"/>
    </div>
    <div v-else-if="visibleRatingType === 'normalizedRating'" class="normalized-rating">
      <h3 class="m-0">{{ displayNormalizedRating }}</h3>
      <label @click.stop="cycleVisibleRatingType">(normalized rating)</label>
    </div>
    <div v-else-if="visibleRatingType === 'stars'" class="stars">
      <div v-if="hasAnyStars" class="has-stars">
        <i v-for="i in fullStars" :key="i" class="bi bi-star-fill"/>
        <i v-if="hasHalfStar" class="bi bi-star-half"/>
      </div>
      <div v-else class="no-stars">
        <i class="bi bi-star"/>
        <i class="bi bi-slash-lg"/>
      </div>
      <!-- Stars have no parenthetical. Stacked, an empty second line keeps
           them where the numbers sat (bug report 2026-09-30: "don't make the
           stars jump around"). -->
      <span v-if="stacked" class="sub-line-spacer" aria-hidden="true"/>
    </div>
    <!-- The glyph step (Matt, 2026-11-29: "add another one to the end of that
         cycle that's just, it clears it so you can see the glyph"). Nothing
         is drawn here: two empty lines of the usual heights hold the tile's
         size while the fingerprint behind it shows on its own. -->
    <div v-else-if="visibleRatingType === 'glyph'" class="glyph-only">
      <h3 class="m-0" aria-hidden="true">&nbsp;</h3>
      <span class="visually-hidden">Fingerprint only. Tap for the score.</span>
      <span v-if="stacked" class="sub-line-spacer" aria-hidden="true"/>
    </div>
  </div>
</template>

<script>
import { formatScore, formatNormalizedScore } from '../assets/javascript/formatScore.js';

export default {
  name: 'ToggleableRating',
  // Which of the three views is showing. MovieDetail uses it to show the
  // overall rank ONLY beside the precise score — a rank next to a star
  // rating or a normalized score is answering a question nobody asked.
  emits: ['typeChanged'],
  props: {
    rating: {
      type: Number,
      required: true
    },
    normalizedRating: {
      type: Number,
      required: true
    },
    // Already-ordinalised ("412th"). Shown only beside the precise score — a
    // rank next to a star rating is answering a question nobody asked.
    rankLabel: {
      type: String,
      default: ''
    },
    // The film page's score tile (bug report 2026-09-30): the parenthetical
    // goes on its own line UNDER the number, where the tile's "your score"
    // label used to be, instead of beside it. The details popup keeps the
    // side-by-side layout.
    stacked: {
      type: Boolean,
      default: false
    },
    // A fourth step after the stars that shows nothing, for a tile with a
    // fingerprint behind it. Off everywhere else: an empty step with nothing
    // behind it would look broken.
    glyphStep: {
      type: Boolean,
      default: false
    }
  },
  data () {
    return {
      visibleRatingType: 'rating'
    }
  },
  mounted () {
    this.$emit('typeChanged', this.visibleRatingType);
  },
  watch: {
    visibleRatingType (type) {
      this.$emit('typeChanged', type);
    },
    // The fingerprint went away (a rating deleted, another film): never
    // strand the tile on an empty step.
    glyphStep (on) {
      if (!on && this.visibleRatingType === 'glyph') this.visibleRatingType = 'rating';
    }
  },
  computed: {
    // Formatted at the point of display only. The props stay numeric because
    // the star maths below divides them — rounding first would move half-stars
    // around. Scores are computed to four decimals and shown at two, and this
    // component is handed `calculatedTotal` as a prop, which is how it slipped
    // past the guard in scorePrecision.test.js and printed 8.4372 on the
    // detail page (bug report 2026-08-25).
    displayRating () {
      return formatScore(this.rating);
    },
    // Whole numbers, not two decimals — the normalized score is rounded at
    // source (see formatNormalizedScore). The prop stays numeric because
    // starCount below divides it.
    displayNormalizedRating () {
      return formatNormalizedScore(this.normalizedRating);
    },
    starCount () {
      return this.normalizedRating / 2;
    },
    fullStars () {
      return Math.floor(this.starCount);
    },
    hasHalfStar () {
      return this.starCount % 1 !== 0;
    },
    hasAnyStars () {
      return this.starCount > 0;
    }
  },
  methods: {
    cycleVisibleRatingType () {
      switch (this.visibleRatingType) {
        case 'rating':
          this.visibleRatingType = 'normalizedRating';
          break;
        case 'normalizedRating':
          this.visibleRatingType = 'stars';
          break;
        case 'stars':
          this.visibleRatingType = this.glyphStep ? 'glyph' : 'rating';
          break;
        case 'glyph':
          this.visibleRatingType = 'rating';
          break;
      }
    }
  },
};
</script>

<style lang="scss">
@import '@/assets/scss/detail-scale';
  .toggleable-rating {
    cursor: pointer;
    display: flex;
    font-size: ds(1.25rem);
    height: 36px;
    justify-content: flex-end;
    min-width: 100px;
    position: relative;

    .stars {
      color: #f8d62b;

      .no-stars {
        position: relative;

        .bi-slash-lg {
          color: #f8d62b;
          left: 0;
          position: absolute;
          top: 0;
        }
      }
    }

    /* One placement, two users: the rank parenthetical is meant to sit
       exactly where "(normalized rating)" sits, so they share the rule
       rather than being lined up by eye and drifting apart. */
    .rating,
    .normalized-rating {
      display: flex;
      position: relative;

      label {
        align-items: center;
        cursor: pointer;
        display: flex;
        font-size: ds(0.5rem);
        margin-left: 0.25rem;
        position: absolute;
        bottom: -5px;
        white-space: nowrap;
        right: 0;
      }
    }

    /* Two lines in every view: the value, then its parenthetical — or an
       empty line of the same height, so nothing jumps while tapping. */
    &.stacked {
      .glyph-only { min-width: 3em; }

      .rating,
      .normalized-rating,
      .stars,
      .glyph-only {
        align-items: center;
        display: flex;
        flex-direction: column;

        label,
        .sub-line-spacer {
          display: block;
          height: 1.4em;
          line-height: 1.4em;
          margin: 2px 0 0;
          position: static;
        }
      }
    }
  }
</style>