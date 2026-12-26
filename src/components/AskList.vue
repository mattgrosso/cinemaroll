<template>
  <div class="ask-list-screen">
    <BackLink/>
    <h1 class="ask-list-title">Ask Claude for a list</h1>
    <p class="ask-list-subtitle">Ask for a list or ask a question about your films, like "my bottom 10", "which directors have I seen most" or "what won my best actress award in 1984". You can share the answer as a link, and you don't have to wait here while it's made.</p>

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

    <div v-if="asking" class="ask-list-working" role="status">
      <div class="ask-progress-bar" role="progressbar" aria-label="Making your answer" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.round(barFraction * 100)">
        <span class="ask-progress-fill" :style="{ width: `${(barFraction * 100).toFixed(1)}%` }"></span>
      </div>
      <p class="ask-list-status">
        <span class="spinner-border spinner-border-sm" aria-hidden="true"></span>
        {{ progressNow }}… <span class="ask-progress-time">{{ elapsedSeconds }}s</span>
      </p>
      <ol v-if="progressSteps.length" class="ask-progress-steps" data-testid="progress-steps">
        <li v-for="(step, index) in progressSteps" :key="index"><i class="bi bi-check2" aria-hidden="true"></i> {{ step }}</li>
      </ol>
      <p v-if="!starting" class="ask-list-leave ask-list-usual">Most answers take 10 to 20 seconds. One that reads all your titles can take a minute.</p>
      <p v-if="!starting" class="ask-list-leave">
        <template v-if="notifyOn">You can leave Cinema Roll or lock your phone. A notification will say when it's ready.</template>
        <template v-else>You can leave Cinema Roll or lock your phone. Your list will be here when you come back. Turn on notifications in Settings to be told when it's ready.</template>
      </p>
    </div>
    <p v-if="error" class="ask-list-error" role="alert">{{ error }}</p>

    <section v-if="list && !asking" class="ask-list-result">
      <h2 class="result-title">{{ list.title }}</h2>
      <p v-if="list.intro" class="result-intro">{{ list.intro }}</p>
      <p v-if="list.answer" class="result-answer" data-testid="list-answer">{{ list.answer }}</p>
      <p v-if="list.judged" class="result-judged" data-testid="list-judged"><i class="bi bi-stars" aria-hidden="true"></i> Claude chose these from what it knows about the films, not from your records. It may have missed some or got one wrong.</p>
      <p v-if="list.caveat" class="result-caveat" data-testid="list-caveat"><i class="bi bi-info-circle" aria-hidden="true"></i> {{ list.caveat }}</p>
      <p v-if="list.matched > list.films.length" class="result-caveat" data-testid="list-cut"><i class="bi bi-info-circle" aria-hidden="true"></i> This shows the first {{ list.films.length.toLocaleString() }} of {{ list.matched.toLocaleString() }} films that fit. Ask for a narrower list to see the rest.</p>
      <p v-if="!hasResult && !list.caveat" class="result-empty">Nothing in your films matched that. Try asking another way.</p>

      <div v-if="hasResult" class="result-share">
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

      <form class="ask-list-change" @submit.prevent="changeList">
        <input
          v-model="change"
          class="change-input"
          type="text"
          maxlength="400"
          placeholder="Just the 90s, or make it 20"
          aria-label="How should this list change?"
          enterkeyhint="send"
        >
        <button type="submit" class="share-button change-go" :disabled="!change.trim()">Change this list</button>
      </form>
      <p v-if="from" class="result-from">Changed from "{{ from.title || 'your last list' }}"</p>

      <div v-if="list.table" class="result-table" data-testid="list-table">
        <div class="result-table-head">
          <span>{{ list.table.heading }}</span>
          <span>{{ tableCounts }}<template v-if="tableHasScores"> · avg {{ list.table.scoreOn || 'score' }}</template></span>
        </div>
        <ol class="result-groups">
          <li v-for="(group, index) in list.table.rows" :key="group.name" class="result-group">
            <span class="result-place">{{ index + 1 }}</span>
            <span class="result-words">
              <span class="result-name">{{ group.name }}</span>
              <span v-if="group.best" class="result-note">Best: {{ group.best }}</span>
            </span>
            <span class="result-group-numbers">
              <span class="result-group-count">{{ groupCount(group) }}</span>
              <span v-if="group.averageScore !== null && group.averageScore !== undefined" class="result-group-score">{{ formatScore(group.averageScore) }}</span>
            </span>
          </li>
        </ol>
        <p v-if="list.table.matched" class="result-table-more">The first {{ list.table.rows.length }} of {{ list.table.matched.toLocaleString() }}.</p>
      </div>

      <ol v-if="list.films.length" class="result-films">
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

    <section v-if="otherRecent.length" class="ask-list-recent">
      <h2 class="recent-heading">Your recent lists</h2>
      <ul class="recent-items">
        <li v-for="item in otherRecent" :key="item.id">
          <button type="button" class="recent-item" @click="openRecent(item)">
            <span class="recent-name">{{ item.list?.title || item.prompt }}</span>
            <span class="recent-when">{{ recentStatus(item) }}</span>
          </button>
        </li>
      </ul>
    </section>
  </div>
