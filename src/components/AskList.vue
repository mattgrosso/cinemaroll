<template>
  <div class="ask-list-screen">
    <BackLink/>
    <h1 class="ask-list-title">Ask Claude for a list</h1>
    <p class="ask-list-subtitle">Say what you want from your films, like "my bottom 10" or "every Paul Newman film, best to worst". You get a list you can share as a link.</p>

    <form class="ask-list-form" @submit.prevent="ask">
      <textarea
        ref="promptInput"
        v-model="prompt"
        class="ask-list-input"
        rows="3"
        maxlength="400"
        placeholder="My 10 least favorite movies"
        aria-label="What list do you want?"
        :disabled="asking"
      />
      <button type="submit" class="ask-list-go" :disabled="asking || !prompt.trim()">
        {{ asking ? 'Making your list…' : (list ? 'Ask again' : 'Make my list') }}
      </button>
    </form>

    <p v-if="asking" class="ask-list-status" role="status">
      <span class="spinner-border spinner-border-sm" aria-hidden="true"></span>
      {{ searches ? `Looked through your films ${searches} ${searches === 1 ? 'way' : 'ways'}…` : 'Reading your ask…' }}
    </p>
    <p v-if="error" class="ask-list-error" role="alert">{{ error }}</p>

    <section v-if="list && !asking" class="ask-list-result">
      <h2 class="result-title">{{ list.title }}</h2>
      <p v-if="list.intro" class="result-intro">{{ list.intro }}</p>
      <p v-if="!list.films.length" class="result-empty">Nothing in your films matched that. Try asking another way.</p>

      <div v-if="list.films.length" class="result-share">
        <template v-if="!shareUrl">
          <button type="button" class="share-button" :disabled="saving" @click="makeLink">
            <i class="bi bi-link-45deg" aria-hidden="true"></i> {{ saving ? 'Making the link…' : 'Get a link to share' }}
          </button>
        </template>
        <template v-else>
          <p class="share-url">{{ shareUrl }}</p>
          <div class="share-actions">
            <button v-if="canShare" type="button" class="share-button" @click="shareLink">
              <i class="bi bi-box-arrow-up" aria-hidden="true"></i> Share
            </button>
            <button type="button" class="share-button" @click="copyLink">
              <i class="bi bi-clipboard" aria-hidden="true"></i> {{ copied ? 'Copied' : 'Copy link' }}
            </button>
          </div>
        </template>
        <p v-if="shareError" class="ask-list-error">{{ shareError }}</p>
      </div>

      <ol class="result-films">
        <li v-for="(film, index) in list.films" :key="film.id" class="result-film">
          <router-link :to="`/movie/${film.id}`" class="result-film-link">
            <span class="result-place">{{ index + 1 }}</span>
            <img
              v-if="film.poster"
              class="result-poster"
              :src="`https://image.tmdb.org/t/p/w92${film.poster}`"
              :alt="film.title"
              loading="lazy"
            >
            <span v-else class="result-poster result-poster-blank" aria-hidden="true"></span>
            <span class="result-words">
              <span class="result-name">{{ film.title }}<span v-if="film.year" class="result-year"> ({{ film.year }})</span></span>
              <span v-if="film.note" class="result-note">{{ film.note }}</span>
            </span>
            <span class="result-score">{{ formatScore(film.score) }}</span>
          </router-link>
        </li>
      </ol>
    </section>
  </div>
</template>

<script>
// "Ask Claude for a list" (report 2026-12-21). Opened from the quiet link
// under Home's search box, carrying whatever was typed there. Claude asks for
// searches (aws-lambda/askList.js) and this screen answers them from the
// library on the device (assets/javascript/askList.js), one model turn per
// call, until Claude hands over the list. Sharing is a separate, deliberate
// tap: only then is the list saved, under a random id, and a link made.
import BackLink from './games/BackLink.vue';
import { getRating } from '../assets/javascript/GetRating.js';
import { withoutShorts, includeShortsSetting } from '../assets/javascript/shorts.js';
import { formatScore } from '../assets/javascript/formatScore.js';
import { libraryRows, libraryOverview, answerTurn, resolveList, sharedListUrl } from '../assets/javascript/askList.js';
import { postToAi, describeAiFailure } from '../utils/aiRequest.js';
import { trackWhenOnline } from '../assets/javascript/usageEvents.js';

