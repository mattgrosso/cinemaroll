<template>
  <div class="shared-list">
    <header class="shared-list-head">
      <a class="shared-list-brand" href="https://www.cinemaroll.org/">Cinema Roll</a>
    </header>

    <p v-if="loading" class="shared-list-status" role="status">
      <span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Loading the list…
    </p>

    <div v-else-if="missing" class="shared-list-missing">
      <p class="missing-title">This list isn't here.</p>
      <p class="missing-text">The link may be old or mistyped. Ask whoever sent it to share it again.</p>
    </div>

    <article v-else-if="list">
      <h1 class="shared-list-title">{{ list.title }}</h1>
      <p class="shared-list-by">
        <template v-if="list.by">From {{ list.by }}'s Cinema Roll</template><template v-else>From a Cinema Roll library</template><template v-if="list.total"> of {{ list.total.toLocaleString() }} films</template>
      </p>
      <p v-if="list.intro" class="shared-list-intro">{{ list.intro }}</p>
      <p v-if="list.answer" class="shared-list-answer">{{ list.answer }}</p>
      <p v-if="list.judged" class="shared-list-judged">Claude chose these from what it knows about the films. It may have missed some or got one wrong.</p>

      <div v-if="list.table && list.table.rows" class="shared-table">
        <div class="shared-table-head">
          <span>{{ list.table.heading }}</span>
          <span>{{ tableCounts }}<template v-if="tableHasScores"> · avg {{ list.table.scoreOn || 'score' }}</template></span>
        </div>
        <ol class="shared-groups">
          <li v-for="(group, index) in list.table.rows" :key="group.name" class="shared-group">
            <span class="shared-place">{{ index + 1 }}</span>
            <span class="shared-words">
              <span class="shared-name">{{ group.name }}</span>
              <span v-if="group.best" class="shared-note">Best: {{ group.best }}</span>
            </span>
            <span class="shared-group-count">{{ (group.viewings ?? group.films).toLocaleString() }}</span>
            <span v-if="group.averageScore !== null && group.averageScore !== undefined" class="shared-score">{{ formatScore(group.averageScore) }}</span>
          </li>
        </ol>
      </div>

      <ol v-if="list.films.length" class="shared-list-films">
        <li v-for="(film, index) in list.films" :key="`${film.id}-${index}`" class="shared-film">
          <a class="shared-film-link" :href="filmLink(film)" target="_blank" rel="noopener">
            <span class="shared-place">{{ index + 1 }}</span>
            <img
              v-if="film.poster"
              class="shared-poster"
              :src="`https://image.tmdb.org/t/p/w154${film.poster}`"
              :alt="film.title"
              loading="lazy"
            >
            <span v-else class="shared-poster shared-poster-blank" aria-hidden="true"></span>
            <span class="shared-words">
              <span class="shared-name">{{ film.title }}<span v-if="film.year" class="shared-year"> ({{ film.year }})</span></span>
              <span v-if="film.note" class="shared-note">{{ film.note }}</span>
            </span>
            <span v-if="film.score !== null && film.score !== undefined" class="shared-score">{{ formatScore(film.score) }}</span>
          </a>
        </li>
      </ol>

      <p class="shared-list-foot">Scores are out of 10. Made with <a href="https://www.cinemaroll.org/">Cinema Roll</a>.</p>
    </article>
  </div>
</template>

<script>
// A list someone made with "Ask Claude for a list" and shared (report
// 2026-12-21). Open to anyone with the link, signed in or not: it reads only
// the AI service's public GET /shared-list/<id>, never the database, so no
// database rule opens anything. Replaces the old ShareDBResults page, which
// Matt "never really liked".
import { formatScore } from '../assets/javascript/formatScore.js';
import { fetchWithTimeout } from '../utils/networkHealth.js';

