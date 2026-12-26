<template>
  <!-- A hole in Home's poster wall (duoMosaic.js place): cells a big poster
       passed on its way to where it fits at full size. The one just before
       its film is that film's caption (Matt, 2026-12-26: "Can we do something
       interesting with that hole so that it isn't just an empty spot?"): its
       score, and with room, its title and year. Styles in duo.scss. -->
  <li
    class="wall-hole"
    :class="{ 'wall-caption': hole.caption, 'wall-caption-roomy': roomy, 'wall-caption-top': top }"
    :style="{ gridColumn: `${hole.col} / span ${hole.cols}`, gridRow: `${hole.row} / span ${hole.rows}` }"
    aria-hidden="true"
  >
    <span v-if="hole.caption" class="wall-caption-words">
      <span class="wall-caption-score">{{ shownScore }}</span>
      <!-- duo.scss hides these in a tile too narrow for them (a folded cell). -->
      <span class="wall-caption-title">{{ movie && movie.title }}</span>
      <span v-if="year" class="wall-caption-year">{{ year }}</span>
    </span>
  </li>
</template>

<script>
import { formatScore } from '../assets/javascript/formatScore.js';
import { TOP_SCORE } from '../assets/javascript/duoMosaic.js';

export default {
  name: 'WallHole',
  props: {
    hole: { type: Object, required: true },
    movie: { type: Object, default: null },
    score: { type: [Number, String], default: null }
  },
  computed: {
    // More than one cell: the score is set by the tile's height, not width.
    roomy () {
      return this.hole.caption && (this.hole.cols > 1 || this.hole.rows > 1);
    },
    top () {
      return this.hole.caption && parseFloat(this.score) >= TOP_SCORE;
    },
    shownScore () {
      return formatScore(this.score);
    },
    year () {
      const date = this.movie && this.movie.release_date;
      return date ? String(date).slice(0, 4) : '';
    }
  }
};
</script>
