<template>
  <MediaResultGrid :mediaList="displayList" :isTVShow="currentLogIsTVLog" @select="pick" />
  <!-- A film found on TMDB opens its sheet first (report 2026-12-28: "I often
       want to talk about a movie before I've watched it"): the summary, where
       to stream it, friends' scores, and "Talk it over with Claude" with no
       spoilers. Rating is the sheet's main button. TV shows still go straight
       to rating; the sheet only knows TMDB movies. -->
  <MoviePreview v-if="!currentLogIsTVLog" :movie="previewing" @close="previewing = null" @rate="rateFromPreview" />
</template>

<script>
import MediaResultGrid from './MediaResultGrid.vue';
import MoviePreview from './MoviePreview.vue';

export default {
  components: { MediaResultGrid, MoviePreview },
  props: {
    quickPick: {
      type: Boolean,
      required: false,
      default: false
    },
    mediaList: {
      type: Array,
      required: false,
      default: null
    }
  },
  data () {
    return { previewing: null };
  },
  computed: {
    currentLogIsTVLog () {
      return this.$store.state.currentLog === "tvLog";
    },
    searchResults () {
      if (this.quickPick) {
        // Six: two rows on a phone, one on anything wider (it was three, with the screen empty below).
        return this.$store.state.newEntrySearchResults.slice(0, 6);
      } else {
        return this.$store.state.newEntrySearchResults;
      }
    },
    displayList () {
      if (this.mediaList && this.mediaList.length) {
        return this.mediaList;
      } else {
        return this.searchResults;
      }
    }
  },
  methods: {
    pick (media) {
      if (this.currentLogIsTVLog || media?.id == null) {
        this.rateMedia(media);
        return;
      }
      this.previewing = { id: media.id, title: media.title || media.name || '', poster_path: media.poster_path, release_date: media.release_date, source: media };
    },
    rateFromPreview (media) {
      this.previewing = null;
      this.rateMedia(media);
    },
    rateMedia (media) {
      if (this.currentLogIsTVLog) {
        this.$store.commit('setTVShowToRate', media);
        this.$router.push('/rate-tv-show');
      } else {
        this.$store.commit('setMovieToRate', media);
        this.$router.push('/rate-movie');
      }
    },
  },
}
</script>
