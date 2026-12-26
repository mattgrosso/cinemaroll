<template>
  <!-- The next 12 of a Favorite section's ranking (Matt, 2026-12-26). One
       button for all eight sections; the paging lives in favoriteTuning.js. -->
  <button
    type="button"
    class="favorite-load-more"
    :disabled="loading"
    @click="$emit('more')"
  >
    {{ loading ? 'Loading…' : 'Load more' }}
  </button>
</template>

<script>
export default {
  name: 'FavoriteLoadMore',
  props: {
    loading: {
      type: Boolean,
      default: false
    }
  },
  emits: ['more']
};
</script>

<style lang="scss">
.favorite-load-more {
  background: none;
  border: 1px solid #fff;
  border-radius: 999px;
  color: #fff;
  cursor: pointer;
  display: block;
  font-size: 0.85rem;
  margin: 0.75rem auto 0;
  min-height: 40px;
  padding: 0 1.5rem;
  transition: transform 0.1s ease;

  // Press feedback only, never :hover (iOS keeps hover after a tap).
  &:active:not(:disabled) {
    transform: scale(0.96);
  }

  &:disabled {
    // #ccc on the dark pane still reads well past 4.5:1.
    border-color: #ccc;
    color: #ccc;
    cursor: default;
  }
}
</style>
