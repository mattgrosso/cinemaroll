<template>
  <!-- Wrapped (2026-12-02): Year in Review as full-screen cards, one finding
       each. Tap the right of the card (or anywhere but its left third) for the
       next, the left third to go back; arrow keys and Escape work too. The
       last card hands over to the full page. Cards come from wrapped.js. -->
  <div class="wrapped" role="dialog" aria-modal="true" :aria-label="`${year} Wrapped`">
    <div class="wrapped-progress" aria-hidden="true">
      <span
        v-for="(card, index) in cards"
        :key="card.key"
        class="wrapped-progress-step"
        :class="{ done: index < current, on: index === current }"
      ></span>
    </div>

    <button type="button" class="wrapped-close" aria-label="Close Wrapped" @click.stop="$emit('close')">
      <i class="bi bi-x-lg"></i>
    </button>

    <!-- Share this card as a picture (wrappedShare.js lays it out). The image
         is built while the card is up, so a tap can open the share sheet
         straight away; a slow build or a refused share shows it to save. -->
    <button
      v-if="card"
      type="button"
      class="wrapped-share"
      aria-label="Share this card"
      :disabled="shareBusy"
      @click.stop="shareCard"
    >
      <span v-if="shareBusy" class="spinner-border spinner-border-sm" aria-hidden="true"></span>
      <i v-else class="bi bi-box-arrow-up"></i>
    </button>

    <div v-if="preview" class="wrapped-preview" role="dialog" aria-label="Save this card" @click.stop>
      <img :src="preview.url" alt="This Wrapped card as a picture" class="wrapped-preview-image">
      <p class="wrapped-preview-hint">Press and hold the picture to save it.</p>
      <div class="wrapped-preview-actions">
        <button v-if="canShare" type="button" class="wrapped-button primary" @click.stop="sharePreview">Share</button>
        <button type="button" class="wrapped-button" @click.stop="closePreview">Done</button>
      </div>
    </div>
    <p v-if="shareError" class="wrapped-share-error" role="status">{{ shareError }}</p>

    <div
      v-if="card"
      :key="card.key"
      class="wrapped-card"
      :class="`wrapped-tone-${current % TONES}`"
      @click="tap"
    >
      <p class="wrapped-kicker">{{ card.kicker }}</p>

      <img
        v-if="card.photo"
        :src="`https://image.tmdb.org/t/p/w185${card.photo}`"
        alt=""
        class="wrapped-photo"
      >

      <p
        v-if="card.big"
        class="wrapped-big"
        :class="{ long: card.big.length > 12 }"
        :style="card.color ? { color: card.color } : null"
      >{{ card.big }}</p>
      <p class="wrapped-headline">{{ card.headline }}</p>

      <div v-if="card.posters && card.posters.length" class="wrapped-posters">
        <template v-for="(movie, index) in card.posters" :key="`${movie.id}-${index}`">
          <img
            v-if="movie.poster_path"
            :src="`https://image.tmdb.org/t/p/w342${movie.poster_path}`"
            :alt="movie.title"
            class="wrapped-poster"
            :class="{ solo: card.posters.length === 1 }"
          >
          <div v-else class="wrapped-poster wrapped-poster-blank" :class="{ solo: card.posters.length === 1 }">{{ movie.title }}</div>
        </template>
      </div>

      <p v-if="card.detail" class="wrapped-detail">{{ card.detail }}</p>

      <div v-if="card.final" class="wrapped-actions">
        <button type="button" class="wrapped-button primary" @click.stop="$emit('close')">See the full page</button>
        <button type="button" class="wrapped-button" @click.stop="current = 0">Watch again</button>
      </div>

      <p v-if="current === 0" class="wrapped-hint">Tap to go on</p>
    </div>
  </div>
</template>

