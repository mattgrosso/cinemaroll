<template>
  <div class="link-in">
    <p v-if="!failed" class="link-in-line">Finding that film…</p>
    <template v-else>
      <p class="link-in-line">{{ failed }}</p>
      <button type="button" class="link-in-button" @click="$router.replace('/')">Go to your library</button>
    </template>
  </div>
</template>

<script>
// A link from another site or app (src/utils/linkIn.js, public/developers.html):
// turns a TMDB or IMDb id into your film page or the log screen.
import axios from 'axios';
import { parseLinkTarget, linkDestination } from '../utils/linkIn.js';

const TMDB = 'https://api.themoviedb.org/3';

export default {
  name: 'LinkIn',
  data () {
    return { failed: '' };
  },
  created () {
    this.$store.commit('setShowHeader', false);
    this.follow();
  },
  beforeUnmount () {
    this.$store.commit('setShowHeader', true);
  },
  methods: {
    async follow () {
      const mode = this.$route.meta.linkMode;
      const target = parseLinkTarget({ id: this.$route.params.id, source: this.$route.meta.linkSource });
      if (!target) {
        this.failed = "That link doesn't name a film Cinema Roll can look up.";
        return;
      }
      const apiKey = process.env.VUE_APP_TMDB_API_KEY;
      try {
        let tmdbId = target.tmdbId;
        if (target.imdbId) {
          const found = await axios.get(`${TMDB}/find/${target.imdbId}`, { params: { api_key: apiKey, external_source: 'imdb_id' } });
          const hit = found.data?.movie_results?.[0];
          if (!hit) {
            this.failed = `Cinema Roll couldn't find a film for IMDb ${target.imdbId}.`;
            return;
          }
          tmdbId = String(hit.id);
        }
        await this.libraryLoaded();
        const inLibrary = (this.$store.getters.allMediaAsArray || []).some((r) => String(r.movie?.id) === tmdbId);
        const where = linkDestination(mode, tmdbId, inLibrary);
        if (where.path) {
          this.$router.replace(where.path);
          return;
        }
        const { data } = await axios.get(`${TMDB}/movie/${tmdbId}`, { params: { api_key: apiKey } });
        this.$store.commit('setMovieToRate', {
          id: data.id,
          title: data.title,
          release_date: data.release_date,
          poster_path: data.poster_path,
          backdrop_path: data.backdrop_path,
          overview: data.overview
        });
        this.$router.replace('/rate-movie');
      } catch (error) {
        if (error?.response?.status === 404) {
          this.failed = "Cinema Roll couldn't find that film.";
        } else {
          console.warn('Link-in lookup failed:', error);
          this.failed = "Cinema Roll couldn't look that film up just now. Try the link again in a moment.";
        }
      }
    },
    libraryLoaded () {
      if (this.$store.state.dbLoaded) return Promise.resolve();
      return new Promise((resolve) => {
        const stop = this.$watch(() => this.$store.state.dbLoaded, (loaded) => {
          if (loaded) { stop(); resolve(); }
        });
      });
    }
  }
}
</script>

<style scoped>
.link-in {
  align-items: center;
  background: #212529;
  color: #f8f9fa;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  justify-content: center;
  min-height: 60vh;
  padding: 2rem 1.25rem;
  text-align: center;
}

.link-in-line {
  color: #dee2e6;
  margin: 0;
  max-width: 24rem;
}

.link-in-button {
  background: #f8f9fa;
  border: 0;
  border-radius: 999px;
  color: #212529;
  font-weight: 600;
  padding: 0.6rem 1.2rem;
}

.link-in-button:active {
  opacity: 0.8;
}
</style>
