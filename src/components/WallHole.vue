<template>
  <!-- A hole in Home's poster wall (duoMosaic.js place): cells a big poster
       passed on its way to where it fits at full size, slid in among its row's
       posters so holes don't all sit at the right edge. It is the page's own
       black, and when the wall's order has landmarks (wallMarks.js: the month
       of the viewing, the release year, the first letter) it says the one for
       the film after it, quietly. Tried and turned down: the score, title and
       year ("It looks dumb", 2026-12-26), then the film's own backdrop ("it
       just looks like some movies are listed twice", 2026-12-27). Styles in
       duo.scss. -->
  <li
    class="wall-hole"
    :class="{ 'wall-mark': !!hole.mark }"
    :style="{ gridColumn: `${hole.col} / span ${hole.cols}`, gridRow: `${hole.row} / span ${hole.rows}` }"
    aria-hidden="true"
  >
    <span v-if="hole.mark" class="wall-mark-text">{{ hole.mark }}</span>
  </li>
</template>

<script>
export default {
  name: 'WallHole',
  props: {
    hole: { type: Object, required: true }
  }
};
</script>