<script>
import backgroundScrollLock from '../mixins/backgroundScrollLock.js';
import { drawWrappedShare } from '../utils/drawWrappedShare.js';
import { shareFileName } from '../assets/javascript/wrappedShare.js';
import { eventName, trackWhenOnline } from '../assets/javascript/usageEvents.js';

// How many background tones the cards cycle through (see the stylesheet).
const TONES = 6;
// A card must stay up this long before its picture is built, so flicking
// through the deck doesn't build one per card.
const PREBUILD_DELAY_MS = 500;

export default {
  name: 'WrappedDeck',
  // The deck covers the screen, but a fixed overlay doesn't stop the page
  // under it from scrolling on iOS (report, 2026-12-06: Settings scrolled
  // behind Wrapped). Held while mounted; the mixin releases it on unmount,
  // which covers closing the deck and leaving the screen alike.
  mixins: [backgroundScrollLock],
  props: {
    cards: { type: Array, required: true },
    year: { type: Number, required: true }
  },
  emits: ['close'],
  data () {
    return {
      current: 0,
      TONES,
      shareBusy: false,
      preview: null,
      shareError: null
    };
  },
  computed: {
    card () {
      return this.cards[Math.min(this.current, this.cards.length - 1)] || null;
    },
    canShare () {
      return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
    }
  },
  watch: {
    year () {
      this.current = 0;
      this.built = null;
      this.schedulePrebuild();
    },
    current () {
      this.shareError = null;
      this.schedulePrebuild();
    }
  },
  created () {
    // { key, promise, blob } for the card on screen. Kept off `data` on
    // purpose: a reactive proxy would never equal the entry it wraps.
    this.built = null;
  },
  mounted () {
    this.lockBackgroundScroll(true);
    window.addEventListener('keydown', this.onKey);
    this.schedulePrebuild();
  },
  beforeUnmount () {
    window.removeEventListener('keydown', this.onKey);
    clearTimeout(this.prebuildTimer);
    this.closePreview();
  },
  methods: {
    next () {
      if (this.current < this.cards.length - 1) this.current += 1;
    },
    back () {
      if (this.current > 0) this.current -= 1;
    },
    tap (event) {
      const box = event.currentTarget?.getBoundingClientRect?.();
      const x = event.clientX;
      if (box && box.width && Number.isFinite(x) && x - box.left < box.width / 3) this.back();
      else this.next();
    },
    // ---- Share this card ----
    cardImage (card, index) {
      const key = `${this.year}-${card.key}`;
      if (this.built?.key === key) return this.built.promise;
      const entry = { key, blob: null, promise: null };
      entry.promise = drawWrappedShare(card, { year: this.year, tone: index % TONES })
        .then((blob) => { entry.blob = blob; return blob; })
        .catch((error) => {
          if (this.built === entry) this.built = null;
          throw error;
        });
      this.built = entry;
      return entry.promise;
    },
    schedulePrebuild () {
      clearTimeout(this.prebuildTimer);
      this.prebuildTimer = setTimeout(() => {
        const card = this.card;
        if (card) this.cardImage(card, this.current).catch(() => { /* a tap retries */ });
      }, PREBUILD_DELAY_MS);
    },
    async shareCard () {
      const card = this.card;
      if (!card || this.shareBusy) return;
      trackWhenOnline(eventName('wrapped-share', card.key));
      this.shareError = null;
      const key = `${this.year}-${card.key}`;
      // Ready already: share inside the tap, which iOS insists on.
      const ready = this.built?.key === key && this.built.blob;
      let blob = ready || null;
      if (!blob) {
        this.shareBusy = true;
        try {
          blob = await this.cardImage(card, this.current);
        } catch (error) {
          console.warn('Wrapped card picture failed:', error);
          this.shareError = "Couldn't make the picture. Try again in a moment.";
          return;
        } finally {
          this.shareBusy = false;
        }
      }
      const file = new File([blob], shareFileName(card, this.year), { type: 'image/png' });
      const shared = await this.tryShare(file);
      if (!shared) this.openPreview(file);
    },
    // true when the share sheet took it (or was dismissed), false when the
    // device can't share a file or refused outside the tap.
    async tryShare (file) {
      if (!this.canShare) return false;
      if (navigator.canShare && !navigator.canShare({ files: [file] })) return false;
      try {
        await navigator.share({ files: [file], title: `${this.year} Wrapped` });
        return true;
      } catch (error) {
        if (error?.name === 'AbortError') return true;
        if (error?.name !== 'NotAllowedError') console.warn('Wrapped share failed:', error);
        return false;
      }
    },
    openPreview (file) {
      this.closePreview();
      this.preview = { file, url: URL.createObjectURL(file) };
    },
    async sharePreview () {
      if (this.preview && await this.tryShare(this.preview.file)) this.closePreview();
    },
    closePreview () {
      if (this.preview?.url) URL.revokeObjectURL(this.preview.url);
      this.preview = null;
    },
    onKey (event) {
      if (this.preview) {
        if (event.key === 'Escape') this.closePreview();
        return;
      }
      if (event.key === 'ArrowRight' || event.key === ' ') this.next();
      else if (event.key === 'ArrowLeft') this.back();
      else if (event.key === 'Escape') this.$emit('close');
    }
  }
};
</script>

