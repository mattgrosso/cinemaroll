<template>
  <div class="media-result-grid mx-auto">
    <ul class="p-0 d-flex justify-content-around flex-wrap">
      <li class="card shadow border" v-for="media in mediaList" :key="media.id" @click="$emit('select', media)">
        <!-- Taste-match badge (Brian-survey D1): rendered only when the
             caller computed matchPct — search results never carry it. -->
        <span v-if="media.matchPct" class="match-badge">{{ media.matchPct }}% match</span>
        <img
          v-if="media.poster_path"
          class="card-img-top"
          :src="`https://image.tmdb.org/t/p/w500${media.poster_path}`"
          align="center"
        >
        <img
          v-else
          class="card-img-top not-found"
          src="../assets/images/Image_not_available.png"
          align="center"
        >
        <!-- The whole title (house rule: titles are never clipped; it was cut
             at thirteen letters) and the year large enough to tell two films
             of one name apart. -->
        <p class="card-text" :title="getTitle(media)">
          <span class="card-title-line">{{ getTitle(media) }}</span>
          <span class="card-date-line">{{ getReleaseDate(media) }}</span>
          <!-- Per-item attribution, same opt-in shape as matchPct: only the
               callers that computed a note pass one. -->
          <span v-if="media.note" class="media-note">{{ media.note }}</span>
        </p>
      </li>
    </ul>
  </div>
</template>

<script>
// Pure presentational card grid for a list of TMDB search results - extracted
// out of PickMedia.vue so the reconciliation flow (ReconcilePlaceholder.vue,
// matching an offline placeholder rating against real TMDB results) can
// reuse the exact same rendering instead of a second, drifting copy.
// PickMedia.vue keeps its own navigation (setMovieToRate + push) as its
// @select handler; ReconcilePlaceholder.vue uses a different one.
export default {
  props: {
    mediaList: {
      type: Array,
      required: false,
      default: () => []
    },
    isTVShow: {
      type: Boolean,
      required: false,
      default: false
    }
  },
  emits: ['select'],
  methods: {
    getTitle (media) {
      return this.isTVShow ? media.name : media.title;
    },
    getReleaseDate (media) {
      return this.isTVShow ? media.first_air_date : media.release_date;
    }
  },
}
</script>

<style lang="scss">
  /* Dark tiles in a grid that fills the width it is given: three across on
     a phone, more on anything wider (2026-12-10: three small white cards in a
     row with the rest of the screen empty; "the suggested movies really
     should be using the space more effectively"). */
  .media-result-grid {
    max-width: 832px;

    ul {
      display: grid !important;
      gap: 10px;
      grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
      list-style: none;
      margin: 0.75rem 0 1.25rem;

      .card {
        background: #17181b;
        border: 1px solid #2e2e2e !important;
        border-radius: 6px;
        box-shadow: none !important;
        cursor: pointer;
        overflow: hidden;
        width: auto;

        &:active {
          filter: brightness(0.8);
        }

        .card-img-top {
          aspect-ratio: 2 / 3;
          border-radius: 0;
          object-fit: cover;
        }

        .not-found {
          object-fit: contain;
          padding: 12px;
        }

        p {
          color: #eee;
          display: flex;
          flex-direction: column;
          font-size: 0.82rem;
          gap: 2px;
          line-height: 1.2;
          margin: 0;
          padding: 8px 8px 9px;
          text-align: left;
        }

        .card-title-line {
          font-weight: 700;
          overflow-wrap: anywhere;
        }

        .card-date-line {
          color: #c4c4c4;
          font-size: 0.78rem;
        }
      }
    }
  }

.card {
  position: relative;
}

.match-badge {
  background: rgba(0, 0, 0, 0.8);
  border: 1px solid #3a3a3a;
  border-radius: 999px;
  color: #ffc107;
  font-size: 0.65rem;
  font-weight: 700;
  left: 6px;
  padding: 0.15rem 0.5rem;
  position: absolute;
  top: 6px;
  z-index: 2;
}
</style>
