<template>
  <!-- The rainbow in the phone's own column, on every screen but Home (which
       stands its own bar there, with the count and the sort). Only inside the
       iOS shell on the Duo; styles in assets/scss/duo.scss. -->
  <nav v-if="shown" class="native-spine" :class="{ 'spine-plain': !$store.state.showHeader }" aria-label="Sections">
    <button
      v-for="item in items"
      :key="item.id"
      type="button"
      class="native-spine-button"
      :class="[`spine-${item.id}`, { 'spine-current': item.current }]"
      :aria-label="item.label"
      :aria-current="item.current ? 'page' : null"
      @click="go(item)"
    >
      <i class="bi" :class="item.current ? item.on : item.icon"></i>
    </button>
  </nav>
</template>

<script>
// Matt, 2026-12-10, of the rainbow in the column: "we have it for settings,
// but when I go to games, it's gone … that just feels like a nice nav we
// could keep open there … it would be cool if we had that rainbow over there
// all the time. It kept that as a unified thing." Same colours, same order as
// Home's bar. The two slots that only mean something on Home change jobs:
// the yellow count is the way Home, the violet sort is the way to search.
import { duo } from '../utils/duo.js';

export const SPINE_ITEMS = [
  { id: 'settings', label: 'Settings', icon: 'bi-gear', on: 'bi-gear-fill', to: { path: '/', query: { spine: 'settings' } } },
  { id: 'games', label: 'Games', icon: 'bi-dice-5', on: 'bi-dice-5-fill', to: { path: '/games' }, under: ['/games'] },
  { id: 'home', label: 'Home', icon: 'bi-house', on: 'bi-house-fill', to: { path: '/' } },
  { id: 'insights', label: 'Insights', icon: 'bi-lightbulb', on: 'bi-lightbulb-fill', to: { path: '/insights' }, under: ['/insights', '/trophy-case', '/year-in-review', '/web', '/newsletter'] },
  { id: 'club', label: 'Film Club', icon: 'bi-suit-club', on: 'bi-suit-club-fill', to: { path: '/film-club' }, under: ['/film-club', '/club-venn'] },
  { id: 'watchlist', label: 'Watchlist', icon: 'bi-binoculars', on: 'bi-binoculars-fill', to: { path: '/watchlist' }, under: ['/watchlist', '/showtimes'] },
  { id: 'search', label: 'Search your films', icon: 'bi-search', on: 'bi-search', to: { path: '/', query: { spine: 'search' } } }
];

// Screens shown before there is an account to move around in.
const WITHOUT = ['/login', '/native-signin', '/share'];

export function spineShown ({ native, path, dbLoaded }) {
  if (!native || !dbLoaded) return false;
  if (path === '/') return false;
  return !WITHOUT.some((start) => path === start || path.startsWith(`${start}/`));
}

export function spineItems (path) {
  return SPINE_ITEMS.map((item) => ({
    ...item,
    current: (item.under || []).some((start) => path === start || path.startsWith(`${start}/`))
  }));
}

export default {
  name: 'NativeSpine',
  computed: {
    shown () {
      return spineShown({ native: duo.native, path: this.$route.path, dbLoaded: this.$store.state.dbLoaded });
    },
    items () {
      return spineItems(this.$route.path);
    }
  },
  methods: {
    go (item) {
      if (item.current && this.$route.path === item.to.path) return;
      this.$router.push(item.to);
    }
  }
};
</script>
