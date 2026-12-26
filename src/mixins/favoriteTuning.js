import { getRating } from "../assets/javascript/GetRating.js";
import { fetchWithTimeout } from '../utils/networkHealth.js';
import { globalAverage } from "../assets/javascript/logScore.js";
import ErrorLogService from "../services/ErrorLogService.js";

// How many people a section shows at first, and how many more each
// "Load more" tap adds (Matt, 2026-12-26: "show me the next 12, and I can
// keep going down the list").
export const PEOPLE_PAGE = 12;

/**
 * Shared machinery for the "Favorite <people>" sections (directors, actors,
 * writers, …). This holds ONLY the parts that are identical across every
 * section and carry no per-type meaning: the TMDB details cache, the Firebase
 * load/save of tuner values, the tuner event wiring, and the stale-rescore
 * guard. Each component keeps its OWN tuningDefaults, lever values, gather
 * logic, scoring, and tunerLevers — so every section stays independently
 * tunable. See FavoriteDirectors.vue for the canonical consumer.
 *
 * A consuming component MUST provide:
 *   data:    tuningKey (String), tuningDefaults (Object), one data prop per
 *            lever key in tuningDefaults.
 *   computed: tunerLevers (Array passed to <FavoriteTuner>).
 *   methods: averageRating(list, weights?), buildTopTwelveList(), rescore().
 *   rescore() hands its full ranking to showRanked (crew) or walkCast (cast);
 *   the mixin pages it 12 at a time (loadMorePeople, <FavoriteLoadMore>).
 */