</template>

<script>
// "Ask Claude for a list" (report 2026-12-21). Opened from the quiet link
// under Home's search box, carrying whatever was typed there. Since
// 2026-12-22 the list is made on the server (Matt: "I want to be able to
// close my phone ... and then have it still make my list"): this screen
// sends the ask and one copy of the library's rows (POST /list-start), then
// reads the job back (POST /list-job) while it's open. The server runs every
// search Claude asks for (aws-lambda/askList.js, with the twin of
// assets/javascript/askListSearch.js) and sends a notification that opens
// #/ask-list?job=<id>. The last few lists stay on this device. Sharing is a
// separate, deliberate tap: only then is the list saved under a random id.
import BackLink from './games/BackLink.vue';
import { getRating, getAllRatings } from '../assets/javascript/GetRating.js';
import { collectAwardEntries } from '../assets/javascript/awardStats.js';
import { awardCategoryNameMap } from '../assets/javascript/personalAwardsCategories.js';
import { findOtherAwardsForMovie } from '../assets/javascript/otherAwards.js';
import { withoutShorts, includeShortsSetting } from '../assets/javascript/shorts.js';
import { formatScore } from '../assets/javascript/formatScore.js';
import { libraryRows, filmAwards, cleanRows, sharedListUrl } from '../assets/javascript/askList.js';
import { progressSteps, progressNow, progressFraction } from '../assets/javascript/askListProgress.js';
import { postToAi, describeAiFailure } from '../utils/aiRequest.js';
import { trackWhenOnline } from '../assets/javascript/usageEvents.js';
import { gzipBase64, withRecent, loadRecentLists, saveRecentLists, unfinished, rowsSignature, firstAskOf } from '../utils/askListJobs.js';
import { deviceSubscribed, closeNotificationsWhere } from '../utils/push.js';

// While the screen is open and in front, how often it asks how the job is going.
const POLL_MS = 2000;
// How often the progress bar and the seconds are redrawn.
const TICK_MS = 250;
// A job still unfinished after this long is given up on by the screen (the
// server's own limit is well inside it).
const GIVE_UP_MS = 20 * 60 * 1000;

