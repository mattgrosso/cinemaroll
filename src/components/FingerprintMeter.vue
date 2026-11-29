<template>
  <!-- A rating fingerprint as a level meter: lit blocks above the line where a
       criterion beat your usual, below it where it fell short; every other
       slot stays as a grey ghost so each film has the same frame. Takes a
       print (ratingFingerprint.js fingerprintOf) and nothing else, so it can
       sit on the movie page or beside a title in a list. -->
  <svg
    v-if="meter"
    class="fp-meter"
    :viewBox="`0 0 ${meter.width} ${meter.height}`"
    :preserveAspectRatio="stretch ? 'none' : null"
    aria-hidden="true"
  >
    <rect
      v-for="(block, i) in meter.blocks"
      :key="i"
      class="fp-block"
      :class="{ 'fp-block--on': block.on, 'fp-block--below': block.on && !block.up }"
      :x="block.x"
      :y="block.y"
      :width="block.width"
      :height="block.height"
      rx="1.5"
      :style="block.on ? { fill: block.color } : null"
    />
    <line class="fp-meter-line" x1="0" :x2="meter.width" :y1="meter.mid" :y2="meter.mid" />
  </svg>
</template>

<script>
import { fingerprintMeter } from '../assets/javascript/ratingFingerprint.js';

export default {
  name: 'FingerprintMeter',
  props: {
    print: { type: Array, default: null },
    // Fill the box it is given instead of keeping its own shape: the score
    // tile's background, where the tile sets the size.
    stretch: { type: Boolean, default: false }
  },
  computed: {
    meter () {
      return fingerprintMeter(this.print);
    }
  }
};
</script>

<style lang="scss" scoped>
.fp-meter {
  display: block;
  height: auto;
  width: 100%;
}

/* Unlit slots: a neutral grey that holds on any dark panel. A lit block's
   colour is an inline STYLE, not a fill attribute: this rule beats an
   attribute, and 1.143.0 shipped every block grey because of it. */
.fp-block { fill: rgba(128, 128, 128, 0.2); }
.fp-block--on { fill-opacity: 1; }
/* Below your usual: the same colour, dimmer (still 3:1 on the panel at 60%). */
.fp-block--below { fill-opacity: 0.6; }

.fp-meter-line {
  stroke: rgba(160, 160, 160, 0.7);
  stroke-width: 1;
}
</style>
