<template>
  <!-- The phone's own column, inside the iOS shell on the Duo: the name (the
       way Home), search, then the seven bands. Styles in assets/scss/duo.scss. -->
  <div v-if="native" class="native-spine-root">
    <div class="native-spine-head" :class="{ 'spine-plain': !$store.state.showHeader && !onHome }">
      <button type="button" class="native-spine-name" aria-label="Cinema Roll: go Home" @click="goHome">
        <span>Cinema</span><span>Roll</span>
      </button>
      <button
        v-if="signedIn"
        type="button"
        class="native-spine-search"
        :class="{ 'spine-search-on': searchOpen && !clearsSearch, 'spine-search-live': clearsSearch }"
        :aria-label="clearsSearch ? 'Clear the search' : searchOpen ? 'Close search' : 'Search your films'"
        @click="toggleSearch"
      >
        <!-- Something is searched: the magnifier struck through (the line is
             drawn in duo.scss), and a tap clears it. Otherwise the magnifier
             opens search and a plain X puts an empty search away. -->
        <i class="bi" :class="!clearsSearch && searchOpen ? 'bi-x-lg' : 'bi-search'"></i>
      </button>
      <!-- Matt, 2026-12-11: "we've lost the version number … I really did rely
           on that to know when new code had come in. It can be very, very
           small … underneath the bug and search buttons." Pinned to the
           head's foot, so it holds its place when search isn't shown. -->
      <span class="native-spine-version">{{ version }}</span>
    </div>
    <!-- Home stands its own bar under the head (Home.vue's .results-bar). -->
    <nav v-if="signedIn && !onHome" class="native-spine" aria-label="This screen">
      <button
        v-for="(slot, index) in slots"
        :key="slot.id || `empty-${index}`"
        type="button"
        class="native-spine-button"
        :class="[`spine-band-${index}`, { 'spine-current': slot.current, 'spine-empty': !slot.id, 'spine-dim': hasCurrent && !slot.current && index < 6 }]"
        :aria-label="slot.label"
        :aria-current="slot.current ? 'page' : null"
        :aria-hidden="slot.id ? null : 'true'"
        :tabindex="slot.id ? null : -1"
        :disabled="!slot.id || slot.disabled"
        @click="slot.action && slot.action()"
      >
        <span v-if="slot.icon" class="native-spine-icon">
          <i class="bi" :class="slot.icon"></i>
          <CountPill :count="slot.badge || 0"/>
        </span>
        <span v-if="slot.id && slot.label && !slot.quiet" class="native-spine-label">{{ slot.label }}</span>
      </button>
    </nav>
  </div>
</template>

<script>
// See utils/spine.js for the idea. Matt, 2026-12-10: "it would be cool if we
// had that rainbow over there all the time. It kept that as a unified thing",
// then: "use that right-hand bar as navigation on whatever content we're
// looking at … lose that top bar entirely … find another place to put some
// branding" (the name above the bands), and of search: "I want it to be sort
// of pinned over to the right, or like with a cool animation".
import { duo } from '../utils/duo.js';
import CountPill from './CountPill.vue';
import { versionLabel } from '../assets/javascript/buildStamp.js';
import { spine, SPINE_SLOTS, clearSearch } from '../utils/spine.js';
import { opensInPlace } from '../utils/searchBandHold.js';

// Screens shown before there is an account to move around in.
const WITHOUT = ['/login', '/native-signin', '/list'];

export function spineSignedIn ({ path, dbLoaded }) {
  return !!dbLoaded && !WITHOUT.some((start) => path === start || path.startsWith(`${start}/`));
}

/** Seven bands: the screen's buttons from red down, then the way back in violet. */
export function spineSlots (items, back) {
  const slots = [];
  for (let i = 0; i < SPINE_SLOTS; i += 1) slots.push(items[i] || {});
  slots.push(back);
  return slots;
}

export default {
  name: 'NativeSpine',
  components: { CountPill },
  computed: {
    native () { return duo.native; },
    version () { return versionLabel(); },
    onHome () { return this.$route.path === '/'; },
    signedIn () { return spineSignedIn({ path: this.$route.path, dbLoaded: this.$store.state.dbLoaded }); },
    searchOpen () { return this.onHome && spine.searchOpen; },
    queryActive () { return spine.queryActive; },
    // On Home with something searched, the button clears it.
    clearsSearch () { return this.onHome && this.queryActive; },
    hasCurrent () { return spine.items.some((item) => item.current); },
    slots () {
      return spineSlots(spine.items, { id: 'back', label: 'Back', quiet: true, icon: 'bi-arrow-left', action: this.goBack });
    }
  },
  watch: {
    native: { immediate: true, handler: 'markHead' },
    signedIn: 'markHead',
    onHome () { if (!this.onHome) spine.searchOpen = false; }
  },
  methods: {
    markHead () {
      document.documentElement.classList.toggle('spine-head', this.native);
    },
    goHome () {
      spine.searchOpen = false;
      if (this.onHome) window.scrollTo({ top: 0, behavior: 'smooth' });
      else this.$router.push('/');
    },
    // Each screen's own back link knows where back is (BackLink works it out
    // from the history and the screen's parent). It is hidden in the shell,
    // and this band presses it.
    goBack () {
      const link = document.querySelector('.app-main .back-link, .app-main .home-link');
      if (link) link.click();
      else if (window.history.state?.back) this.$router.back();
      else this.$router.push('/');
    },
    toggleSearch () {
      if (!this.onHome) {
        this.$router.push({ path: '/', query: { spine: 'search' } });
        return;
      }
      if (this.clearsSearch && clearSearch()) {
        spine.searchOpen = false;
        document.getElementById('search')?.blur();
        return;
      }
      if (spine.searchOpen) {
        spine.searchOpen = false;
        document.getElementById('search')?.blur();
        return;
      }
      spine.searchOpen = true;
      // Scrolled down, the band is put in its open place now, with no slide,
      // before the box takes the cursor: a box still above the screen is what
      // iOS pans to reach, and the band then sat off the top (2026-12-29).
      const home = document.querySelector('.home');
      if (home && opensInPlace({ scrollY: window.scrollY })) {
        home.classList.add('home-search-open', 'search-band-instant');
        // Read the layout, so the open place is drawn before the cursor goes
        // in (and before Vue's next render rewrites the class list).
        void home.querySelector('.search-bar')?.offsetHeight;
        setTimeout(() => home.classList.remove('search-band-instant'), 400);
      }
      // In the tap itself, or iOS won't raise the keyboard.
      document.getElementById('search')?.focus({ preventScroll: true });
    }
  }
};
</script>
