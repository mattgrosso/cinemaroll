<template>
  <!-- Teleported for the same reason WhereToWatch and SendToHat's picker are:
       these open from a poster inside a horizontal scroller, and a sheet
       parented there is clipped by it and drags its layout sideways. -->
  <Teleport to="body">
    <div v-if="movie" class="mp-backdrop" @click.self="$emit('close')">
      <div class="mp-sheet">
        <!-- Fits one phone screen on open (report 2026-12-28: "that modal
             needs to be able to all be visible on load. I shouldn't have to
             scroll it"). So: a small poster with the title and facts beside
             it, three cast names, the summary held to four lines until it is
             tapped, streaming only, and the two buttons side by side. -->
        <div class="mp-top">
          <img
            v-if="poster"
            :src="poster"
            :alt="movie.title"
            class="mp-poster"
          >
          <div v-else class="mp-poster mp-poster-blank">{{ movie.title }}</div>

          <div class="mp-facts">
            <div class="mp-head">
              <p class="mp-title">{{ movie.title }}</p>
              <button type="button" class="mp-close" aria-label="Close" @click="$emit('close')">
                <i class="bi bi-x-lg"></i>
              </button>
            </div>
            <p v-if="factLine" class="mp-fact-line">{{ factLine }}</p>
            <p v-if="genres" class="mp-genres">{{ genres }}</p>
            <p v-if="score" class="mp-score">{{ score }} on TMDB</p>

            <!-- Named rather than run together with the rest: "who made it"
                 is the first thing you want about a film you've never seen
                 (bug report, 2026-08-20). Plural label for a co-directed
                 film — directorsFrom keeps every one of them. -->
            <p v-if="directors.length" class="mp-people">
              <span class="mp-people-label">{{ directors.length === 1 ? 'Director' : 'Directors' }}</span>
              {{ directors.join(', ') }}
            </p>
          </div>
        </div>

        <p v-if="cast.length" class="mp-people mp-cast">
          <span class="mp-people-label">Cast</span>
          {{ cast.join(', ') }}
        </p>

        <p v-if="loading" class="mp-status">
          <span class="spinner-border spinner-border-sm" role="status"></span>
          Looking&hellip;
        </p>
        <template v-else-if="overview">
          <!-- Four lines until tapped; the whole text is one tap away, and
               only then may the sheet grow past the screen. -->
          <p
            ref="overview"
            class="mp-overview"
            :class="{ 'mp-overview-clamped': !overviewOpen }"
            @click="overviewOpen = true"
          >{{ overview }}</p>
          <button
            v-if="overviewCut && !overviewOpen"
            type="button"
            class="mp-more"
            @click="overviewOpen = true"
          >Read more</button>
        </template>
        <p v-else-if="error" class="mp-status">Couldn't load anything more about this one.</p>
        <p v-else class="mp-status">No summary available.</p>

        <!-- What the people you actually know made of it. The strongest
             signal the app holds about a film nobody has rated for you, and
             it costs no request — the club profiles are already in memory. -->
        <div v-if="friendRatings.length" class="mp-club">
          <p class="mp-club-label">Your Film Club</p>
          <div class="mp-club-scores">
            <span v-for="friend in friendRatings" :key="friend.name" class="mp-club-chip">
              {{ friend.name }} {{ formatScore(friend.rating) }}
            </span>
          </div>
        </div>

        <!-- Where to stream it, inline rather than behind a second tap: "can
             I actually watch it" is half of deciding. Rent and buy are left
             out (Matt, 2026-12-28) — they're on any film, and they were what
             pushed the sheet past the screen. Free, subscription and with-ads
             share one row of logos. -->
        <div v-if="streamProviders.length" class="mp-providers">
          <p class="mp-provider-label">Stream on</p>
          <div class="mp-provider-logos">
            <template v-for="provider in streamProviders" :key="provider.id">
              <img
                v-if="provider.logo"
                :src="provider.logo"
                :alt="provider.name"
                :title="provider.name"
                class="mp-logo"
                loading="lazy"
              >
              <span v-else class="mp-logo mp-logo-blank" :title="provider.name">
                {{ provider.name ? provider.name.slice(0, 1) : '?' }}
              </span>
            </template>
          </div>
          <!-- TMDB sources this from JustWatch and requires the credit
               wherever it is displayed. -->
          <p class="mp-credit">Availability from JustWatch, via TMDB</p>
        </div>

        <!-- Rating is still one tap away — it was what the poster used to do
             directly, so it stays the primary action rather than becoming
             something you have to go and find. -->
        <div class="mp-actions">
          <button type="button" class="mp-rate" @click="$emit('rate', movie.source || movie)">
            I've seen it — rate it
          </button>
          <!-- Talk it over, before seeing it: the film page's Claude chat,
               asked the other question — is this one for me? — with my
               scores for nearby films (claudeChat.js buildPreviewPrompt). -->
          <button type="button" class="mp-talk" @click="talkItOver">
            <i class="bi bi-chat-dots"></i> Ask Claude
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script>
// Bug report, 2026-08-20: "If a movie is presented in a watchlist or in film
// club and it's one that I have not yet rated then I think we of course have
// the add to hat button on the top right corner and that looks good, but I
// think that just clicking the poster should pull up some kind of a summary
// of the movie so that I can investigate further. If perhaps I'm interested
// in it."
//
// Tapping an unrated poster used to drop straight into the rating flow, which
// only makes sense if you have already seen the film — and these rows are
// suggestions of films you HAVEN'T. So the tap opens this instead, and rating
// becomes the deliberate second step it should always have been.
//
// Everything here is fetched by TMDB id rather than threaded through from the
// row, deliberately: the sources feeding these rows carry wildly different
// shapes (discover results, credits, a friend's published profile with
// single-letter keys), and only the id is common to all of them.
import axios from 'axios';
import { normalizeWatchProviders, PROVIDER_REGION } from '../assets/javascript/watchProviders';
import { directorsFrom, topCastFrom, certificationFrom } from '../assets/javascript/movieSummary.js';
import { friendRatingsFor } from '../assets/javascript/social.js';
import { formatScore } from '../assets/javascript/formatScore.js';
import { getRating } from '../assets/javascript/GetRating.js';
import { ordinalSuffix } from '../assets/javascript/watchNumbers.js';
import { tasteFor, buildPreviewPrompt, claudeChatUrl } from '../assets/javascript/claudeChat.js';
import backgroundScrollLock from '../mixins/backgroundScrollLock.js';

// Details and availability both change on the order of days, and a row of
// suggestions invites tapping several posters in a row (and often the same
// one twice). Cached for the life of the page, per movie — module scope, so
// it survives this component being unmounted with its screen.
const cache = new Map();

export const PREVIEW_CAST = 3;
const STREAM_GROUPS = ['free', 'stream', 'ads'];

export default {
  name: 'MoviePreview',
  mixins: [backgroundScrollLock],
  props: {
    // { id, title, poster_path?, source? } — TMDB movie id. Null closes the
    // sheet. `source` is handed back on rate, so the screen gets the same
    // object its row was built from rather than this trimmed one.
    movie: { type: Object, default: null }
  },
  emits: ['close', 'rate'],
  data () {
    return {
      loading: false,
      error: false,
      details: null,
      providerGroups: [],
      overviewOpen: false,
      overviewCut: false
    };
  },
  computed: {
    poster () {
      const path = this.details?.poster_path || this.movie?.poster_path;
      return path ? `https://image.tmdb.org/t/p/w342${path}` : null;
    },
    overview () {
      return this.details?.overview || null;
    },
    // Year, runtime and content rating — whichever of them we actually have.
    // All three are the kind of thing you check before committing an evening,
    // and none of them earns a line of its own.
    factLine () {
      const released = this.details?.release_date || this.movie?.release_date;
      const year = released ? new Date(released).getFullYear() : null;
      const runtime = this.details?.runtime;
      return [
        Number.isFinite(year) ? year : null,
        runtime ? `${runtime} min` : null,
        this.certification
      ].filter(Boolean).join(' · ') || null;
    },
    genres () {
      return (this.details?.genres || []).map((genre) => genre.name).join(', ') || null;
    },
    // "Directed by" for one, "Directors" for a co-directed film — see
    // directorsFrom, which deliberately keeps all of them.
    directors () {
      return directorsFrom(this.details?.credits);
    },
    // Three names, not six: the sheet has to fit one screen (2026-12-28).
    cast () {
      return topCastFrom(this.details?.credits, { cap: PREVIEW_CAST });
    },
    // Free, subscription and with-ads, one provider once. Rent and buy are
    // dropped (2026-12-28).
    streamProviders () {
      const seen = new Set();
      return this.providerGroups
        .filter((group) => STREAM_GROUPS.includes(group.key))
        .flatMap((group) => group.providers)
        .filter((provider) => !seen.has(provider.id) && seen.add(provider.id));
    },
    // "PG-13". Null for a film TMDB has no US certification for, which is
    // common — an empty badge would be worse than none.
    certification () {
      return certificationFrom(this.details?.release_dates, PROVIDER_REGION);
    },
    // The most pertinent thing the app itself knows about an unrated film,
    // and it costs no request: the profiles are already in memory. Optional-
    // chained because several test mounts stub $store bare.
    friendRatings () {
      return friendRatingsFor(this.$store?.getters?.filmClubProfiles, this.movie?.id);
    },
    // TMDB's 0 means "nobody has voted", not "everybody hated it" — same
    // treatment box office already gets on MovieDetail.
    score () {
      const average = this.details?.vote_average ?? this.movie?.vote_average;
      return Number.isFinite(average) && average > 0 ? average.toFixed(1) : null;
    }
  },
  watch: {
    movie: {
      immediate: true,
      handler (movie) {
        this.lockBackgroundScroll(Boolean(movie));
        if (!movie) return;
        this.load(movie);
      }
    }
  },
  methods: {
    // Friends' scores are this app's own weighted sums, so they go through
    // the shared two-decimal helper like every other score in the app. The
    // TMDB average above deliberately does NOT — that is TMDB's number,
    // published at one decimal, and padding it to two would invent precision
    // it doesn't have.
    formatScore,
    // Opens Claude with what Cinema Roll knows of my taste near this film.
    // Built on the tap, not as a computed: it walks the ranked library once
    // and scores only the dozen films it keeps (getRating is uncached).
    talkItOver () {
      const title = this.details?.title || this.movie?.title;
      if (!title) return;
      const credits = this.details?.credits;
      const directors = (credits?.crew || []).filter((p) => p?.job === 'Director' && p?.name);
      const leadNames = topCastFrom(credits, { cap: 3 });
      const leads = leadNames.map((name) => (credits?.cast || []).find((p) => p?.name === name) || { name });
      const released = this.details?.release_date || this.movie?.release_date || '';
      const year = String(released).slice(0, 4);
      const genres = (this.details?.genres || []).map((genre) => genre.name).filter(Boolean);

      const ranked = this.$store?.getters?.rankedLibrary || [];
      const library = ranked.map((media, index) => ({
        media,
        title: media.movie?.title,
        year: String(media.movie?.release_date || '').slice(0, 4),
        rank: ordinalSuffix(index + 1),
        directors: (media.movie?.crew || []).filter((p) => p?.job === 'Director'),
        cast: media.movie?.cast || [],
        genres: (media.movie?.genres || []).map((genre) => genre?.name)
      })).filter((entry) => entry.title && String(entry.media.movie?.id) !== String(this.movie?.id));
      const taste = tasteFor({ film: { year, directors, leads, genres }, library });
      const scored = (list) => list.map((entry) => ({ ...entry, score: formatScore(getRating(entry.media)?.calculatedTotal) }));

      const prompt = buildPreviewPrompt({
        title,
        year,
        directors: directors.map((p) => p.name).slice(0, 3),
        leads: leadNames,
        genres,
        taste: { byDirector: scored(taste.byDirector), byLead: scored(taste.byLead), alike: scored(taste.alike) },
        libraryCount: ranked.length
      });
      window.open(claudeChatUrl(prompt), '_blank');
    },
    async load (movie) {
      this.details = null;
      this.providerGroups = [];
      this.error = false;
      this.overviewOpen = false;
      this.overviewCut = false;

      if (movie.id == null) {
        this.error = true;
        return;
      }

      if (cache.has(movie.id)) {
        this.apply(movie.id, cache.get(movie.id));
        return;
      }

      this.loading = true;

      const apiKey = process.env.VUE_APP_TMDB_API_KEY;
      // One failing half must not blank the other: a film with no availability
      // still deserves its summary, and vice versa.
      //
      // Credits and release dates ride along on the details call via
      // append_to_response rather than costing two more requests — this is
      // still exactly the two requests it was before director/cast/rating
      // were added.
      const [details, providers] = await Promise.all([
        axios.get(`https://api.themoviedb.org/3/movie/${movie.id}?api_key=${apiKey}&append_to_response=credits,release_dates`)
          .then((response) => response.data, () => null),
        axios.get(`https://api.themoviedb.org/3/movie/${movie.id}/watch/providers?api_key=${apiKey}`)
          .then((response) => normalizeWatchProviders(response.data, PROVIDER_REGION), () => null)
      ]);

      const loaded = { details, groups: providers?.groups || [] };
      // A completely failed lookup is NOT cached: the next tap should retry.
      if (details) cache.set(movie.id, loaded);

      this.apply(movie.id, loaded);
    },
    apply (id, loaded) {
      // The sheet may have been closed, or moved to another poster, while
      // that was in flight — only paint if it is still this movie's turn.
      if (this.movie?.id !== id) return;
      this.details = loaded.details;
      this.providerGroups = loaded.groups;
      this.error = !loaded.details;
      this.loading = false;
      // "Read more" only when four lines actually cut the summary off.
      this.$nextTick(() => {
        const el = this.$refs.overview;
        this.overviewCut = Boolean(el && el.scrollHeight > el.clientHeight + 1);
      });
    }
  }
};
</script>

<!-- Unscoped: the sheet is teleported to <body>, outside this component's
     scoped-style tree, exactly as WhereToWatch's is. -->
<style lang="scss">
.mp-backdrop {
  align-items: flex-end;
  background: rgba(0, 0, 0, 0.6);
  bottom: 0;
  display: flex;
  justify-content: center;
  left: 0;
  position: fixed;
  right: 0;
  top: 0;
  z-index: 1060;
}

.mp-sheet {
  background: #161616;
  border: 1px solid #2e2e2e;
  border-radius: 14px 14px 0 0;
  /* Room to fit the whole sheet (2026-12-28); still scrolls if a tapped-open
     summary needs it. */
  max-height: 92vh;
  max-height: 92dvh;
  max-width: 520px;
  overflow-y: auto;
  padding: 0.9rem 1rem calc(1rem + env(safe-area-inset-bottom));
  width: 100%;
}

.mp-head {
  align-items: flex-start;
  display: flex;
  gap: 0.5rem;
  justify-content: space-between;
  margin-bottom: 0.25rem;
}

.mp-title {
  color: #fff;
  font-size: 1.05rem;
  font-weight: 700;
  line-height: 1.25;
  margin: 0;
}

.mp-close {
  background: none;
  border: none;
  color: #b9b9b9;
  flex: 0 0 auto;
  /* House minimum tap target. */
  height: 40px;
  margin: -0.5rem -0.6rem -0.3rem 0;
  width: 40px;
}

/* Mobile-first: press feedback only, never a hover state that sticks. */
.mp-close:active {
  color: #fff;
}

.mp-top {
  display: flex;
  gap: 0.8rem;
  margin-bottom: 0.7rem;
}

.mp-poster {
  border-radius: 6px;
  flex: 0 0 auto;
  height: 120px;
  object-fit: cover;
  width: 80px;
}

.mp-poster-blank {
  align-items: center;
  background: #2b2b2b;
  color: #ccc;
  display: flex;
  font-size: 0.7rem;
  justify-content: center;
  line-height: 1.2;
  padding: 0.3rem;
  text-align: center;
}

.mp-facts {
  flex: 1 1 auto;
  min-width: 0;
}

/* #b9b9b9 on #161616 is ~8:1; #ccc on the same is ~10:1. */
.mp-fact-line,
.mp-genres {
  color: #b9b9b9;
  font-size: 0.78rem;
  line-height: 1.35;
  margin: 0 0 0.15rem;
}

.mp-score {
  color: #ccc;
  font-size: 0.78rem;
  margin: 0;
}

/* Names never clamp — a long cast list just makes the sheet taller, which is
   Matt's standing rule for text under artwork. */
.mp-people {
  color: #ccc;
  font-size: 0.78rem;
  line-height: 1.4;
  margin: 0.25rem 0 0;
}

.mp-cast {
  margin: 0 0 0.6rem;
}

/* A quiet label rather than a heading: these are one-line facts, not
   sections. #9a9a9a on #161616 is ~5.9:1. */
.mp-people-label {
  color: #9a9a9a;
  display: block;
  font-size: 0.62rem;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.mp-club {
  margin-bottom: 0.6rem;
}

.mp-club-label {
  color: #9a9a9a;
  font-size: 0.62rem;
  letter-spacing: 0.04em;
  margin: 0 0 0.3rem;
  text-transform: uppercase;
}

.mp-club-scores {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
}

/* Neutral surface, no colour-coding by score — the number is the signal and
   a green/red wash would read as the app's own opinion of the film. */
.mp-club-chip {
  background: #1f1f1f;
  border: 1px solid #3a3a3a;
  border-radius: 999px;
  color: #e4e4e4;
  font-size: 0.72rem;
  padding: 0.18rem 0.5rem;
  white-space: nowrap;
}

.mp-overview {
  color: #e4e4e4;
  font-size: 0.85rem;
  line-height: 1.45;
  margin: 0 0 0.6rem;
}

/* Four lines on open; a tap shows the rest. */
.mp-overview-clamped {
  -webkit-box-orient: vertical;
  display: -webkit-box;
  -webkit-line-clamp: 4;
  line-clamp: 4;
  overflow: hidden;
}

/* #ffc107 on #161616 is ~11:1. Tap target kept tall without adding height
   to the sheet: the negative margin pulls it up under the summary. */
.mp-more {
  background: none;
  border: none;
  color: #ffc107;
  display: block;
  font-size: 0.78rem;
  font-weight: 600;
  margin: -0.85rem 0 0.2rem;
  min-height: 32px;
  padding: 0;
}

.mp-more:active {
  color: #e0a800;
}

.mp-status {
  align-items: center;
  color: #b9b9b9;
  display: flex;
  font-size: 0.8rem;
  gap: 0.5rem;
  margin: 0 0 0.8rem;
}

.mp-provider-label {
  color: #9a9a9a;
  font-size: 0.62rem;
  letter-spacing: 0.04em;
  margin: 0 0 0.3rem;
  text-transform: uppercase;
}

.mp-provider-logos {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.mp-logo {
  border-radius: 6px;
  height: 28px;
  object-fit: cover;
  width: 28px;
}

.mp-logo-blank {
  align-items: center;
  background: #2b2b2b;
  color: #ccc;
  display: flex;
  font-size: 0.8rem;
  justify-content: center;
}

/* #8a8a8a on #161616 is ~5.3:1. */
.mp-credit {
  color: #8a8a8a;
  font-size: 0.62rem;
  margin: 0.25rem 0 0.5rem;
}

/* Side by side: rating first and wider, as the main action. */
.mp-actions {
  display: flex;
  gap: 0.5rem;
  margin-top: 0.3rem;
}

.mp-rate {
  background: #ffc107;
  border: none;
  border-radius: 8px;
  color: #1a1a1a;
  font-size: 0.85rem;
  font-weight: 600;
  flex: 3 1 0;
  min-height: 44px;
  padding: 0 0.4rem;
}

.mp-rate:active {
  background: #e0a800;
}

/* Secondary to rating: outlined, light text. #e6e6e6 on #161616 is ~15:1. */
.mp-talk {
  background: transparent;
  border: 1px solid #555;
  border-radius: 8px;
  color: #e6e6e6;
  font-size: 0.85rem;
  flex: 2 1 0;
  font-weight: 600;
  min-height: 44px;
  padding: 0 0.4rem;
}

.mp-talk:active {
  background: #2b2b2b;
}
</style>
