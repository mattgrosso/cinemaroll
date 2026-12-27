<template>
  <!-- A hole in Home's poster wall (duoMosaic.js place): cells a big poster
       passed on its way to where it fits at full size. The one just before
       its film is that film's caption: the film's own backdrop, darkened, so
       the hole reads as part of that film's tile. A tap there is a tap on the
       poster. Words were tried first (the score, title and year) and Matt
       turned them down, 2026-12-26: "It looks dumb". Other holes are the
       page's own black. Styles in duo.scss. -->
  <li
    class="wall-hole"
    :class="{ 'wall-caption': hole.caption }"
    :style="{ gridColumn: `${hole.col} / span ${hole.cols}`, gridRow: `${hole.row} / span ${hole.rows}` }"
    aria-hidden="true"
    @click="openFilm"
  >
    <img
      v-if="hole.caption && backdrop"
      class="wall-caption-backdrop"
      :src="`https://image.tmdb.org/t/p/w780${backdrop}`"
      alt=""
      loading="lazy"
      draggable="false"
    >
  </li>
</template>

<script>
export default {
  name: 'WallHole',
  props: {
    hole: { type: Object, required: true },
    // The film's backdrop path (custom one first), or nothing.
    backdrop: { type: String, default: '' }
  },
  methods: {
    // The caption is drawn just before its film's tile, so its next sibling
    // is that poster; clicking it keeps every rule the poster has (pending
    // match, the loading spinner, Home's saved scroll).
    openFilm () {
      if (!this.hole.caption) return;
      const poster = this.$el.nextElementSibling;
      if (poster && poster.classList.contains('grid-layout-media-result')) poster.click();
    }
  }
};
</script>