<style scoped lang="scss">
/* Above the page and the bug button (990), like every other pop-up. */
.wrapped {
  background: #0d0b16;
  color: #fff;
  display: flex;
  flex-direction: column;
  inset: 0;
  overscroll-behavior: none;
  position: fixed;
  touch-action: manipulation;
  z-index: 1050;
}

.wrapped-progress {
  display: flex;
  gap: 3px;
  padding: calc(var(--safe-top, 0px) + 10px) 104px 0 12px;
}

.wrapped-progress-step {
  background: rgba(255, 255, 255, 0.25);
  border-radius: 2px;
  flex: 1 1 0;
  height: 3px;
}

.wrapped-progress-step.done,
.wrapped-progress-step.on { background: #fff; }

.wrapped-close {
  align-items: center;
  background: rgba(0, 0, 0, 0.35);
  border: none;
  border-radius: 50%;
  color: #fff;
  display: flex;
  font-size: 1.1rem;
  height: 40px;
  justify-content: center;
  position: absolute;
  right: 8px;
  top: calc(var(--safe-top, 0px) + 2px);
  width: 40px;
  z-index: 1;
}

.wrapped-close:active { transform: scale(0.92); }

/* Beside the X: same size, same look. */
.wrapped-share {
  align-items: center;
  background: rgba(0, 0, 0, 0.35);
  border: none;
  border-radius: 50%;
  color: #fff;
  display: flex;
  font-size: 1.1rem;
  height: 40px;
  justify-content: center;
  position: absolute;
  right: 56px;
  top: calc(var(--safe-top, 0px) + 2px);
  width: 40px;
  z-index: 1;
}

.wrapped-share:active { transform: scale(0.92); }
.wrapped-share:disabled { opacity: 0.8; }

.wrapped-share-error {
  background: rgba(0, 0, 0, 0.75);
  border-radius: 8px;
  color: #fff;
  font-size: 0.85rem;
  left: 50%;
  margin: 0;
  padding: 0.5rem 0.8rem;
  position: absolute;
  top: calc(var(--safe-top, 0px) + 52px);
  transform: translateX(-50%);
  white-space: nowrap;
  z-index: 2;
}

/* The picture to press and hold, over the card. */
.wrapped-preview {
  align-items: center;
  background: rgba(0, 0, 0, 0.92);
  display: flex;
  flex-direction: column;
  gap: 0.8rem;
  inset: 0;
  justify-content: center;
  padding: calc(var(--safe-top, 0px) + 1rem) 1.5rem 2rem;
  position: absolute;
  z-index: 3;
}

.wrapped-preview-image {
  border-radius: 12px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
  max-height: 68vh;
  max-width: 100%;
  object-fit: contain;
}

.wrapped-preview-hint {
  color: #ddd;
  font-size: 0.9rem;
  margin: 0;
}

.wrapped-preview-actions {
  display: flex;
  gap: 0.6rem;
  justify-content: center;
  width: min(100%, 18rem);
}

.wrapped-preview-actions .wrapped-button { flex: 1 1 0; }

.wrapped-card {
  animation: wrapped-in 0.35s ease-out;
  cursor: pointer;
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  justify-content: center;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 1.5rem 1.5rem 2.75rem;
  text-align: center;
  user-select: none;
  -webkit-user-select: none;
}

@keyframes wrapped-in {
  from { opacity: 0; transform: translateY(12px); }
  to { opacity: 1; transform: none; }
}

/* Dark tones only, so white text and the gold number stay well above 4.5:1. */
.wrapped-tone-0 { background: linear-gradient(160deg, #1f1147 0%, #43296b 60%, #7b3f6b 100%); }
.wrapped-tone-1 { background: linear-gradient(160deg, #0b2a3d 0%, #124e5e 60%, #1e6e63 100%); }
.wrapped-tone-2 { background: linear-gradient(160deg, #3a0f1f 0%, #6b1f37 60%, #8a3b2a 100%); }
.wrapped-tone-3 { background: linear-gradient(160deg, #12204a 0%, #203a7a 60%, #3a2f7a 100%); }
.wrapped-tone-4 { background: linear-gradient(160deg, #1f2a10 0%, #3b4d17 60%, #5b5a1a 100%); }
.wrapped-tone-5 { background: linear-gradient(160deg, #2a1440 0%, #5a1f5a 60%, #7a2a45 100%); }

.wrapped-kicker {
  color: #efe6ff;
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.14em;
  margin: 0 0 0.75rem;
  text-transform: uppercase;
}

.wrapped-big {
  color: #ffc107;
  font-size: 3.6rem;
  font-weight: 800;
  line-height: 1.05;
  margin: 0 0 0.5rem;
  overflow-wrap: anywhere;
}

.wrapped-big.long { font-size: 2.4rem; }

.wrapped-headline {
  font-size: 1.35rem;
  font-weight: 700;
  line-height: 1.3;
  margin: 0 auto;
  max-width: 26rem;
}

.wrapped-detail {
  color: #eee;
  font-size: 0.95rem;
  line-height: 1.45;
  margin: 1rem auto 0;
  max-width: 24rem;
}

.wrapped-posters {
  display: flex;
  gap: 0.6rem;
  justify-content: center;
  margin-top: 1.25rem;
}

.wrapped-poster {
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
  height: 150px;
  object-fit: cover;
  width: 100px;
}

.wrapped-poster.solo { height: 240px; width: 160px; }

.wrapped-poster-blank {
  align-items: center;
  background: #2b2b2b;
  color: #ddd;
  display: flex;
  font-size: 0.75rem;
  justify-content: center;
  padding: 0.4rem;
}

.wrapped-photo {
  border-radius: 50%;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
  height: 140px;
  margin: 0 auto 1rem;
  object-fit: cover;
  width: 140px;
}

.wrapped-actions {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  margin: 2rem auto 0;
  width: min(100%, 18rem);
}

.wrapped-button {
  background: rgba(0, 0, 0, 0.35);
  border: 1px solid rgba(255, 255, 255, 0.5);
  border-radius: 999px;
  color: #fff;
  font-weight: 700;
  padding: 0.7rem 1rem;
}

.wrapped-button.primary {
  background: #ffc107;
  border-color: #ffc107;
  color: #1a1a1a;
}

.wrapped-button:active { transform: scale(0.97); }

.wrapped-hint {
  color: #ddd;
  font-size: 0.8rem;
  margin: 2rem 0 0;
}
</style>
