<template>
  <!-- The one way Cinema Roll says "N new things in here" (report 2026-12-17:
       "Let's just standardize where the number goes. I like what you did with
       the Showtime's number"). A small white pill with a black number, at the
       top-right corner of the button or tab it belongs to. `count: true` means
       "something new, no number known" and draws a dot.
       The parent gives the corner: put the pill inside a box with
       `position: relative` (the icon, or the tab itself). -->
  <span
    v-if="count"
    class="count-pill"
    :class="{ 'count-pill-dot': count === true }"
    :aria-label="count === true ? 'new' : `${count} new`"
  >{{ count === true ? '' : label }}</span>
</template>

<script>
export function countPillLabel (count) {
  const n = Number(count) || 0;
  return n > 99 ? '99+' : String(n);
}

export default {
  name: 'CountPill',
  props: {
    count: { type: [Number, Boolean], default: 0 }
  },
  computed: {
    label () {
      return countPillLabel(this.count);
    }
  }
};
</script>

<style>
/* Unscoped on purpose: Home's bar, the tabs and the phone's column all place
   it, and black on white reads on every band colour (21:1). */
.count-pill {
  background: #fff;
  border-radius: 999px;
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.35);
  color: #000;
  font-family: -apple-system, system-ui, sans-serif;
  font-size: 10px;
  font-style: normal;
  font-weight: 700;
  letter-spacing: 0;
  line-height: 15px;
  min-width: 15px;
  padding: 0 4px;
  pointer-events: none;
  position: absolute;
  right: -12px;
  text-align: center;
  top: -6px;
  -webkit-text-stroke: 0;
  white-space: nowrap;
  z-index: 1;
}

.count-pill.count-pill-dot {
  background: #ffc107;
  height: 9px;
  min-width: 9px;
  padding: 0;
  right: -7px;
  top: -3px;
}
</style>
