<template>
  <div v-if="showStickinessModal && (resultsThatNeedStickiness.length || lockedResult)" class="stickiness-inline">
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

      <!-- Inline Content. Report 2026-12-26: the score is chosen for its own
           sake, with nothing on show about what it will do to the film's
           score. Only once it is locked in does the card say, in words,
           which way the score moved (stickinessVerdict.js). -->
      <div v-else key="form" class="stickiness-container">
        <!-- After the lock: what it did, then on to the next film. -->
        <div v-if="lockedResult" class="stickiness-locked" role="status">
          <div class="stickiness-head">
            <img
              v-if="lockedResult.posterPath"
              class="stickiness-poster"
              :src="`https://image.tmdb.org/t/p/w185${lockedResult.posterPath}`"
              :alt="lockedResult.title"
            >
            <div class="stickiness-head-text">
              <span class="stickiness-kicker">Locked in: {{ lockedResult.value }}</span>
              <h3 class="stickiness-title">{{ lockedResult.title }}</h3>
              <p class="stickiness-question">{{ lockedResult.label }}</p>
            </div>
          </div>

          <p v-if="lockedResult.verdict" class="stickiness-verdict" :class="`stickiness-verdict-${lockedResult.verdict.direction}`">
            <i class="bi" :class="verdictIcon(lockedResult.verdict.direction)" aria-hidden="true"></i>
            <span>{{ lockedResult.verdict.text }}</span>
          </p>

          <!-- The film moved into other stars and Letterboxd still shows the
               old ones (report, 2026-12-24). -->
          <div v-if="lockedResult.letterboxdNote" class="letterboxd-stars-note">
            <p class="letterboxd-stars-note-text">
              It's now <strong>{{ starsFor(lockedResult.letterboxdNote.newStars) }}</strong><span v-if="lockedResult.letterboxdNote.letterboxdStars">; Letterboxd still has {{ starsFor(lockedResult.letterboxdNote.letterboxdStars) }}</span>.
            </p>
            <a class="letterboxd-stars-note-open" :href="lockedResult.letterboxdNote.url" target="_blank" rel="noopener">Update on Letterboxd</a>
          </div>

          <div class="stickiness-actions">
            <button v-if="resultsThatNeedStickiness.length" type="button" class="stickiness-button stickiness-button-quiet" @click="closeStickinessInline">Close</button>
            <button v-if="resultsThatNeedStickiness.length" type="button" class="stickiness-button stickiness-button-go stickiness-next" @click="nextFilm">
              Next film
            </button>
            <button v-else type="button" class="stickiness-button stickiness-button-go stickiness-done" @click="closeStickinessInline">
              Done
            </button>
          </div>
        </div>

        <!-- Choosing. -->
        <div v-else-if="firstStickinessResult" class="stickiness-choose">
          <div class="stickiness-head">
            <img
              v-if="topStructure(firstStickinessResult).poster_path"
              class="stickiness-poster"
              :src="`https://image.tmdb.org/t/p/w185${topStructure(firstStickinessResult).poster_path}`"
              :alt="topStructure(firstStickinessResult).title"
            >
            <div class="stickiness-head-text">
              <span class="stickiness-kicker">{{ showSixMonthMessage ? 'Six months on' : 'Stickiness' }}</span>
              <h3 class="stickiness-title">{{ topStructure(firstStickinessResult).title }}</h3>
              <p class="stickiness-question">
                {{ showSixMonthMessage ? 'How much has it been on your mind these past six months?' : 'How much have you been thinking and talking about it since you watched it?' }}
              </p>
            </div>
          </div>

          <!-- Six round buttons in one row, never a <select> (iOS's picker
               scrolled the page, report 2026-12-08) and never a menu: the row
               fits, so the card never grows and the page never moves. -->
          <div class="stickiness-scale" role="radiogroup" aria-label="Stickiness">
            <button
              v-for="choice in stickinessChoices"
              :key="choice.value"
              type="button"
              role="radio"
              class="stickiness-choice"
              :class="{ selected: stickinessRating === choice.value }"
              :aria-checked="stickinessRating === choice.value ? 'true' : 'false'"
              :aria-label="`${choice.value}: ${choiceLabel(choice)}`"
              @click="pickStickiness(choice.value)"
            >
              {{ choice.value }}
            </button>
          </div>
          <p class="stickiness-choice-words" :class="{ empty: !chosenStickiness }">
            {{ chosenStickiness ? choiceLabel(chosenStickiness) : 'Pick a number' }}
          </p>

          <div class="stickiness-actions">
            <button type="button" class="stickiness-button stickiness-button-quiet" @click="closeStickinessInline">Close</button>
            <button type="button" class="stickiness-button stickiness-button-go stickiness-lock" :disabled="!stickinessRating || submittingStickiness" @click="addStickinessRating">
              Lock it in
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script>
import { getRating } from "../assets/javascript/GetRating.js";
import { stickinessCandidates } from "../assets/javascript/stickinessCandidates.js";
import { stickinessVerdict } from "../assets/javascript/stickinessVerdict.js";
import cloneDeep from 'lodash/cloneDeep';
import { normalizedRatingToStars } from '../assets/javascript/starRating.js';
import { starsFor, stickinessStarsNote, letterboxdFilmUrl } from '../assets/javascript/letterboxdFormat.js';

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
  // `hold`: true while a locked-in result is on show, so Home keeps this
  // card up even after the last film leaves the queue.
  emits: ['stickiness-updated', 'hold'],
  data () {
    return {
      showStickinessInline: false,
      stickinessRating: "",
      stickinessChoices: STICKINESS_CHOICES,
      submittingStickiness: false,
      // { title, posterPath, value, label, verdict, letterboxdNote } for the
      // film just locked in; null while choosing.
      lockedResult: null
    }
  },
  watch: {
    // Both immediate: the request usually arrives before the library does
    // (autoOpen is set in Home's mounted, the films land from Firebase
    // later), but a hash navigation from another screen has them the other
    // way round.
    autoOpen: { immediate: true, handler: 'maybeAutoOpen' },
    promptOnScreen: { immediate: true, handler: 'maybeAutoOpen' },
    showStickinessInline (open) {
      if (!open) {
        this.clearLocked();
      } else if (this.letterboxdLinked) {
        // The synced diary, so the note knows what Letterboxd shows now.
        this.$store.dispatch('ensureLetterboxdData');
      }
    },
    // Put away (the X) while a result was up: let it go.
    showStickinessModal (shown) {
      if (!shown) this.clearLocked();
    }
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
    resultsThatNeedStickiness () {
      return stickinessCandidates(this.allEntriesWithFlatKeywordsAdded, {
        ratingOf: this.mostRecentRating,
        now: this.now
      });
    },
    firstStickinessResult () {
      return this.resultsThatNeedStickiness[0];
    },
    // The film as it would be with the chosen score. Worked out for the save
    // and for the verdict told AFTER it; never shown while choosing.
    withChosenStickiness () {
      if (!this.firstStickinessResult || !this.chosenStickiness) return null;
      const tempResult = cloneDeep(this.firstStickinessResult);
      tempResult.ratings[this.mostRecentRatingIndex].stickiness = parseFloat(this.stickinessRating);
      return tempResult;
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
    showSixMonthMessage () {
      if (!this.firstStickinessResult) return false;
      return this.mostRecentRating(this.firstStickinessResult).userAddedStickiness;
    }
  },
  beforeUnmount () {
    if (this.lockedResult) this.$emit('hold', false);
  },
  methods: {
    starsFor,
    choiceLabel (choice) {
      return this.showSixMonthMessage ? choice.sixMonth : choice.firstPass;
    },
    verdictIcon (direction) {
      if (direction === 'up') return 'bi-arrow-up-circle-fill';
      if (direction === 'down') return 'bi-arrow-down-circle-fill';
      return 'bi-dash-circle-fill';
    },
    pickStickiness (value) {
      this.stickinessRating = value;
    },
    maybeAutoOpen () {
      if (this.autoOpen && this.promptOnScreen) this.showStickinessInline = true;
    },
    toggleStickinessInline () {
      this.showStickinessInline = true;
    },
    clearLocked () {
      if (!this.lockedResult) return;
      this.lockedResult = null;
      this.$emit('hold', false);
    },
    nextFilm () {
      this.clearLocked();
      if (!this.resultsThatNeedStickiness.length) this.closeStickinessInline();
    },
    closeStickinessInline () {
      this.showStickinessInline = false;
      this.stickinessRating = "";
      this.clearLocked();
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
    // What saving this score would leave to tell Letterboxd, or null. Stars
    // are the normalized score halved (starRating.js), the same ones the
    // Letterboxd log link carries.
    letterboxdNoteFor (film, chosen) {
      const movie = this.topStructure(film);
      const note = stickinessStarsNote({
        beforeStars: normalizedRatingToStars(getRating(film)?.normalizedRating),
        afterStars: normalizedRatingToStars(getRating(chosen)?.normalizedRating),
        diaryNode: this.$store.state.letterboxdReviews?.[movie?.id],
        connected: this.letterboxdLinked && !this.currentLogIsTVLog
      });
      if (!note) return null;
      return { ...note, title: movie.title, url: letterboxdFilmUrl(movie.id) };
    },
    addStickinessRating () {
      const film = this.firstStickinessResult;
      const chosen = this.withChosenStickiness;
      if (!film || !chosen || this.submittingStickiness) return;
      this.submittingStickiness = true;

      // Everything the result needs, worked out before the write moves the
      // queue on to the next film.
      const before = getRating(film)?.calculatedTotal;
      const after = getRating(chosen)?.calculatedTotal;
      const movie = this.topStructure(film);
      const locked = {
        title: movie?.title,
        posterPath: movie?.poster_path || null,
        value: this.stickinessRating,
        label: this.choiceLabel(this.chosenStickiness),
        verdict: stickinessVerdict(before, after),
        letterboxdNote: this.letterboxdNoteFor(film, chosen)
      };

      const ratingIndex = this.mostRecentRatingIndex;
      // Which of the two stickiness passes this is: the one-week prompt the
      // first time, the six-month one after that.
      const isFirstStickinessPass = !film.ratings[ratingIndex].userAddedStickiness;

      // .map(), NOT an object spread. Spreading an ARRAY into an object
      // literal yields a plain object ({0: …, 1: …}) with NO `length`;
      // GetRating.js bails on `!media?.ratings?.length` and falls back to
      // `{calculatedTotal: 0}`, so the film lost its date, its
      // `userAddedStickiness` and its real score locally and went straight
      // back into the queue. See .claude/rules/data-writes.md.
      const updatedRatings = film.ratings.map((rating, index) => {
        if (index !== ratingIndex) return rating;
        return {
          ...rating,
          rating: after,
          stickiness: parseFloat(this.stickinessRating),
          ...(isFirstStickinessPass ? { userAddedStickiness: true } : { userAddedSixMonthStickiness: true })
        };
      });

      // Captured BEFORE the write: writeDurably commits to local state
      // synchronously, so the moment it's dispatched firstStickinessResult
      // already points at the NEXT movie in the queue.
      const dbEntry = {
        path: `movieLog/${film.dbKey}`,
        value: { ...film, ratings: updatedRatings }
      };

      // Hold the card first: on the last film the queue empties with the
      // write, and Home would otherwise hand the slot to the next notice.
      this.lockedResult = locked;
      this.$emit('hold', true);

      // writeDurably (not setDBValue): commits locally first, then durably
      // queues before attempting the network write, so this survives being
      // offline.
      this.$store.dispatch('writeDurably', dbEntry);

      this.submittingStickiness = false;
      this.stickinessRating = "";
      this.showStickinessInline = true;

      this.$emit('stickiness-updated');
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

/* The stickiness card (redesigned 2026-12-26). The panel is the app's
   #161616 on a #2e2e2e hairline, like every prompt card. Contrast, on
   #161616: title #fff (~18:1), question and words #ccc (~11:1), kicker
   green #24d776 (~10:1); a number button #1e1e1e with #eee (~14:1), the
   chosen one green with near-black #0b0b0b (~11:1). Press states only. */
.stickiness-inline .stickiness-container {
  /* Swapped in place of the prompt-card, so it keeps the card's page
     rhythm (see _prompt-card.scss). */
  margin-bottom: 0.5rem;
  margin-top: 0.25rem;
  padding: 0.9rem;
  background: #161616;
  border: 1px solid #2e2e2e;
  border-radius: 12px;
  color: #ddd;
}

.stickiness-head {
  display: flex;
  align-items: flex-start;
  gap: 0.85rem;
  margin-bottom: 0.9rem;
}

.stickiness-poster {
  flex: 0 0 auto;
  width: 64px;
  height: 96px;
  object-fit: cover;
  border-radius: 6px;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5);
}

.stickiness-head-text {
  flex: 1 1 auto;
  min-width: 0;
}

.stickiness-kicker {
  display: block;
  color: #24d776;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.stickiness-title {
  margin: 0.15rem 0 0.3rem;
  color: #fff;
  font-size: 1.1rem;
  font-weight: 700;
  line-height: 1.2;
}

.stickiness-question {
  margin: 0;
  color: #ccc;
  font-size: 0.9rem;
  line-height: 1.3;
}

/* One row of six round buttons. 44 points each fits a 320-point phone. */
.stickiness-scale {
  display: flex;
  justify-content: space-between;
  gap: 0.35rem;
}

.stickiness-choice {
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 1px solid #3a3a3a;
  background: #1e1e1e;
  color: #eee;
  font-size: 1.05rem;
  font-weight: 700;
  -webkit-tap-highlight-color: transparent;
  touch-action: manipulation;
  transition: background 0.15s ease, transform 0.15s ease;

  &:active {
    background: #2c2c2c;
  }

  &.selected {
    background: #24d776;
    border-color: #24d776;
    color: #0b0b0b;
    transform: scale(1.08);

    &:active {
      background: #1fbf68;
    }
  }
}

/* Two lines of room always, so a long label never makes the card jump. */
.stickiness-choice-words {
  min-height: 2.6em;
  margin: 0.6rem 0 0.75rem;
  color: #eee;
  font-size: 0.95rem;
  line-height: 1.3;
  text-align: center;

  &.empty {
    color: #ccc;
  }
}

.stickiness-verdict {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  margin: 0 0 0.75rem;
  padding: 0.65rem 0.75rem;
  background: #1e1e1e;
  border: 1px solid #2e2e2e;
  border-radius: 10px;
  color: #fff;
  font-size: 1rem;
  font-weight: 600;
  line-height: 1.3;

  .bi {
    flex: 0 0 auto;
    font-size: 1.25rem;
  }

  /* Icon colours on #1e1e1e: green ~9:1, coral ~6:1, grey ~9:1. */
  &.stickiness-verdict-up .bi { color: #24d776; }
  &.stickiness-verdict-down .bi { color: #ff7a6b; }
  &.stickiness-verdict-same .bi { color: #bbb; }
}

.stickiness-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}

.stickiness-button {
  min-height: 44px;
  padding: 0 1.1rem;
  border-radius: 999px;
  border: 1px solid #3a3a3a;
  font-weight: 700;
  font-size: 0.95rem;
  -webkit-tap-highlight-color: transparent;
  touch-action: manipulation;
}

.stickiness-button-quiet {
  background: transparent;
  color: #ddd;

  &:active {
    background: #2c2c2c;
  }
}

.stickiness-button-go {
  background: #24d776;
  border-color: #24d776;
  color: #0b0b0b;

  &:active {
    background: #1fbf68;
  }

  /* Disabled stays legible: #999 on #2a2a2a (~5:1). */
  &:disabled {
    background: #2a2a2a;
    border-color: #3a3a3a;
    color: #999;
  }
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

</style>
