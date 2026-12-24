<template>
  <div v-if="showStickinessModal && resultsThatNeedStickiness.length" class="stickiness-inline">
    <!-- Single container that changes its content -->
    <Transition name="stickiness-expand" mode="out-in">
      <!-- Prompt -->
      <div v-if="!showStickinessInline" key="notice" class="prompt-card" @click="toggleStickinessInline">
        <span class="prompt-badge prompt-badge-stickiness"><i class="bi bi-sticky-fill"></i></span>
        <span class="prompt-body">
          <span class="prompt-label">Stickiness</span>
          <p class="prompt-text">{{ stickinessPromptText }}</p>
          <a class="prompt-action prompt-action-stickiness" @click.stop="toggleStickinessInline">Add stickiness</a>
        </span>
      </div>

      <!-- Inline Content -->
      <div v-else key="form" class="stickiness-container p-3">
        <!-- The film just scored moved into other stars, and Letterboxd still
             shows the old ones (report, 2026-12-24). Stays above the next
             film until it's used or put away. -->
        <div v-if="letterboxdNote" class="letterboxd-stars-note" role="status">
          <p class="letterboxd-stars-note-text">
            {{ letterboxdNote.title }} is now <strong>{{ starsFor(letterboxdNote.newStars) }}</strong><span v-if="letterboxdNote.letterboxdStars">. Letterboxd has {{ starsFor(letterboxdNote.letterboxdStars) }}</span>.
          </p>
          <div class="letterboxd-stars-note-actions">
            <a class="letterboxd-stars-note-open" :href="letterboxdNote.url" target="_blank" rel="noopener" @click="letterboxdNote = null">Update on Letterboxd</a>
            <button type="button" class="letterboxd-stars-note-dismiss" aria-label="Put this away" @click="letterboxdNote = null"><i class="bi bi-x-lg"></i></button>
          </div>
        </div>

        <!-- Top section: Centered poster -->
        <div v-if="topStructure(firstStickinessResult).poster_path" class="stickiness-poster text-center mb-3">
          <img
            class="rounded"
            :src="`https://image.tmdb.org/t/p/w500${topStructure(firstStickinessResult).poster_path}`"
            :alt="topStructure(firstStickinessResult).title"
            style="width: 120px; height: 180px; object-fit: cover;"
          >
        </div>

        <!-- Description text with conditional wording -->
        <div class="mb-3">
          <p v-if="!showSixMonthMessage" class="text-light mb-0">Rate how much you've been thinking and talking about {{ topStructure(firstStickinessResult).title }} since you watched it.</p>
          <p v-else class="text-light mb-0">Rate how much you've been thinking and talking about {{ topStructure(firstStickinessResult).title }} in the past 6 months.</p>
        </div>

        <!-- Rating change preview (always takes space) -->
        <div class="rating-preview alert py-2 mb-3 text-center"
             :class="{
               invisible: !stickinessRating || !ratingWithStickiness,
               'alert-success': stickinessRating && ratingWithStickiness && ratingWithStickiness > ratingWithoutStickiness,
               'alert-danger': stickinessRating && ratingWithStickiness && ratingWithStickiness < ratingWithoutStickiness,
               'alert-info': stickinessRating && ratingWithStickiness && ratingWithStickiness === ratingWithoutStickiness
             }">
          <small>
            <span v-if="ratingWithoutStickiness === ratingWithStickiness">Your rating won't change.</span>
            <span v-else>
              Rating: {{ ratingWithoutStickiness }} → <strong>{{ ratingWithStickiness }}</strong>
              <span v-if="starsMove" class="stars-change ms-1">
                · {{ starsFor(starsWithoutStickiness) || 'no stars' }} → <strong>{{ starsFor(starsWithStickiness) }}</strong>
              </span>
              <span v-if="rankWithoutStickiness !== rankWithStickiness" class="ms-2">
                (Rank: {{ rankWithoutStickiness }} → {{ rankWithStickiness }})
              </span>
            </span>
          </small>
        </div>

        <!-- Form section -->
        <div class="rating-interface">
          <!-- Stickiness menu. Not a <select>: on iOS a native select
               slides up its picker wheel and scrolls the page to keep the
               control above it (report, 2026-12-08). Then not six rows
               either: they made the card so tall that every score meant a
               scroll (report, 2026-12-09: "expands up into the space instead
               of down"). One button the old dropdown's height; its six rows
               float ABOVE it, over the poster and text, so the card never
               grows and the page never moves. -->
          <div ref="stickinessMenu" class="stickiness-menu mb-3">
            <div
              v-if="stickinessMenuOpen"
              class="stickiness-choices"
              role="radiogroup"
              aria-label="Stickiness"
            >
              <button
                v-for="choice in stickinessChoices"
                :key="choice.value"
                type="button"
                role="radio"
                class="stickiness-choice"
                :class="{ selected: stickinessRating === choice.value }"
                :aria-checked="stickinessRating === choice.value ? 'true' : 'false'"
                @click="pickStickiness(choice.value)"
              >
                <span class="stickiness-choice-value">{{ choice.value }}</span>
                <span class="stickiness-choice-label">{{ choiceLabel(choice) }}</span>
              </button>
            </div>
            <button
              type="button"
              class="stickiness-trigger"
              :class="{ open: stickinessMenuOpen, chosen: !!chosenStickiness }"
              aria-haspopup="true"
              :aria-expanded="stickinessMenuOpen ? 'true' : 'false'"
              @click="toggleStickinessMenu"
            >
              <span v-if="chosenStickiness" class="stickiness-choice-value">{{ chosenStickiness.value }}</span>
              <span class="stickiness-trigger-label">{{ chosenStickiness ? choiceLabel(chosenStickiness) : 'Rate Stickiness' }}</span>
              <i class="bi" :class="stickinessMenuOpen ? 'bi-chevron-down' : 'bi-chevron-up'" aria-hidden="true"></i>
            </button>
          </div>

          <!-- Action buttons -->
          <div class="d-flex justify-content-end gap-2">
            <button type="button" class="btn btn-secondary" @click="closeStickinessInline">Close</button>
            <button v-if="submittingStickiness" type="button" class="btn btn-primary" disabled>
              <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
            </button>
            <button v-else-if="resultsThatNeedStickiness[1]" type="button" class="btn btn-primary" :disabled="!stickinessRating" @click="addStickinessRating">
              Add Rating and Next
            </button>
            <template v-else>
              <!-- The last film: there's no next film to hold the note above,
                   so the card offers Letterboxd before it closes. -->
              <button v-if="pendingLetterboxdNote" type="button" class="btn btn-outline-light save-and-letterboxd" @click="addStickinessRating({ openLetterboxd: true })">
                Add and open Letterboxd
              </button>
              <button type="button" class="btn btn-primary" :disabled="!stickinessRating" @click="addStickinessRating">
                Add Rating
              </button>
            </template>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script>
import { getRating } from "../assets/javascript/GetRating.js";
import { stickinessCandidates } from "../assets/javascript/stickinessCandidates.js";
import cloneDeep from 'lodash/cloneDeep';
import { withoutShorts, includeShortsSetting } from '../assets/javascript/shorts.js';
import { normalizedRatingToStars } from '../assets/javascript/starRating.js';
import { starsFor, stickinessStarsNote, letterboxdFilmUrl } from '../assets/javascript/letterboxdFormat.js';
import { goTo } from '../utils/nativeShell.js';

// The two wordings: the one-week pass, and the six-month look back.
const STICKINESS_CHOICES = [
  { value: "0", firstPass: "I told people to avoid it", sixMonth: "Are you sure I watched that?" },
  { value: "1", firstPass: "I forgot it immediately", sixMonth: "I basically forgot about this movie" },
  { value: "2", firstPass: "I've been thinking about it and mentioning it", sixMonth: "Good or bad, it comes to mind" },
  { value: "3", firstPass: "I remember it often", sixMonth: "I think about it often" },
  { value: "4", firstPass: "I can't seem to stop thinking about it", sixMonth: "I reference it and think about it a lot" },
  { value: "5", firstPass: "It expanded my idea of what movies can be", sixMonth: "It expanded my idea of what movies can be" }
];

export default {
  name: "StickinessInline",
  props: {
    allEntriesWithFlatKeywordsAdded: {
      type: Array,
      required: true
    },
    showStickinessModal: {
      type: Boolean,
      required: true
    },
    // Open the form as soon as the prompt has something to show, instead of
    // waiting for a tap on the card — Home sets it when the app was opened
    // from a chore notification.
    autoOpen: {
      type: Boolean,
      default: false
    },
    // The clock to judge candidacy against, owned by Home so this card and
    // the gate that decides whether to render it can never disagree about
    // what time it is. Never Date.now() in here: see
    // stickinessCandidates.js.
    now: {
      type: Number,
      required: true
    }
  },
  emits: ['stickiness-updated'],
  data () {
    return {
      showStickinessInline: false,
      stickinessRating: "",
      stickinessChoices: STICKINESS_CHOICES,
      stickinessMenuOpen: false,
      submittingStickiness: false,
      // { title, newStars, letterboxdStars, url } for the film just scored.
      letterboxdNote: null
    }
  },
  watch: {
    // Both immediate: the request usually arrives before the library does
    // (autoOpen is set in Home's mounted, the films land from Firebase
    // later), but a hash navigation from another screen has them the other
    // way round.
    autoOpen: { immediate: true, handler: 'maybeAutoOpen' },
    promptOnScreen: { immediate: true, handler: 'maybeAutoOpen' },
    // A tap anywhere outside the menu closes it. Listened for only while
    // it is open, in the capture phase so nothing inside the page can stop it.
    stickinessMenuOpen (open) {
      if (open) document.addEventListener('pointerdown', this.onOutsidePointer, true);
      else document.removeEventListener('pointerdown', this.onOutsidePointer, true);
    },
    showStickinessInline (open) {
      if (!open) {
        this.stickinessMenuOpen = false;
        this.letterboxdNote = null;
      } else if (this.letterboxdLinked) {
        // The synced diary, so the note knows what Letterboxd shows now.
        this.$store.dispatch('ensureLetterboxdData');
      }
    }
  },
  beforeUnmount () {
    // A test's page can be gone before a late unmount runs (it failed two deploys' checks, 2026-12-10).
    if (typeof document === 'undefined') return;
    document.removeEventListener('pointerdown', this.onOutsidePointer, true);
  },
  computed: {
    chosenStickiness () {
      return STICKINESS_CHOICES.find((choice) => choice.value === this.stickinessRating) || null;
    },
    promptOnScreen () {
      return this.showStickinessModal && this.resultsThatNeedStickiness.length > 0;
    },
    currentLogIsTVLog () {
      return this.$store.state.currentLog === "tvLog";
    },
    // Was "N movies you've had time to sit with." Bug report, 2026-08-20: "I
    // don't like the language on the stickiness prompt like 'you've had time
    // to sit with' isn't that great? Can you reword that to me a bit more
    // direct?" The other prompt cards state a plain fact and leave the verb
    // to the action link — "2021 has enough films to hand out awards", "Three
    // films are sitting on the same score" — so this does too, and says what
    // is actually wanted rather than describing the passage of time.
    stickinessPromptText () {
      const count = this.resultsThatNeedStickiness.length;
      return `${count} movie${count === 1 ? '' : 's'} ${count === 1 ? 'is' : 'are'} ready for a stickiness score.`;
    },
    // Shorts by the setting, like every overall rank (store's rankedLibrary;
    // report 2026-12-05: ranks counted hidden shorts).
    rankingLibrary () {
      return withoutShorts(this.$store.getters.allMoviesAsArray, includeShortsSetting(this.$store.state));
    },
    allMoviesRanked () {
      return [...this.rankingLibrary].sort(this.sortByRating);
    },
    resultsThatNeedStickiness () {
      return stickinessCandidates(this.allEntriesWithFlatKeywordsAdded, {
        ratingOf: this.mostRecentRating,
        now: this.now
      });
    },
    firstStickinessResult () {
      return this.resultsThatNeedStickiness[0];
    },
    ratingWithoutStickiness () {
      if (!this.firstStickinessResult) return null;
      const tempResult = cloneDeep(this.firstStickinessResult);
      tempResult.ratings[this.mostRecentRatingIndex].stickiness = null;
      return getRating(this.firstStickinessResult).calculatedTotal;
    },
    ratingWithStickiness () {
      if (!this.stickinessRating && this.stickinessRating !== 0 && this.stickinessRating !== "0") {
        return null;
      }
      if (!this.firstStickinessResult) return null;
      const tempResult = cloneDeep(this.firstStickinessResult);
      tempResult.ratings[this.mostRecentRatingIndex].stickiness = parseFloat(this.stickinessRating);
      return getRating(tempResult).calculatedTotal;
    },
    rankWithoutStickiness () {
      if (!this.firstStickinessResult) return null;
      const index = this.allMoviesRanked.findIndex((movie) => movie.dbKey === this.firstStickinessResult.dbKey);
      return index === -1 ? null : index + 1;
    },
    rankWithStickiness () {
      if (!this.stickinessRating || !this.firstStickinessResult) return null;
      const tempResult = cloneDeep(this.firstStickinessResult);
      tempResult.ratings[this.mostRecentRatingIndex].stickiness = parseFloat(this.stickinessRating);
      const movies = [...this.rankingLibrary];
      const movieIndex = movies.findIndex((movie) => movie.dbKey === this.firstStickinessResult.dbKey);
      if (movieIndex === -1) return null;
      movies[movieIndex] = tempResult;
      const sortedMovies = movies.sort(this.sortByRating);
      return sortedMovies.findIndex((movie) => movie.dbKey === tempResult.dbKey) + 1;
    },
    mostRecentRatingIndex () {
      if (!this.firstStickinessResult) return 0;
      let mostRecentRating = this.firstStickinessResult.ratings[0];
      let mostRecentRatingIndex = 0;

      this.firstStickinessResult.ratings.forEach((rating, index) => {
        const ratingDate = rating.date ? new Date(rating.date).getTime() : 0;
        const mostRecentRatingDate = mostRecentRating.date ? new Date(mostRecentRating.date).getTime() : 0;

        if (!mostRecentRating.date) {
          mostRecentRating = rating;
          mostRecentRatingIndex = index;
        } else if (ratingDate && ratingDate > mostRecentRatingDate) {
          mostRecentRating = rating;
          mostRecentRatingIndex = index;
        }
      })

      return mostRecentRatingIndex;
    },
    letterboxdLinked () {
      const settings = this.$store.state.settings || {};
      return Boolean(settings.letterboxdConnected && settings.letterboxdUsername);
    },
    // Stars are the normalized score halved (starRating.js), the same ones
    // the Letterboxd log link carries.
    starsWithoutStickiness () {
      if (!this.firstStickinessResult) return null;
      return normalizedRatingToStars(getRating(this.firstStickinessResult)?.normalizedRating);
    },
    starsWithStickiness () {
      if (this.ratingWithStickiness === null || !this.firstStickinessResult) return null;
      const tempResult = cloneDeep(this.firstStickinessResult);
      tempResult.ratings[this.mostRecentRatingIndex].stickiness = parseFloat(this.stickinessRating);
      return normalizedRatingToStars(getRating(tempResult)?.normalizedRating);
    },
    starsMove () {
      return this.starsWithStickiness !== null && this.starsWithStickiness !== this.starsWithoutStickiness;
    },
    // What saving this score would leave to tell Letterboxd, or null.
    pendingLetterboxdNote () {
      if (!this.firstStickinessResult || this.ratingWithStickiness === null) return null;
      const movie = this.topStructure(this.firstStickinessResult);
      const note = stickinessStarsNote({
        beforeStars: this.starsWithoutStickiness,
        afterStars: this.starsWithStickiness,
        diaryNode: this.$store.state.letterboxdReviews?.[movie?.id],
        connected: this.letterboxdLinked && !this.currentLogIsTVLog
      });
      if (!note) return null;
      return { ...note, title: movie.title, url: letterboxdFilmUrl(movie.id) };
    },
    showSixMonthMessage () {
      if (!this.firstStickinessResult) return false;
      return this.mostRecentRating(this.firstStickinessResult).userAddedStickiness;
    }
  },
  methods: {
    starsFor,
    choiceLabel (choice) {
      return this.showSixMonthMessage ? choice.sixMonth : choice.firstPass;
    },
    toggleStickinessMenu () {
      this.stickinessMenuOpen = !this.stickinessMenuOpen;
    },
    pickStickiness (value) {
      this.stickinessRating = value;
      this.stickinessMenuOpen = false;
    },
    onOutsidePointer (event) {
      const menu = this.$refs.stickinessMenu;
      if (menu && menu.contains(event.target)) return;
      this.stickinessMenuOpen = false;
    },
    maybeAutoOpen () {
      if (this.autoOpen && this.promptOnScreen) this.showStickinessInline = true;
    },
    toggleStickinessInline () {
      this.showStickinessInline = true;
    },
    closeStickinessInline () {
      this.showStickinessInline = false;
      this.stickinessMenuOpen = false;
      this.stickinessRating = "";
      // One sitting = one prompt, whether it ended because the queue ran dry
      // or because the user closed it. Only meaningful when a quota is set
      // (`settings/stickinessPromptsPerDay`, unlimited by default — see
      // promptQuota.js); stamping it unconditionally keeps the record honest
      // for the moment a quota IS set.
      this.$store.dispatch('writeDurably', {
        path: 'settings/lastStickinessPromptAt',
        value: Date.now()
      });
    },
    topStructure (result) {
      if (this.currentLogIsTVLog) {
        return result.tvShow;
      } else {
        return result.movie;
      }
    },
    sortByRating (a, b) {
      const aRating = getRating(a)?.calculatedTotal;
      const bRating = getRating(b)?.calculatedTotal;

      if (aRating < bRating) {
        return 1;
      }
      if (aRating > bRating) {
        return -1;
      }

      return 0;
    },
    addStickinessRating ({ openLetterboxd = false } = {}) {
      this.submittingStickiness = true;
      // Worked out before the write moves the queue on to the next film.
      const note = this.pendingLetterboxdNote;

      const ratingIndex = this.mostRecentRatingIndex;
      // Which of the two stickiness passes this is: the one-week prompt the
      // first time, the six-month one after that.
      const isFirstStickinessPass = !this.firstStickinessResult.ratings[ratingIndex].userAddedStickiness;

      // .map(), NOT an object spread. Both branches here used to build
      // `ratings: { ...this.firstStickinessResult.ratings, [i]: {...} }` —
      // and spreading an ARRAY into an object literal yields a plain object
      // ({0: …, 1: …}) with NO `length`. GetRating.js bails on
      // `!media?.ratings?.length` and falls back to `{calculatedTotal: 0}`,
      // so the moment a movie was saved this way it lost `date`,
      // `userAddedStickiness` and its real score locally — which put it
      // straight back into resultsThatNeedStickiness (undefined flag reads
      // as "hasn't rated", missing date defaults to 2021 = "more than a week
      // ago") and showed its rating as 0.
      //
      // This was latent for a long time because setDBValue never wrote to
      // local state at all — the object went to Firebase, which normalises
      // sequential numeric keys back into an array, and the corrected shape
      // came back via the onValue listener. Switching this component to
      // writeDurably (which commits locally first, by design) made the
      // broken intermediate shape visible, surfacing as "the stickiness
      // prompt is still showing up when I don't really have a stickiness".
      // Stored data was never affected — only the local copy.
      const updatedRatings = this.firstStickinessResult.ratings.map((rating, index) => {
        if (index !== ratingIndex) return rating;
        return {
          ...rating,
          rating: this.ratingWithStickiness,
          stickiness: parseFloat(this.stickinessRating),
          ...(isFirstStickinessPass ? { userAddedStickiness: true } : { userAddedSixMonthStickiness: true })
        };
      });

      const movieWithRating = { ...this.firstStickinessResult, ratings: updatedRatings };

      // Captured BEFORE the write: writeDurably commits to local state
      // synchronously, so the moment it's dispatched firstStickinessResult
      // already points at the NEXT movie in the queue.
      const dbEntry = {
        path: `movieLog/${this.firstStickinessResult.dbKey}`,
        value: movieWithRating
      };

      // writeDurably (not setDBValue): commits locally first, then
      // durably queues before attempting the network write, so this
      // survives being offline (bug report - see CLAUDE.md's Offline
      // Support Extension section).
      this.$store.dispatch('writeDurably', dbEntry);
      this.$store.commit('flashSaved', 'Stickiness saved');

      this.submittingStickiness = false;
      this.stickinessRating = "";

      // Emit event to parent to update data
      this.$emit('stickiness-updated');

      // Bug report: "after each one it should just immediately take me to
      // the next stickiness that is ready to go." Two things were in the
      // way. (1) This whole block used to sit behind a 2-SECOND setTimeout
      // - a holdover from when the save had to round-trip before local
      // state caught up. writeDurably commits locally first, so there's
      // nothing left to wait for and the delay was pure dead time between
      // each entry. (2) Advancing relied on showStickinessInline merely
      // never having been set false; anything that knocked it back (a
      // remount, a transient empty list) dumped the player on the notice
      // banner with no way forward but tapping it again. Now staying on
      // the form is asserted explicitly, and the panel only collapses once
      // the queue is genuinely empty.
      if (this.resultsThatNeedStickiness.length) {
        this.showStickinessInline = true;
        this.letterboxdNote = note;
      } else {
        this.closeStickinessInline();
      }
      // The write is already queued durably, so leaving for Letterboxd is safe.
      if (openLetterboxd && note?.url) goTo(note.url);
    },
    mostRecentRating (media) {
      return getRating(media);
    }
  }
}
</script>

<style lang="scss" scoped>
@import '@/assets/scss/prompt-card';

// Stickiness inline animation
.stickiness-expand-enter-active,
.stickiness-expand-leave-active {
  transition: all 0.15s cubic-bezier(0.4, 0, 0.2, 1);
}

.stickiness-expand-enter-from {
  opacity: 0;
}

.stickiness-expand-enter-to {
  opacity: 1;
}

.stickiness-expand-leave-from {
  opacity: 1;
}

.stickiness-expand-leave-to {
  opacity: 0;
}

// Stickiness content styling
.stickiness-inline {
  .stickiness-container {
    /* Swapped in place of the prompt-card, so it keeps the card's page
       rhythm (see _prompt-card.scss). */
    margin-bottom: 0.5rem;
    margin-top: 0.25rem;

    /* Same surface as .prompt-card and every other panel in the app —
       #161616 on a #2e2e2e hairline. This used to be flat #4a4a4a with a
       #666 border, which is what the collapsed prompts looked like before
       they were reworked; the expanded forms have to move with them or the
       card changes colour the moment you tap it (2026-08-17).

       The class stays put rather than being swapped for .prompt-panel: a lot
       of form styling is nested under it, and .prompt-card's icon-plus-body
       flex row is the wrong layout for a form anyway. */
    background: #161616;
    border: 1px solid #2e2e2e;
    border-radius: 10px;
    cursor: pointer;
    transition: background 0.2s ease;

    .stickiness-notice-content {
      color: #fff;

      .alert-link {
        cursor: pointer;
        text-decoration: none;
        color: #fff;

        &:hover {
          text-decoration: underline;
        }
      }
    }

    // Remove cursor pointer when showing form
    &:has(.rating-interface) {
      cursor: default;
    }
  }

  .rating-preview {
    // Let Bootstrap alert classes handle colors
    small {
      font-weight: 500;
    }
  }
}

/* The Stickiness menu: one button, the old dropdown's height, whose six
   rows float ABOVE it (bottom: 100%) over the poster and text, so the card
   never grows (report, 2026-12-09). Rows and the button are #1e1e1e on the
   panel's #161616 with #ddd text (~13:1); the chosen row is a solid #0d6efd
   with white text (~4.5:1). */
.stickiness-menu {
  position: relative;
}

.stickiness-trigger {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  width: 100%;
  min-height: 44px;
  padding: 0.45rem 0.75rem;
  background: #1e1e1e;
  border: 1px solid #3a3a3a;
  border-radius: 8px;
  color: #ddd;
  text-align: left;
  font-size: 0.95rem;
  line-height: 1.25;
  -webkit-tap-highlight-color: transparent;
  touch-action: manipulation;

  .stickiness-trigger-label {
    flex: 1 1 auto;
  }

  .bi {
    flex: 0 0 auto;
    color: #ccc;
  }

  &:active {
    background: #2c2c2c;
  }

  &.open {
    border-color: #0d6efd;
  }
}

.stickiness-choices {
  position: absolute;
  left: 0;
  right: 0;
  bottom: calc(100% + 0.35rem);
  z-index: 5;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding: 0.35rem;
  background: #161616;
  border: 1px solid #3a3a3a;
  border-radius: 10px;
  box-shadow: 0 -6px 24px rgba(0, 0, 0, 0.6);
}

.stickiness-choice {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  width: 100%;
  min-height: 40px;
  padding: 0.35rem 0.65rem;
  background: #1e1e1e;
  border: 1px solid #3a3a3a;
  border-radius: 8px;
  color: #ddd;
  text-align: left;
  font-size: 0.9rem;
  line-height: 1.2;
  -webkit-tap-highlight-color: transparent;
  touch-action: manipulation;

  &:active {
    background: #2c2c2c;
  }

  &.selected {
    background: #0d6efd;
    border-color: #0d6efd;
    color: #fff;

    .stickiness-choice-value {
      background: #fff;
      color: #0d6efd;
    }

    &:active {
      background: #0b5ed7;
    }
  }
}

.stickiness-choice-value {
  flex: 0 0 1.6rem;
  height: 1.6rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #2e2e2e;
  color: #fff;
  font-weight: 700;
}

/* The Letterboxd note (report, 2026-12-24): #1e1e1e on the panel's #161616,
   #ddd text (~13:1); the button is Letterboxd's green with near-black type
   (~11:1). Press states only: this is a phone. */
.letterboxd-stars-note {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  margin-bottom: 0.75rem;
  padding: 0.5rem 0.6rem;
  background: #1e1e1e;
  border: 1px solid #3a3a3a;
  border-radius: 8px;
  color: #ddd;
}

.letterboxd-stars-note-text {
  flex: 1 1 auto;
  margin: 0;
  font-size: 0.88rem;
  line-height: 1.3;

  strong {
    color: #fff;
  }
}

.letterboxd-stars-note-actions {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 0.35rem;
}

.letterboxd-stars-note-open {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 0.75rem;
  border-radius: 8px;
  background: #00e054;
  color: #0b0b0b;
  font-weight: 700;
  font-size: 0.85rem;
  text-decoration: none;
  -webkit-tap-highlight-color: transparent;

  &:active {
    background: #00b845;
  }
}

.letterboxd-stars-note-dismiss {
  width: 44px;
  height: 44px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 0;
  border-radius: 8px;
  color: #ccc;
  -webkit-tap-highlight-color: transparent;

  &:active {
    background: #2c2c2c;
  }
}
</style>