export default {
  name: 'AskList',
  components: { BackLink },
  data () {
    return {
      prompt: String(this.$route.query.q || ''),
      asking: false,
      starting: false,
      searches: 0,
      // Progress while it works: every lookup so far, when it began, the clock, and where the bar last stood.
      trace: [],
      startedAt: 0,
      now: Date.now(),
      barFloor: 0,
      jobId: null,
      list: null,
      from: null,
      change: '',
      error: null,
      notifyOn: false,
      recent: loadRecentLists(),
      saving: false,
      shareUrl: null,
      shareError: null,
      copied: false
    };
  },
  computed: {
    canShare () {
      return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
    },
    otherRecent () {
      return this.asking ? [] : this.recent.filter((item) => item.id !== this.jobId);
    },
    progressSteps () {
      return progressSteps(this.trace);
    },
    progressNow () {
      return progressNow(this.trace, { starting: this.starting });
    },
    elapsedSeconds () {
      return Math.max(Math.round((this.now - (this.startedAt || this.now)) / 1000), 0);
    },
    barFraction () {
      return progressFraction(this.now - (this.startedAt || this.now), this.trace, this.barFloor);
    },
    // Something to show and share: films, a table of people or things, or a plain answer.
    hasResult () {
      return Boolean(this.list?.films?.length || this.list?.table?.rows?.length || this.list?.answer);
    },
    tableCounts () {
      return (this.list?.table?.rows || []).some((group) => group.viewings !== undefined && group.viewings !== null) ? 'Viewings' : 'Films';
    },
    tableHasScores () {
      return (this.list?.table?.rows || []).some((group) => group.averageScore !== null && group.averageScore !== undefined);
    }
  },
  mounted () {
    this.tickTimer = setInterval(() => { if (this.asking) this.now = Date.now(); }, TICK_MS);
    this.onVisible = () => { if (document.visibilityState === 'visible' && this.jobId && this.asking) this.poll(); };
    document.addEventListener('visibilitychange', this.onVisible);
    deviceSubscribed().then((on) => { this.notifyOn = Boolean(on); return on; }).catch(() => {});
    const job = String(this.$route.query.job || '');
    const pending = this.recent.find((item) => unfinished(item) && Date.now() - (item.createdAt || 0) < GIVE_UP_MS);
    if (job) this.openJob(job);
    else if (pending && !this.prompt) this.openJob(pending.id);
    else if (!this.prompt) this.$nextTick(() => this.$refs.promptInput?.focus());
  },
  beforeUnmount () {
    this.gone = true;
    clearInterval(this.tickTimer);
    clearTimeout(this.pollTimer);
    document.removeEventListener('visibilitychange', this.onVisible);
  },
  methods: {
    formatScore,
    rows () {
      const entries = withoutShorts(this.$store.getters.allMoviesAsArray, includeShortsSetting(this.$store.state));
      const ranks = this.$store.getters.overallRankByDbKey;
      // Everything the app knows about a film goes along (Matt, 2026-12-26: "ask it anything about my entire
      // database"): what each viewing scored, the category scores, places, budget, and its awards.
      const personalAwards = this.$store.state.settings?.personalAwards || {};
      const awards = filmAwards(entries, {
        academy: this.$store.state.allAcademyAwards || [],
        mine: collectAwardEntries(personalAwards, entries),
        categoryNames: awardCategoryNameMap(personalAwards),
        awardsName: this.$store.state.settings?.personalAwardName || '',
        otherOf: findOtherAwardsForMovie
      });
      return libraryRows(entries, {
        scoreOf: (entry) => getRating(entry)?.calculatedTotal,
        rankOf: (entry) => ranks.get(entry.dbKey),
        viewingScoresOf: (entry) => (getAllRatings(entry) || []).map((rating) => rating?.calculatedTotal),
        awardsOf: (entry) => awards.get(Number(entry.movie.id)) || []
      });
    },
    resetResult () {
      this.trace = [];
      this.barFloor = 0;
      this.startedAt = Date.now();
      this.now = Date.now();
      this.list = null;
      this.from = null;
      this.error = null;
      this.shareUrl = null;
      this.shareError = null;
      this.searches = 0;
    },
    async ask () {
      const prompt = this.prompt.trim();
      if (!prompt || this.asking) return;
      if (!this.$store.state.dbLoaded) {
        this.error = 'Your library is still loading. Try again in a moment.';
        return;
      }
      this.resetResult();
      this.asking = true;
      this.starting = true;
      this.jobId = null;
      trackWhenOnline('ask-list');
      await this.startJob({ prompt });
    },
    // "Change this list" (2026-12-22): the change builds on the list on
    // screen. The rows go only if the server can't reuse that job's copy
    // (older than a day, or the library has changed since: 409 needRows).
    async changeList () {
      const change = this.change.trim();
      const from = this.jobId;
      if (!change || !from || this.asking) return;
      if (!this.$store.state.dbLoaded) {
        this.error = 'Your library is still loading. Try again in a moment.';
        return;
      }
      this.resetResult();
      this.asking = true;
      this.starting = true;
      this.jobId = null;
      this.change = '';
      trackWhenOnline('ask-list-changed');
      await this.startJob({ prompt: change, from });
    },
    async startJob (ask) {
      try {
        // His own awards arrive after the rest of the settings; wait for them so they go with the rows.
        await this.$store.dispatch('ensurePersonalAwards').catch(() => {});
        const rows = cleanRows(this.rows());
        const json = JSON.stringify(rows);
        const rowsSig = rowsSignature(json);
        const withRows = async () => {
          const packed = await gzipBase64(json);
          return postToAi('/list-start', packed ? { ...ask, rowsSig, rowsGz: packed } : { ...ask, rowsSig, rows });
        };
        let answer;
        if (ask.from) {
          try {
            answer = await postToAi('/list-start', { ...ask, rowsSig });
          } catch (error) {
            if (error?.response?.status !== 409 || !error.response.data?.needRows) throw error;
            answer = await withRows();
          }
        } else {
          answer = await withRows();
        }
        const { data } = answer;
        if (!data?.id) throw new Error('no job came back');
        this.starting = false;
        this.track(data);
        this.$router?.replace({ query: { job: data.id } }).catch(() => {});
        this.schedulePoll();
      } catch (error) {
        this.asking = false;
        this.starting = false;
        const failure = describeAiFailure(error);
        const said = error?.response?.data?.error;
        this.error = [404, 409, 429].includes(error?.response?.status) && said
          ? said
          : (failure.expected ? "Couldn't reach Claude just now. Try again in a moment." : 'Something went wrong making the list. Try again.');
        if (!failure.expected) console.error(`Ask for a list failed: ${failure.reason}`);
      }
    },
    // Show a job's state, and remember it on this device.
    track (job) {
      this.jobId = job.id;
      this.from = job.from || null;
      if (firstAskOf(job) && !this.prompt.trim()) this.prompt = firstAskOf(job);
      this.searches = job.searches || 0;
      this.barFloor = this.barFraction;
      this.trace = Array.isArray(job.trace) ? job.trace : [];
      // A job reopened from earlier began when the server says, not when this screen opened.
      if (!this.startedAt || (job.createdAt && job.createdAt < this.startedAt - 5000)) this.startedAt = job.createdAt || Date.now();
      this.recent = withRecent(this.recent, job);
      saveRecentLists(this.recent);
      if (job.status === 'done') {
        this.asking = false;
        this.list = job.list || { title: 'My list', intro: '', films: [] };
        closeNotificationsWhere((tag) => tag === `list-${job.id}`);
      } else if (job.status === 'failed') {
        this.asking = false;
        this.error = job.error || 'Something went wrong making the list. Try again.';
      } else {
        this.asking = true;
      }
    },
    async openJob (id) {
      this.resetResult();
      const known = this.recent.find((item) => item.id === id);
      if (known?.status === 'done' && known.list) {
        this.track({ ...known, list: known.list });
        return;
      }
      this.jobId = id;
      this.asking = true;
      await this.poll();
    },
    openRecent (item) {
      this.$router?.replace({ query: { job: item.id } }).catch(() => {});
      this.prompt = firstAskOf(item);
      this.openJob(item.id);
    },
    schedulePoll () {
      clearTimeout(this.pollTimer);
      if (this.gone || !this.asking || !this.jobId) return;
      this.pollTimer = setTimeout(() => this.poll(), POLL_MS);
    },
    async poll () {
      const id = this.jobId;
      if (!id || this.gone) return;
      clearTimeout(this.pollTimer);
      try {
        const { data } = await postToAi('/list-job', { id });
        if (id !== this.jobId) return;
        if (data?.id) this.track(data);
        const stale = unfinished(data) && Date.now() - (data.createdAt || Date.now()) > GIVE_UP_MS;
        if (stale) {
          this.asking = false;
          this.error = "That list didn't finish. Try asking again.";
        }
      } catch (error) {
        if (id !== this.jobId) return;
        if (error?.response?.status === 404) {
          this.asking = false;
          this.error = "That list isn't here any more. Try asking again.";
          this.recent = this.recent.filter((item) => item.id !== id);
          saveRecentLists(this.recent);
          return;
        }
        // Offline or a slow answer: the job carries on; ask again shortly.
      }
      if (document.visibilityState !== 'hidden') this.schedulePoll();
    },
    // A table of years or months counts viewings; of people or genres, films.
    groupCount (group) {
      const n = group.viewings ?? group.films;
      return n.toLocaleString();
    },
    recentStatus (item) {
      if (item.status === 'done' && !item.list?.films?.length) return item.list?.table ? `${item.list.table.rows.length} rows` : item.list?.answer ? 'Answered' : '0 films';
      if (item.status === 'done') return `${item.list?.films?.length || 0} films`;
      if (item.status === 'failed') return "Didn't finish";
      return 'Being made';
    },
    async makeLink () {
      if (!this.hasResult || this.saving) return;
      this.saving = true;
      this.shareError = null;
      try {
        const { data } = await postToAi('/list-share', {
          title: this.list.title,
          intro: this.list.intro,
          prompt: this.prompt.trim(),
          total: this.list.total,
          answer: this.list.answer || '',
          table: this.list.table || null,
          judged: this.list.judged === true,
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

.ask-progress-bar {
  background: #161616;
  border: 1px solid #2e2e2e;
  border-radius: 999px;
  height: 10px;
  margin: 0 0 0.7rem;
  overflow: hidden;
}

.ask-progress-fill {
  background: #f0f0f0;
  border-radius: 999px;
  display: block;
  height: 100%;
  transition: width 0.3s linear;
}

.ask-progress-time {
  color: #ccc;
  font-variant-numeric: tabular-nums;
}

.ask-progress-steps {
  color: #ccc;
  font-size: 0.9rem;
  list-style: none;
  margin: 0.5rem 0 0;
  padding: 0;

  li { padding: 0.1rem 0; }
  .bi { color: #8fd694; }
}

.ask-list-working {
  margin: 1rem 0 0;

  .ask-list-status { margin: 0; }
}

.ask-list-leave {
  color: #ccc;
  font-size: 0.9rem;
  margin: 0.4rem 0 0;
}

.ask-list-recent {
  margin-top: 2rem;
}

.recent-heading {
  color: #ccc;
  font-size: 0.95rem;
  font-weight: 700;
  margin: 0 0 0.4rem;
}

.recent-items {
  list-style: none;
  margin: 0;
  padding: 0;
}

.recent-item {
  align-items: center;
  background: none;
  border: none;
  border-top: 1px solid #2e2e2e;
  color: #eee;
  display: flex;
  gap: 0.6rem;
  justify-content: space-between;
  min-height: 44px;
  padding: 0.5rem 0;
  text-align: left;
  width: 100%;

  &:active { background: #1f1f1f; }
}

.recent-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.recent-when {
  color: #ccc;
  flex: 0 0 auto;
  font-size: 0.85rem;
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

.result-answer {
  color: #fff;
  font-size: 1.1rem;
  line-height: 1.45;
  margin: 0 0 0.9rem;
}

.result-judged {
  background: #161616;
  border: 1px solid #2e2e2e;
  border-radius: 8px;
  color: #ccc;
  font-size: 0.9rem;
  margin: 0 0 0.9rem;
  padding: 0.6rem 0.75rem;
}

.result-caveat {
  background: #161616;
  border: 1px solid #2e2e2e;
  border-radius: 8px;
  color: #f3dca4;
  margin: 0 0 0.9rem;
  padding: 0.6rem 0.75rem;
}

.result-table {
  margin: 0 0 1.25rem;
}

.result-table-head {
  border-bottom: 1px solid #2e2e2e;
  color: #ccc;
  display: flex;
  font-size: 0.8rem;
  justify-content: space-between;
  letter-spacing: 0.04em;
  padding: 0 0 0.35rem;
  text-transform: uppercase;
}

.result-groups {
  list-style: none;
  margin: 0;
  padding: 0;
}

.result-group {
  align-items: center;
  border-bottom: 1px solid #2e2e2e;
  display: flex;
  gap: 0.75rem;
  min-height: 48px;
  padding: 0.45rem 0;
}

.result-group .result-words {
  flex: 1 1 auto;
  min-width: 0;
}

.result-group-numbers {
  align-items: baseline;
  display: flex;
  flex: none;
  gap: 0.6rem;
}

.result-group-count {
  color: #fff;
  font-size: 1.1rem;
  font-weight: 700;
}

.result-group-score {
  color: #ccc;
  font-variant-numeric: tabular-nums;
  min-width: 2.6rem;
  text-align: right;
}

.result-table-more {
  color: #ccc;
  font-size: 0.85rem;
  margin: 0.5rem 0 0;
}

.result-share {
  margin-bottom: 1rem;
}

// Change this list: a quiet row under the share button, dark so the share
// stays the page's one bright action.
.ask-list-change {
  display: flex;
  gap: 0.5rem;
  margin-bottom: 1rem;
}

.change-input {
  background: #161616;
  border: 1px solid #2e2e2e;
  border-radius: 10px;
  color: #eee;
  flex: 1 1 auto;
  font-size: 1rem;
  min-height: 44px;
  min-width: 0;
  padding: 0 0.75rem;

  &::placeholder { color: #999; }
}

.share-button.change-go {
  background: #2e2e2e;
  color: #eee;
  flex: 0 0 auto;

  &:active { background: #444; }
  &:disabled { background: #222; color: #999; }
}

.result-from {
  color: #ccc;
  font-size: 0.85rem;
  margin: -0.5rem 0 1rem;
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
