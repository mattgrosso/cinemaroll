// What the rainbow in the phone's column shows on the screen you are on
// (components/NativeSpine.vue; only drawn inside the iOS shell on the Duo).
//
// Matt, 2026-12-10: "all of our other pages … often will have like a tab
// structure, and it would be great if those tabs populated that right-hand
// bar … we could swap out what's in these different colors depending on your
// context, but the colors are always there … navigation in that right-hand
// side, content on the screen."
//
// A screen publishes up to six buttons (its tabs, or the things you do
// there); they take the bands from red down. The seventh band, violet, is
// always the way back, and the name above the bands is always the way Home,
// with search under it: "common buttons should stay in the same spots".
// Home is the exception: it stands its own bar in the strip (its seven
// buttons are the rainbow everybody knows).
import { reactive } from 'vue';

export const SPINE_SLOTS = 6;

// Which screen put the buttons up. Kept out of the reactive object: a
// component in there comes back wrapped, and no longer equals itself.
let owner = null;

export const spine = reactive({
  items: [],
  // Home's search band, showing (assets/scss/duo.scss).
  searchOpen: false,
  // Something is searched or narrowed on Home: the search button is lit.
  queryActive: false
});

/**
 * One button: { id, label, icon, current?, badge?, disabled?, action }.
 * `icon` is a Bootstrap Icons class; `label` is the word under it.
 */
// Home hands over the way to take its whole search off, so the column's
// search button can do it (Matt, 2026-12-11: "if the search bar on the right
// hand bar, when I clicked … would also clear it"). Kept out of the reactive
// object, like `owner`.
let searchClearer = null;

export function setSearchClearer (clear) {
  searchClearer = typeof clear === 'function' ? clear : null;
}

/** Takes Home's search off; false when Home isn't there to do it. */
export function clearSearch () {
  if (!searchClearer) return false;
  searchClearer();
  return true;
}

export function cleanItems (items) {
  // A gap (null) holds its band, so a button keeps its place when the one
  // above it comes and goes.
  return (Array.isArray(items) ? items : [])
    .slice(0, SPINE_SLOTS)
    .map((item) => (item && item.id && typeof item.action === 'function' ? item : {}));
}

export function setSpine (screen, items) {
  owner = screen;
  spine.items = cleanItems(items);
}

/** Only the screen that published the buttons may take them down. */
export function clearSpine (screen) {
  if (owner !== screen) return;
  owner = null;
  spine.items = [];
}

/**
 * For a screen: define a `spineButtons` computed and add this mixin. The
 * buttons follow the computed and come down with the screen.
 */
export const spineMixin = {
  watch: {
    spineButtons: {
      immediate: true,
      handler (items) { setSpine(this, items); }
    }
  },
  beforeUnmount () {
    clearSpine(this);
  }
};
