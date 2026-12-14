<template>
  <div class="favorite-composers">
    <!-- The one-time fetch of music credits (backfillMusicCredits.js). The
         list re-ranks when it lands. #ccc: legible on the dark pane. -->
    <p v-if="creditsRun.status === 'running'" class="music-credits-progress" role="status">
      Fetching music credits for your library: {{ creditsRun.completed.toLocaleString() }} of {{ creditsRun.total.toLocaleString() }}
    </p>
    <p class="music-list-caption">{{ caption }}</p>
    <ul>
      <li v-for="entry in topTenList" :key="entry.name" class="favorite-list-item col-3" @click="openComposerModal(entry)">
        <div class="portrait-wrapper" v-if="entry.details && entry.details.profile_path">
          <img
            :src="`https://image.tmdb.org/t/p/w92${entry.details.profile_path}`"
            :alt="entry.name"
            class="portrait"
          />
        </div>
        <div class="portrait-wrapper" v-else>
          <img
            src="../assets/images/Image_not_available.png"
            :alt="entry.name"
            class="portrait"
          />
        </div>
        <span class="name">
          {{ entry.name }}
          <span v-if="entry.finalScore != null" class="person-score">{{ entry.finalScore.toFixed(2) }}</span>
        </span>
      </li>
    </ul>
    <FavoriteTuner :levers="tunerLevers" @update="onTunerUpdate" @reset="resetTuner" />
    <!-- One shared modal for all eight sections; each used to carry
         its own copy, which is how they drifted apart. -->
    <PersonModal
      v-if="showModal && selectedComposer"
      :person="selectedComposer"
      :role-label="kind === 'songs' ? 'Songs' : 'Score'"
      :rank="rankOfComposer"
      :library-average="libraryAverageScore"
      @close="closeComposerModal"
      @search="searchForComposer"
      @select-film="goToFilm"
    />
  </div>
</template>

<script>
import FavoriteTuner from "./FavoriteTuner.vue";
import favoriteTuning from "../mixins/favoriteTuning.js";
import { getRating } from "../assets/javascript/GetRating.js";
import { gatherMusicPeople, musicPersonScore, soundtrackAverage } from "../assets/javascript/musicCredits.js";
import { musicCreditsRun, ensureMusicCredits } from "../utils/musicCreditsRun.js";
import PersonModal from "./PersonModal.vue";

// One component, two lists (2026-12-14): Score (who wrote the music, the old
// Composers list) and Songs (who picked it; FavoriteSongs.vue sets `kind`).
// Both rank by the Soundtrack criterion, not the overall score: the question
// is the music. Score keeps the old 'composer' tuning key so saved levers stay.
const TUNING_KEYS = { score: 'composer', songs: 'songs' };
const TUNING_DEFAULTS = Object.freeze({
  minEntries: 5,
  // Brian's method (adopted for every Favorite section, 2026-08-15) has
  // exactly these levers — see personLogScore in logScoreRankings.js.
  rankWeight: 7,
  bayesianWeight: 7,
});