export default {
  data () {
    return {
      // name -> TMDB details (or null). Cached so re-scoring on a tuner change
      // never re-hits the API.
      detailsCache: {},
      // name -> in-flight lookup promise. Portrait fetches are no longer
      // awaited before the list renders, so two rescores can overlap;
      // without this they would each issue their own request for the same
      // person (caught by the "does not re-hit TMDB" test).
      detailsInFlight: {},
      // Gathered people for the current library load; shape is component-defined.
      peopleData: [],
      // Bumped each rescore so a slower async rescore can detect it was
      // superseded and drop its (now stale) result.
      rescoreSeq: 0,
      // The whole ranking behind the shown rows (topTenList is the first
      // N of it). Crew sections fill it in showRanked.
      rankedPeople: [],
      // Cast sections can't know who's next without a TMDB gender check, so
      // they keep the scored candidates and how far the walk has got.
      castRanked: null,
      castCursor: 0,
      castKeep: null,
      // A cast walk is running (Load more reads "Loading…" meanwhile).
      peopleWalking: false
    };
  },
  computed: {
    hasMorePeople () {
      if (this.castRanked) return this.castCursor < this.castRanked.length;
      return this.topTenList.length < this.rankedPeople.length;
    },
    // The library-wide average, for PersonModal's "vs your library" figure.
    // Type-agnostic, so it belongs here rather than in eight copies — and
    // every section already has the entries it needs.
    libraryAverageScore () {
      return globalAverage(this.allEntriesWithFlatKeywordsAdded, getRating);
    }
  },
  async mounted () {
    this.loadPersistedTuning();
    this.waitForDataAndBuildList();
  },
  methods: {
    getRating,
    updateSearchValue (value) {
      this.$emit('updateSearchValue', value);
    },
    mostRecentRating (result) {
      if (result.ratings && result.ratings.length) {
        return result.ratings[result.ratings.length - 1];
      }
      return {};
    },
    async waitForDataAndBuildList () {
      if (Array.isArray(this.allEntriesWithFlatKeywordsAdded) && this.allEntriesWithFlatKeywordsAdded.length > 0) {
        await this.buildTopTwelveList();
      } else {
        setTimeout(this.waitForDataAndBuildList, 100);
      }
    },
    async getDetailsForCastMember (personName) {
      const query = encodeURIComponent(personName);
      const url = `https://api.themoviedb.org/3/search/person?api_key=${process.env.VUE_APP_TMDB_API_KEY}&query=${query}`;
      try {
        const response = await fetchWithTimeout(url);
        if (!response.ok) {
          throw new Error('Failed to fetch from TMDB');
        }
        const data = await response.json();
        return data.results && data.results.length > 0 ? data.results[0] : null;
      } catch (error) {
        console.error('Error fetching TMDB person:', error);
        ErrorLogService.error('Error fetching TMDB person:', error);
        return null;
      }
    },
    async getCachedDetails (name) {
      // Cache by name (including null misses) so slider re-scores never re-fetch.
      if (Object.prototype.hasOwnProperty.call(this.detailsCache, name)) {
        return this.detailsCache[name];
      }
      if (this.detailsInFlight[name]) {
        return this.detailsInFlight[name];
      }
      const lookup = this.getDetailsForCastMember(name).then((details) => {
        this.detailsCache[name] = details;
        delete this.detailsInFlight[name];
        return details;
      }).catch((error) => {
        delete this.detailsInFlight[name];
        throw error;
      });
      this.detailsInFlight[name] = lookup;
      return lookup;
    },
    bayesianAverage (list, weights = null, globalAvgOverride = null) {
      // Weighted Bayesian average. globalAvgOverride lets rescore() compute the
      // (lever-dependent) library-wide average ONCE per pass instead of per
      // person — identical result when omitted. Uses the component's own
      // averageRating, so each section's blend/plain rating is respected.
      const n = weights ? weights.reduce((a, b) => a + b, 0) : list.length;
      const c = this.confidenceNumber;
      const avg = parseFloat(this.averageRating(list, weights));
      const globalAvg = globalAvgOverride !== null
        ? globalAvgOverride
        : parseFloat(this.averageRating(this.allEntriesWithFlatKeywordsAdded));
      return (n / (n + c)) * avg + (c / (n + c)) * globalAvg;
    },
    loadPersistedTuning () {
      const saved = this.$store.state.settings &&
        this.$store.state.settings.favoriteTuning &&
        this.$store.state.settings.favoriteTuning[this.tuningKey];
      if (!saved) return;
      Object.keys(this.tuningDefaults).forEach(key => {
        if (typeof saved[key] === 'number' && !isNaN(saved[key])) {
          this[key] = saved[key];
        }
      });
    },
    persistTuning () {
      const values = {};
      Object.keys(this.tuningDefaults).forEach(key => { values[key] = this[key]; });
      const existing = (this.$store.state.settings && this.$store.state.settings.favoriteTuning) || {};
      // Optimistic local update so the change is reflected immediately.
      this.$store.commit('setSettings', {
        ...this.$store.state.settings,
        favoriteTuning: { ...existing, [this.tuningKey]: values }
      });
      this.$store.dispatch('writeDurably', {
        path: `settings/favoriteTuning/${this.tuningKey}`,
        value: values
      });
    },
    async onTunerUpdate ({ key, value }) {
      if (!(key in this.tuningDefaults)) return;
      this[key] = value;
      this.persistTuning();
      await this.rescore();
    },
    // Crew sections: show the first page of a fresh ranking (a tuner change
    // starts over at 12).
    showRanked (scored, seq) {
      if (seq !== this.rescoreSeq) return;
      this.rankedPeople = scored;
      this.topTenList = [];
      this.revealRanked(PEOPLE_PAGE, seq);
    },
    // Rows render at once (the ranking is all local data); portraits are a
    // TMDB lookup, fetched only for the rows just revealed, and stream in.
    revealRanked (count, seq) {
      const start = this.topTenList.length;
      const rows = this.rankedPeople.slice(start, count);
      this.topTenList = [...this.topTenList, ...rows];
      rows.forEach((person, i) => {
        const index = start + i;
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
    // Cast sections: walk a fresh ranking from the top. The old rows stay up
    // until the new first page is ready, as before.
    async walkCast (ranked, keep, seq) {
      if (seq !== this.rescoreSeq) return;
      this.castRanked = ranked;
      this.castCursor = 0;
      this.castKeep = keep;
      await this.revealCast(PEOPLE_PAGE, [], seq);
    },
    async revealCast (count, base, seq) {
      this.peopleWalking = true;
      const found = [];
      let cursor = this.castCursor;
      while (cursor < this.castRanked.length && base.length + found.length < count) {
        const cand = this.castRanked[cursor];
        const details = await this.getCachedDetails(cand.name).catch(() => null);
        if (seq !== this.rescoreSeq) return; // superseded by a newer rescore
        cursor++;
        if (details && typeof details.gender === 'number' && this.castKeep(details)) {
          found.push({ ...cand, details });
        }
      }
      if (seq !== this.rescoreSeq) return;
      this.castCursor = cursor;
      this.topTenList = [...base, ...found];
      this.peopleWalking = false;
    },
    async loadMorePeople () {
      if (this.peopleWalking || !this.hasMorePeople) return;
      const seq = this.rescoreSeq;
      const count = this.topTenList.length + PEOPLE_PAGE;
      if (this.castRanked) {
        await this.revealCast(count, this.topTenList, seq);
      } else {
        this.revealRanked(count, seq);
      }
    },
    async resetTuner () {
      Object.keys(this.tuningDefaults).forEach(key => { this[key] = this.tuningDefaults[key]; });
      this.persistTuning();
      await this.rescore();
    }
  }
};