export default {
  name: 'SharedList',
  data () {
    return { loading: true, missing: false, list: null };
  },
  async mounted () {
    this.$store.commit('setShowHeader', false);
    try {
      const response = await fetchWithTimeout(`${process.env.VUE_APP_AI_API_URL}/shared-list/${encodeURIComponent(this.$route.params.id)}`);
      if (!response.ok) throw new Error(`status ${response.status}`);
      const list = await response.json();
      if (!list || !Array.isArray(list.films)) throw new Error('no films');
      this.list = list;
      document.title = `${list.title} · Cinema Roll`;
    } catch {
      this.missing = true;
    } finally {
      this.loading = false;
    }
  },
  beforeUnmount () {
    this.$store.commit('setShowHeader', true);
  },
  computed: {
    tableCounts () {
      return (this.list?.table?.rows || []).some((group) => group.viewings !== undefined && group.viewings !== null) ? 'Viewings' : 'Films';
    },
    tableHasScores () {
      return (this.list?.table?.rows || []).some((group) => group.averageScore !== null && group.averageScore !== undefined);
    }
  },
  methods: {
    formatScore,
    // Letterboxd knows every film by its TMDB id, and it's where a friend
    // would go to read about one.
    filmLink (film) {
      return film.id ? `https://letterboxd.com/tmdb/${film.id}/` : `https://www.google.com/search?q=${encodeURIComponent(`${film.title} ${film.year || ''} film`)}`;
    }
  }
};
</script>

<style lang="scss" scoped>
.shared-list {
  color: #eee;
  margin: 0 auto;
  max-width: 640px;
  padding: calc(var(--safe-top, 0px) + 1rem) 1rem 3rem;
}

.shared-list-head {
  margin-bottom: 1rem;
}

.shared-list-brand {
  color: #fff;
  font-family: 'Lobster', cursive;
  font-size: 1.5rem;
  text-decoration: none;
}

.shared-list-status {
  align-items: center;
  color: #ccc;
  display: flex;
  gap: 0.5rem;
}

.shared-list-missing {
  padding: 4rem 0 2rem;
  text-align: center;
}

.missing-title {
  font-size: 1.3rem;
  font-weight: 700;
  margin: 0 0 0.5rem;
}

.missing-text {
  color: #ccc;
}

.shared-list-title {
  font-size: 1.6rem;
  font-weight: 700;
  margin: 0 0 0.25rem;
}

.shared-list-by,
.shared-list-intro {
  color: #ccc;
  margin: 0 0 0.6rem;
}

.shared-list-judged {
  color: #ccc;
  font-size: 0.9rem;
  margin: 0 0 0.9rem;
}

.shared-list-answer {
  color: #fff;
  font-size: 1.1rem;
  line-height: 1.45;
  margin: 0 0 0.9rem;
}

.shared-table {
  margin: 0 0 1.25rem;
}

.shared-table-head {
  border-bottom: 1px solid #2e2e2e;
  color: #ccc;
  display: flex;
  font-size: 0.8rem;
  justify-content: space-between;
  letter-spacing: 0.04em;
  padding: 0 0 0.35rem;
  text-transform: uppercase;
}

.shared-groups {
  list-style: none;
  margin: 0;
  padding: 0;
}

.shared-group {
  align-items: center;
  border-bottom: 1px solid #2e2e2e;
  color: #eee;
  display: flex;
  gap: 0.8rem;
  min-height: 48px;
  padding: 0.45rem 0;
}

.shared-group-count {
  color: #fff;
  flex: none;
  font-size: 1.1rem;
  font-weight: 700;
}

.shared-list-films {
  list-style: none;
  margin: 1rem 0 0;
  padding: 0;
}

.shared-film + .shared-film {
  border-top: 1px solid #2e2e2e;
}

.shared-film-link {
  align-items: center;
  color: #eee;
  display: flex;
  gap: 0.8rem;
  min-height: 44px;
  padding: 0.6rem 0;
  text-decoration: none;

  &:active { background: #1f1f1f; }
}

.shared-place {
  color: #ccc;
  flex: 0 0 1.9rem;
  font-size: 1.05rem;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  text-align: right;
}

.shared-poster {
  border-radius: 4px;
  flex: 0 0 56px;
  height: 84px;
  object-fit: cover;
  width: 56px;
}

.shared-poster-blank {
  background: #2e2e2e;
}

.shared-words {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
}

.shared-name {
  font-weight: 600;
}

.shared-year,
.shared-note {
  color: #ccc;
  font-weight: 400;
}

.shared-note {
  font-size: 0.85rem;
}

.shared-score {
  flex: 0 0 auto;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
}

.shared-list-foot {
  color: #ccc;
  font-size: 0.85rem;
  margin-top: 1.5rem;

  a { color: #fff; }
}
</style>