export default {
  components: { FavoriteTuner, PersonModal },
  mixins: [favoriteTuning],
  props: {
    kind: {
      type: String,
      default: 'score'
    },
    allEntriesWithFlatKeywordsAdded: {
      type: Array,
      required: true
    }
  },
  data () {
    return {
      topTenList: [],
      tuningKey: TUNING_KEYS[this.kind] || TUNING_KEYS.score,
      creditsRun: musicCreditsRun,
      tuningDefaults: TUNING_DEFAULTS,
      minEntries: 5,
      // minEntries: Minimum number of movies you must have seen from a composer for them to be considered.
      //   Increase: Only composers you've seen more movies from will appear (list is more exclusive).
      //   Decrease: composers with fewer movies seen can appear (list is more inclusive).
      showModal: false,
      selectedComposer: null,
    }
  },
  computed: {
    caption () {
      return this.kind === 'songs'
        ? 'Who picked the songs: music supervisors, and the director of any film with no score. Ranked by your Soundtrack scores.'
        : 'Who wrote the score. Ranked by your Soundtrack scores.';
    },
    rankOfComposer () {
      if (!this.selectedComposer) return null;
      const index = this.topTenList.findIndex((p) => p.name === this.selectedComposer.name);
      return index >= 0 ? index + 1 : null;
    },
    tunerLevers () {
      return [
        {
          key: 'minEntries',
          label: 'Minimum films',
          value: this.minEntries,
          min: 1,
          max: 15,
          step: 1,
          help: 'How many of their films you must have rated before they qualify. Higher = shorter, more exclusive list.'
        },
        {
          key: 'rankWeight',
          label: 'Best-work emphasis',
          value: this.rankWeight,
          min: 1,
          max: 15,
          step: 1,
          help: 'Films count best-first with declining weight R/(R+rank). Low = masterpieces dominate; high = the whole filmography matters.'
        },
        {
          key: 'bayesianWeight',
          label: 'Small-sample caution',
          value: this.bayesianWeight,
          min: 0,
          max: 15,
          step: 1,
          help: "How many films someone needs before you believe their average — thin filmographies get pulled toward your library average by B/(B+n). 0 = no pull; high = only deep careers can top the list."
        },
      ];
    },
  },
  watch: {
    // The credits backfill just finished: re-gather with what it added.
    'creditsRun.status' (status) {
      if (status === 'done') this.buildTopTwelveList();
    }
  },
  mounted () {
    // Older films lack the music credits these lists read; fetch them once.
    if (this.$store?.state) ensureMusicCredits(this.$store);
  },
  methods: {
    async buildTopTwelveList () {
      // Phase 1 (once per data load): gather everyone credited with this
      // kind of music, one film each (musicCredits.js).
      this.peopleData = gatherMusicPeople(this.allEntriesWithFlatKeywordsAdded, this.kind);
      await this.rescore();
    },
    async rescore () {
      // Phase 2 (every tuner change): Brian's method, nothing else — plain
      // composite ratings through personLogScore (rank weighting + Bayesian
      // pull). TMDB details are fetched only for portraits.
      const seq = ++this.rescoreSeq;
      const globalAvg = soundtrackAverage(this.allEntriesWithFlatKeywordsAdded, getRating);
      const scored = this.peopleData
        .filter(p => p.entries.length >= this.minEntries)
        .map(p => ({
          name: p.name,
          entries: p.entries,
          count: p.entries.length,
          finalScore: musicPersonScore(p, getRating, globalAvg, { rankWeight: this.rankWeight, bayesianWeight: this.bayesianWeight })
        }))
        .filter(p => p.finalScore !== null)
        .sort((a, b) => b.finalScore - a.finalScore)
        .slice(0, 12);
      // Render the ranking IMMEDIATELY — it is computed entirely from local
      // data. Portraits are a TMDB lookup and stream in after. Awaiting all
      // 12 lookups before assigning meant a slow/throttled TMDB left the
      // whole section blank, names and scores included.
      if (seq !== this.rescoreSeq) return;
      this.topTenList = scored;
      scored.forEach((person, index) => {
        this.getCachedDetails(person.name).then((details) => {
          if (seq === this.rescoreSeq) {
            const row = this.topTenList[index];
            if (row && row.name === person.name) {
              this.topTenList[index] = { ...row, details };
            }
          }
          return null;
        }).catch(() => null);
      });
    },
    // Where they sit in this list, for the modal's "#3" badge.
    goToFilm (film) {
      this.closeComposerModal();
      const id = film?.movie?.id;
      if (id) this.$router.push(`/movie/${id}`);
    },
    openComposerModal (entry) {
      this.selectedComposer = entry;
      this.showModal = true;
      document.body.classList.add('no-scroll');
    },
    closeComposerModal () {
      this.showModal = false;
      this.selectedComposer = null;
      document.body.classList.remove('no-scroll');
    },
    searchForComposer () {
      const name = this.selectedComposer?.name;
      this.closeComposerModal();
      if (name) this.updateSearchValue(name);
    },
  }
};
</script>

<style lang="scss">
.favorite-composers {
  .music-list-caption,
  .music-credits-progress {
    color: #ccc;
    font-size: 0.8rem;
    margin: 0 0 0.5rem;
    text-align: center;
  }

  align-items: center;
  color: #fff;
  display: flex;
  flex-direction: column;
  justify-content: center;
  width: 100%;

  ul {
    display: flex;
    flex-wrap: wrap;
    list-style: none;
    margin: 0;
    padding: 0;
    width: 100%;

    .favorite-list-item {
      align-items: center;
      cursor: pointer;
      display: flex;
      min-height: 36px;
      position: relative;

      .portrait-wrapper {
        align-items: center;
        display: flex;
        justify-content: center;
        padding: 4px;
        width: 100%;

        .portrait {
          border-radius: 6px;
          height: auto;
          object-fit: cover;
          width: 100%;
        }

        .placeholder {
          background: #444;
          height: auto;
          width: 48px;
        }
      }

      .name {
        /* Name left, Log Score right — "so I can see how close the races
           are". The score never shrinks; the name gives way instead. */
        align-items: baseline;
        display: flex;
        gap: 3px;
        justify-content: space-between;
        background: #00000069;
        border-bottom-left-radius: 6px;
        border-bottom-right-radius: 6px;
        bottom: 4px;
        color: #fff;
        font-size: 0.5rem;
        left: 4px;
        padding: 2px 4px;
        position: absolute;
        right: 4px;

        .person-score {
          color: #9ec5fe;
          flex: 0 0 auto;
          font-weight: 700;
        }
      }
    }
  }

}

body.no-scroll {
  overflow: hidden !important;
}
</style>