const MAX_TURNS = 8;

export default {
  name: 'AskList',
  components: { BackLink },
  data () {
    return {
      prompt: String(this.$route.query.q || ''),
      asking: false,
      searches: 0,
      list: null,
      error: null,
      saving: false,
      shareUrl: null,
      shareError: null,
      copied: false
    };
  },
  computed: {
    canShare () {
      return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
    }
  },
  mounted () {
    if (!this.prompt) this.$nextTick(() => this.$refs.promptInput?.focus());
  },
  methods: {
    formatScore,
    rows () {
      const entries = withoutShorts(this.$store.getters.allMoviesAsArray, includeShortsSetting(this.$store.state));
      const ranks = this.$store.getters.overallRankByDbKey;
      return libraryRows(entries, {
        scoreOf: (entry) => getRating(entry)?.calculatedTotal,
        rankOf: (entry) => ranks.get(entry.dbKey)
      });
    },
    async ask () {
      const prompt = this.prompt.trim();
      if (!prompt || this.asking) return;
      if (!this.$store.state.dbLoaded) {
        this.error = 'Your library is still loading. Try again in a moment.';
        return;
      }
      this.asking = true;
      this.error = null;
      this.list = null;
      this.shareUrl = null;
      this.shareError = null;
      this.searches = 0;
      trackWhenOnline('ask-list');
      try {
        const rows = this.rows();
        const overview = libraryOverview(rows);
        const turns = [];
        for (let i = 0; i < MAX_TURNS; i++) {
          const { data } = await this.askTurn({ prompt, overview, turns });
          if (data?.list) {
            this.list = { ...resolveList(rows, data.list), total: rows.length };
            return;
          }
          if (!data?.turn) {
            this.error = data?.error || 'No list came back. Try asking another way.';
            return;
          }
          const answer = answerTurn(rows, data.turn);
          this.searches += answer.content.length;
          turns.push(data.turn, answer);
        }
        this.error = 'That took too many tries. Try asking more simply.';
      } catch (error) {
        const failure = describeAiFailure(error);
        const said = error?.response?.data?.error;
        this.error = error?.response?.status === 429 && said
          ? said
          : (failure.expected ? "Couldn't reach Claude just now. Try again in a moment." : 'Something went wrong making the list. Try again.');
        if (!failure.expected) console.error(`Ask for a list failed: ${failure.reason}`);
      } finally {
        this.asking = false;
      }
    },
    // A cold start plus Claude's first look took 22 seconds once in testing,
    // near the gateway's 30. A turn that times out or finds the service busy
    // is asked once more; the turn is the same, so nothing is lost.
    async askTurn (payload) {
      try {
        return await postToAi('/list-ask', payload);
      } catch (error) {
        const status = error?.response?.status;
        const retry = status === 503 || status === 504 || (!status && describeAiFailure(error).expected);
        if (!retry) throw error;
        return postToAi('/list-ask', payload);
      }
    },
    async makeLink () {
      if (!this.list?.films?.length || this.saving) return;
      this.saving = true;
      this.shareError = null;
      try {
        const { data } = await postToAi('/list-share', {
          title: this.list.title,
          intro: this.list.intro,
          prompt: this.prompt.trim(),
          total: this.list.total,
          films: this.list.films.map(({ id, title, year, poster, score, rank, note }) => ({ id, title, year, poster, score, rank, note }))
        });
        if (!data?.id) throw new Error('no id came back');
        this.shareUrl = sharedListUrl(data.id);
        trackWhenOnline('ask-list-shared');
      } catch (error) {
        const failure = describeAiFailure(error);
        this.shareError = error?.response?.data?.error || "Couldn't make the link. Try again.";
        if (!failure.expected) console.error(`Sharing a list failed: ${failure.reason}`);
      } finally {
        this.saving = false;
      }
    },
    async shareLink () {
      try {
        await navigator.share({ title: this.list.title, url: this.shareUrl });
      } catch (error) {
        // Closing the share sheet is a refusal, not a fault.
        if (error?.name !== 'AbortError') this.copyLink();
      }
    },
    async copyLink () {
      try {
        await navigator.clipboard.writeText(this.shareUrl);
        this.copied = true;
        setTimeout(() => { this.copied = false; }, 2000);
      } catch {
        this.shareError = 'Press and hold the link above to copy it.';
      }
    }
  }
};
</script>

<style lang="scss" scoped>
@import '@/assets/scss/screen-top';

.ask-list-screen {
  color: #eee;
  margin: 0 auto;
  max-width: 640px;
  padding: $screen-top-gap 1rem 3rem;
}

.ask-list-title {
  font-size: 1.4rem;
  font-weight: 700;
  margin: 0 0 0.35rem;
  text-align: center;
}

.ask-list-subtitle {
  color: #ccc;
  font-size: 0.9rem;
  margin: 0 0 1rem;
  text-align: center;
}

.ask-list-form {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.ask-list-input {
  background: #101010;
  border: 1px solid #3a3a3a;
  border-radius: 10px;
  color: #eee;
  font-size: 1rem;
  padding: 0.7rem 0.8rem;
  resize: vertical;
  width: 100%;

  &::placeholder { color: #888; }
  &:focus { border-color: #777; outline: none; }
}

.ask-list-go,
.share-button {
  align-items: center;
  background: #f0f0f0;
  border: none;
  border-radius: 10px;
  color: #111;
  display: inline-flex;
  font-weight: 700;
  gap: 0.4rem;
  justify-content: center;
  min-height: 44px;
  padding: 0 1.1rem;

  &:active { background: #c8c8c8; }
  &:disabled { background: #555; color: #ccc; }
}

.ask-list-status {
  align-items: center;
  color: #ccc;
  display: flex;
  gap: 0.5rem;
  margin: 1rem 0 0;
}

.ask-list-error {
  color: #ff9b9b;
  margin: 0.75rem 0 0;
}

.ask-list-result {
  margin-top: 1.5rem;
}

.result-title {
  font-size: 1.25rem;
  font-weight: 700;
  margin: 0 0 0.3rem;
}

.result-intro,
.result-empty {
  color: #ccc;
  margin: 0 0 0.9rem;
}

.result-share {
  margin-bottom: 1rem;
}

.share-url {
  background: #161616;
  border: 1px solid #2e2e2e;
  border-radius: 8px;
  color: #eee;
  font-size: 0.85rem;
  margin: 0 0 0.5rem;
  padding: 0.5rem 0.7rem;
  user-select: all;
  word-break: break-all;
}

.share-actions {
  display: flex;
  gap: 0.5rem;

  .share-button { flex: 1 1 0; }
}

.result-films {
  list-style: none;
  margin: 0;
  padding: 0;
}

.result-film + .result-film {
  border-top: 1px solid #2e2e2e;
}

.result-film-link {
  align-items: center;
  color: #eee;
  display: flex;
  gap: 0.7rem;
  min-height: 44px;
  padding: 0.5rem 0;
  text-decoration: none;

  &:active { background: #1f1f1f; }
}

.result-place {
  color: #ccc;
  flex: 0 0 1.8rem;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  text-align: right;
}

.result-poster {
  border-radius: 4px;
  flex: 0 0 46px;
  height: 69px;
  object-fit: cover;
  width: 46px;
}

.result-poster-blank {
  background: #2e2e2e;
}

.result-words {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
}

.result-name {
  font-weight: 600;
}

.result-year,
.result-note {
  color: #ccc;
  font-weight: 400;
}

.result-note {
  font-size: 0.85rem;
}

.result-score {
  flex: 0 0 auto;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
}
</style>
