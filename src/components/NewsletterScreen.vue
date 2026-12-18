<template>
  <div class="newsletter-screen">
    <div v-if="!issue && !loading" class="newsletter-empty">
      <h2>This week in film</h2>

      <!-- "Send me the newsletter" read as email — "where's it going to
           send it?" (Matt, 2026-09-20). Nothing is sent anywhere: an issue
           appears on THIS page, and the phone buzzes only if Cinema Roll
           notifications are already on. So the copy says where it turns up,
           and the notification line tells the truth about this device rather
           than promising a buzz that may never come. -->
      <p v-if="!optedIn">
        A short issue every Friday: what became watchable at home this week
        that's worth your time, and one film from the past having a moment.
        It appears right here — nothing gets emailed.
      </p>
      <template v-else>
        <p>No issue yet. A new one appears on this page every Friday morning.</p>
        <p class="newsletter-quiet">
          {{ pushSubscribed
            ? 'Your phone will buzz when it lands.'
            : 'Notifications are off for Cinema Roll, so it will just be waiting for you here — with a New flag on the Insights page.' }}
        </p>
      </template>

      <div class="newsletter-empty-actions">
        <!-- With no issue there was previously nothing to press: the build
             button lived only in a rendered issue's footer, so opting in led
             to a dead end. This is the way to a first issue without waiting
             for Friday. -->
        <button v-if="optedIn" class="btn btn-primary" :disabled="rebuilding" @click="rebuild">
          {{ rebuilding ? 'Building, about a minute…' : 'Build this week\'s issue now' }}
        </button>
        <button class="btn btn-sm newsletter-optout" @click="toggleOptIn">
          {{ optedIn ? 'Turn the newsletter off' : 'Turn the newsletter on' }}
        </button>
      </div>

      <p v-if="rebuildError" class="newsletter-error">{{ rebuildError }}</p>
    </div>

    <div v-else-if="loading" class="newsletter-loading">
      <div class="spinner-border" role="status"><span class="visually-hidden">Loading…</span></div>
    </div>

    <article v-else class="newsletter-issue">
      <header class="newsletter-header">
        <p class="newsletter-kicker">This week in film</p>
        <p class="newsletter-dateline">{{ formattedWeek }}</p>
        <!-- A testing issue is stamped, or a rebuilt one is indistinguishable
             from Friday's and every screenshot becomes ambiguous. -->
        <p v-if="issue.testing" class="newsletter-testing">rebuilt for testing</p>
      </header>

      <p v-if="issue.intro" class="newsletter-intro">{{ issue.intro }}</p>

      <!-- "In this issue", once there is more than one story to find. -->
      <nav v-if="contents.length > 1" class="newsletter-contents" aria-label="In this issue">
        <p class="newsletter-contents-title">In this issue</p>
        <button
          v-for="item in contents"
          :key="item.id"
          type="button"
          class="newsletter-contents-item"
          @click="jumpTo(item.id)"
        >
          <span class="newsletter-contents-kicker">{{ item.kicker }}</span>
          <span class="newsletter-contents-headline">{{ item.headline }}</span>
        </button>
      </nav>

      <section v-if="picks.length" id="newsletter-picks" class="newsletter-section">
        <h2 class="newsletter-section-title">New this week</h2>
        <div v-for="pick in picks" :key="pick.id" class="newsletter-pick">
          <img
            v-if="pick.posterPath"
            class="newsletter-poster"
            :src="posterUrl(pick.posterPath)"
            :alt="`${pick.title} poster`"
            loading="lazy"
          />
          <div class="newsletter-pick-body">
            <h3 class="newsletter-pick-title">
              <router-link :to="`/movie/${pick.id}`">{{ pick.title }}</router-link>
              <span v-if="pick.year" class="newsletter-year">{{ pick.year }}</span>
            </h3>
            <p v-if="pick.director" class="newsletter-credit">{{ pick.director }}</p>

            <!-- Scores are rendered only where they exist. "No critic score
                 yet" is an honest line; a zero would be a lie. -->
            <p class="newsletter-scores">
              <span v-if="pick.rottenTomatoes != null" class="newsletter-score">
                {{ pick.rottenTomatoes }}% RT
              </span>
              <span v-if="pick.cinemaScore" class="newsletter-score">
                CinemaScore {{ pick.cinemaScore }}
              </span>
              <span v-if="pick.metacritic != null" class="newsletter-score">
                {{ pick.metacritic }} Metacritic
              </span>
              <!-- The audience's verdict beside the critics' (2026-09-29):
                   Letterboxd's weighted average, when the crowd has spoken. -->
              <span v-if="pick.letterboxdRating != null" class="newsletter-score newsletter-score--crowd">
                ★ {{ pick.letterboxdRating.toFixed(2) }} Letterboxd
              </span>
              <span v-if="pick.rottenTomatoes == null && pick.metacritic == null && pick.letterboxdRating == null" class="newsletter-score newsletter-score--none">
                No score yet
              </span>
            </p>

            <p class="newsletter-why">{{ pick.why }}</p>

            <div class="newsletter-pick-footer">
              <span class="newsletter-where">{{ pick.availability }}</span>
              <SendToHat :movies="pick.tmdb" :note="hatNote" label="Add to a hat"/>
            </div>
          </div>
        </div>
      </section>

      <!-- The feature, set as a magazine piece (2026-11-20). -->
      <NewsletterStory
        v-if="issue.feature"
        id="newsletter-feature"
        class="newsletter-feature"
        :kicker="featureTitle"
        :headline="issue.feature.headline"
        :hook="issue.feature.hook"
        :article="issue.feature.article"
        :hero="issue.feature.hero"
        :hero-caption="filmCaption(issue.feature.title, issue.feature.year)"
        :stills="issue.feature.stills || []"
        :still-caption="filmCaption(issue.feature.title, issue.feature.year)"
        :pull-quote="issue.feature.pullQuote"
      >
        <template #before>
          <!-- "How did you pick that movie?" (Matt, 2026-09-20) should be
               answerable on the page, not only in the prose — so the occasion
               is stated as a fact, from the same data that did the choosing. -->
          <p class="newsletter-feature-why">{{ featureWhy }}</p>
        </template>
        <template #meta>
          <p v-if="issue.feature.letterboxdRating != null || issue.feature.yourReviewDate" class="newsletter-feature-crowd">
            <span v-if="issue.feature.letterboxdRating != null">★ {{ issue.feature.letterboxdRating.toFixed(2) }} on Letterboxd</span>
            <span v-if="issue.feature.letterboxdRating != null && issue.feature.yourReviewDate"> · </span>
            <span v-if="issue.feature.yourReviewDate">you reviewed it {{ reviewDateLabel(issue.feature.yourReviewDate) }}</span>
          </p>
        </template>
        <div v-if="issue.feature.tmdb" class="newsletter-feature-actions">
          <SendToHat :movies="issue.feature.tmdb" :note="hatNote" label="Add to a hat"/>
        </div>
      </NewsletterStory>

      <!-- A performer the reader rates (2026-11-20). -->
      <NewsletterStory
        v-if="spotlight"
        id="newsletter-spotlight"
        class="newsletter-spotlight"
        kicker="Spotlight"
        :headline="spotlight.headline"
        :hook="spotlight.hook"
        :article="spotlight.article"
        :hero="spotlight.hero"
        :hero-caption="spotlightHeroCaption"
        :stills="spotlight.stills || []"
        :still-caption="spotlight.heroTitle ? `${spotlight.heroTitle}` : ''"
        :pull-quote="spotlight.pullQuote"
        :headshot="spotlight.headshot"
        :headshot-alt="spotlight.name"
      >
        <template #before>
          <p class="newsletter-feature-why">{{ spotlightWhy }}</p>
        </template>
      </NewsletterStory>

      <!-- Last weekend's box office, from Box Office History (2026-11-20). -->
      <NewsletterStory
        v-if="boxOffice"
        id="newsletter-box-office"
        class="newsletter-box-office"
        kicker="The box office"
        :headline="boxOffice.headline"
        :article="boxOffice.article"
        :hero="boxOffice.hero"
        :hero-caption="boxOffice.heroTitle ? `${boxOffice.heroTitle}, number one last weekend` : ''"
      >
        <template #before>
          <p class="newsletter-feature-why">{{ boxOffice.weekend }}</p>
        </template>
        <ol v-if="boxOffice.chart && boxOffice.chart.length" class="newsletter-chart">
          <li v-for="row in boxOffice.chart" :key="row.rank" class="newsletter-chart-row">
            <span class="newsletter-chart-rank">{{ row.rank }}</span>
            <span class="newsletter-chart-title">
              <router-link v-if="row.tmdbId" :to="`/movie/${row.tmdbId}`">{{ row.title }}</router-link>
              <template v-else>{{ row.title }}</template>
            </span>
            <span class="newsletter-chart-gross">{{ money(row.gross) }}</span>
            <span class="newsletter-chart-change">{{ row.isNew ? 'New' : percent(row.change) }}</span>
          </li>
        </ol>
        <p v-if="boxOffice.url" class="newsletter-source">
          <a :href="boxOffice.url" target="_blank" rel="noopener">The full chart on Box Office History</a>
        </p>
      </NewsletterStory>

      <!-- The reader's own week (2026-11-20). -->
      <NewsletterStory
        v-if="fromYourLog"
        id="newsletter-your-log"
        class="newsletter-your-log"
        kicker="From your log"
        :headline="fromYourLog.headline"
        :article="fromYourLog.article"
        :hero="fromYourLog.hero"
        :hero-caption="fromYourLog.heroTitle || ''"
      >
        <ul v-if="fromYourLog.viewings && fromYourLog.viewings.length" class="newsletter-viewings">
          <li v-for="(v, index) in fromYourLog.viewings" :key="index">
            <span>{{ v.title }}<span v-if="v.year" class="newsletter-year">{{ v.year }}</span></span>
            <span class="newsletter-viewing-score">{{ score(v.score) }}</span>
          </li>
        </ul>
      </NewsletterStory>

      <footer class="newsletter-footer">
        <button class="btn btn-sm newsletter-optout" @click="toggleOptIn">
          {{ optedIn ? 'Turn the newsletter off' : 'Turn the newsletter on' }}
        </button>
        <!-- The testing switch Matt asked for: "set it up just for testing so
             that it shows up all the time, so that I can see it and review
             it".

             NOT gated on devMode, though that was the first instinct:
             devMode repoints `databaseTopKey` at `testing-database`, while
             the Lambda derives the account from the caller's ID token — so
             in devMode the app would poll a different node than the one the
             rebuild writes to, and wait forever. The spend is bounded on the
             server instead (a cooldown and a daily cap per account), which is
             the honest place for it. -->
        <button
          v-if="optedIn"
          class="btn btn-sm btn-outline-warning"
          :disabled="rebuilding"
          @click="rebuild"
        >
          {{ rebuilding ? 'Building, about a minute…' : 'Rebuild this issue' }}
        </button>
      </footer>

      <p v-if="rebuildError" class="newsletter-error">{{ rebuildError }}</p>
    </article>
  </div>
</template>

<script>
// The weekly issue, as read.
//
// This screen RENDERS; it never composes. Everything on it was written by
// aws-lambda/newsletter.js into `{topKey}/newsletter/issues/<weekKey>`, which
// means an issue reads identically on every device, offline, and a year from
// now — and that a fact shown here is a fact that was checked when the issue
// was built rather than re-derived on each open.
//
// The one thing it may do is ask for a REBUILD, and only in devMode.
import SendToHat from './SendToHat.vue';
import NewsletterStory from './NewsletterStory.vue';
import { posterUrl } from '../assets/javascript/offlinePosterCache.js';
import { formatScore } from '../assets/javascript/formatScore.js';
import { formatMoneyShort } from '../assets/javascript/formatMoney.js';

export default {
  name: 'NewsletterScreen',
  components: { SendToHat, NewsletterStory },
  data () {
    return {
      rebuilding: false,
      rebuildError: null
    };
  },
  computed: {
    loading () {
      return !this.$store.state.newsletterLoaded;
    },
    issue () {
      return this.$store.state.newsletterIssue || null;
    },
    optedIn () {
      return Boolean(this.$store.state.newsletterPrefs?.newsletter);
    },
    // Whether ANY device holds a push subscription — the same flag the
    // Notifications card reads. Without it the empty state would promise a
    // buzz that never comes.
    pushSubscribed () {
      return Boolean(this.$store.state.pushSubscribed);
    },
    picks () {
      return this.issue?.picks || [];
    },
    // The magazine's other stories (2026-11-20). Absent on older issues, and
    // on any week whose facts weren't there; each section shows only if written.
    spotlight () {
      return this.issue?.spotlight?.article ? this.issue.spotlight : null;
    },
    // "<name> in <film>" only when the picture is one tagged with them: a
    // film's own backdrop can show anyone in the cast (report 2026-12-18).
    spotlightHeroCaption () {
      const s = this.spotlight;
      if (!s?.heroTitle) return '';
      return s.heroShowsPerson ? `${s.name} in ${s.heroTitle}` : s.heroTitle;
    },
    boxOffice () {
      return this.issue?.boxOffice?.article ? this.issue.boxOffice : null;
    },
    fromYourLog () {
      return this.issue?.fromYourLog?.article ? this.issue.fromYourLog : null;
    },
    contents () {
      const items = [];
      if (this.picks.length) items.push({ id: 'newsletter-picks', kicker: 'New this week', headline: this.picks.map((p) => p.title).slice(0, 3).join(', ') });
      if (this.issue?.feature) items.push({ id: 'newsletter-feature', kicker: 'The feature', headline: this.issue.feature.headline || this.issue.feature.title });
      if (this.spotlight) items.push({ id: 'newsletter-spotlight', kicker: 'Spotlight', headline: this.spotlight.headline || this.spotlight.name });
      if (this.boxOffice) items.push({ id: 'newsletter-box-office', kicker: 'The box office', headline: this.boxOffice.headline });
      if (this.fromYourLog) items.push({ id: 'newsletter-your-log', kicker: 'From your log', headline: this.fromYourLog.headline });
      return items;
    },
    // Why this performer, from the data that chose them.
    spotlightWhy () {
      const s = this.spotlight;
      if (!s) return '';
      const parts = [];
      if (s.reason === 'new-release' && s.inRelease) parts.push(`in ${s.inRelease.title}, new this week`);
      if (s.reason === 'birthday' && s.years) parts.push(`turns ${s.years} this week`);
      if (s.reason === 'death' && s.years) parts.push(`died ${s.years} years ago this week`);
      if (s.readerFilms) parts.push(`you've rated ${s.readerFilms} of their films`);
      return [s.name, ...parts].join(' \u00b7 ');
    },
    // "X turns 40" only works for an anniversary; a film that is simply back
    // in circulation has no number.
    featureTitle () {
      const f = this.issue?.feature;
      if (!f) return '';
      return f.turning ? `${f.title} turns ${f.turning}` : f.title;
    },

    // The occasion, in plain words, from the data that made the choice.
    // Four kinds of claim, and the line names whichever one won.
    //
    // Note it says "this week" and never "today" even when the anniversary
    // is today: the week is the unit (Matt, 2026-09-20 — "I don't care so
    // much that the anniversary was exactly the day"), and the exact date is
    // right there at the end of the line for anyone who does.
    featureWhy () {
      const f = this.issue?.feature;
      if (!f) return '';
      const released = this.longDate(f.releaseDate);
      const parts = [];
      if (f.turning) parts.push(`${f.turning} years old this week`);
      if (f.person) parts.push(f.person);
      if (f.relatedTo) parts.push(`the original behind ${f.relatedTo}`);
      if (f.reason === 'trending' || f.alsoTrending) parts.push('back in this week\u2019s most-watched');
      if (released) parts.push(`released ${released}`);
      return parts.join(' \u00b7 ');
    },

    formattedWeek () {
      const key = this.issue?.weekKey;
      if (!key) return '';
      // The key is a UTC date; render it as a plain date without letting a
      // timezone walk it back a day.
      const [y, m, d] = key.split('-').map(Number);
      return new Date(y, m - 1, d).toLocaleDateString(undefined, {
        weekday: 'long', month: 'long', day: 'numeric'
      });
    },
    hatNote () {
      return 'From the newsletter';
    }
  },
  mounted () {
    // Caught here as well as inside the action: a dispatch that throws before
    // reaching the action's own try block would otherwise surface as an
    // unhandled rejection. Optional-chained because a partial store in a test
    // can hand back something that isn't a promise, and a screen must not go
    // down over that — the same guard SendToHat puts on its getter.
    this.$store.dispatch('loadNewsletter')?.catch?.(() => {});
    // Also the push state, or `pushSubscribed` is false on a cold open
    // straight to this route and the empty state tells the reader
    // notifications are off when they are not.
    this.$store.dispatch('loadPushState')?.catch?.(() => {});
  },
  methods: {
    filmCaption (title, year) {
      return title ? `${title}${year ? ` (${year})` : ''}` : '';
    },
    score (value) {
      return formatScore(value);
    },
    money (value) {
      return formatMoneyShort(value);
    },
    percent (value) {
      if (!Number.isFinite(value)) return '';
      return `${value > 0 ? '+' : ''}${Math.round(value)}%`;
    },
    // Scrolls to a story, clear of the header. An explicit behavior, or the
    // inherited smooth scroll makes it a silent no-op (vue-ui.md).
    jumpTo (id) {
      const el = document.getElementById(id);
      if (!el) return;
      window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 70, behavior: 'smooth' });
    },
    reviewDateLabel (value) {
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
      if (!match) return '';
      return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
    },
    posterUrl,
    longDate (iso) {
      if (!iso) return '';
      const [y, m, d] = String(iso).split('-').map(Number);
      if (!y || !m || !d) return '';
      // Built from parts, never `new Date(iso)` — that parses as UTC and
      // reports the previous day in a western timezone.
      return new Date(y, m - 1, d).toLocaleDateString(undefined, {
        year: 'numeric', month: 'long', day: 'numeric'
      });
    },
    toggleOptIn () {
      this.$store.dispatch('saveNewsletterPrefs', { newsletter: !this.optedIn });
    },
    async rebuild () {
      this.rebuilding = true;
      this.rebuildError = null;
      try {
        await this.$store.dispatch('rebuildNewsletter');
      } catch (error) {
        this.rebuildError = error?.message || 'Could not rebuild the issue.';
      } finally {
        this.rebuilding = false;
      }
    }
  }
};
</script>

<style lang="scss">
@import '@/assets/scss/screen-top';
.newsletter-screen {
  color: white;
  margin: 0 auto;
  max-width: 44rem;
  padding: $screen-top-gap 1rem 4rem;
}

.newsletter-empty,
.newsletter-loading {
  padding-top: 3rem;
  text-align: center;
}

.newsletter-empty p {
  margin: 0 auto 0.75rem;
  max-width: 30rem;
}

.newsletter-quiet {
  color: #ccc;   /* not .text-muted — that grey fails on this background */
  font-size: 0.85rem;
}

.newsletter-empty-actions {
  align-items: center;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  margin-top: 1.25rem;
}

.newsletter-header {
  border-bottom: 1px solid rgba(255, 255, 255, 0.18);
  margin-bottom: 1.5rem;
  padding-bottom: 0.75rem;
  text-align: center;
}

.newsletter-kicker {
  font-family: 'Iowan Old Style', 'Palatino', 'Charter', 'Georgia', 'Times New Roman', serif;
  font-size: 2rem;
  font-weight: 700;
  letter-spacing: 0.01em;
  margin: 0;
}

.newsletter-dateline {
  color: rgba(255, 255, 255, 0.65);
  font-size: 0.85rem;
  margin: 0.15rem 0 0;
}

.newsletter-testing {
  color: #ffc107;
  font-size: 0.7rem;
  letter-spacing: 0.08em;
  margin: 0.35rem 0 0;
  text-transform: uppercase;
}

.newsletter-intro {
  font-size: 1.05rem;
  line-height: 1.55;
  margin-bottom: 2rem;
}

.newsletter-section-title {
  border-bottom: 1px solid rgba(255, 255, 255, 0.12);
  font-size: 1.15rem;
  font-weight: 800;
  margin-bottom: 1rem;
  padding-bottom: 0.35rem;
}

.newsletter-pick {
  /* NOT a flex row. The poster FLOATS and the text wraps around it (Matt,
     2026-09-20: "they ought to be floated so that the text wraps around them
     nicely"), which a flex row cannot do — in a row the text is a rigid
     column beside the image and can never flow under it.

     `overflow: hidden` establishes a block formatting context, which is what
     keeps a tall poster from escaping into the NEXT pick when its blurb is
     short. Without it a two-line reason leaves the poster hanging over the
     film below. */
  margin-bottom: 1.75rem;
  overflow: hidden;
}

.newsletter-poster {
  /* Twice the old 84px, as asked. TMDB's own ratio is declared rather than
     inferred, so the box is the right shape before the image lands and
     cannot be distorted by anything around it. */
  aspect-ratio: 2 / 3;
  border-radius: 0.3rem;
  float: left;
  height: auto;
  margin: 0.2rem 0.9rem 0.4rem 0;
  object-fit: cover;
  width: 168px;
}

.newsletter-pick-body {
  min-width: 0;
}

.newsletter-pick-title {
  font-size: 1.05rem;
  font-weight: 700;
  margin: 0;

  a {
    color: white;
    text-decoration: none;
  }

  a:active {
    color: #9ec5fe;
  }
}

.newsletter-year {
  color: rgba(255, 255, 255, 0.55);
  font-size: 0.85rem;
  font-weight: 400;
  margin-left: 0.4rem;
}

.newsletter-credit {
  color: rgba(255, 255, 255, 0.7);
  font-size: 0.82rem;
  margin: 0.1rem 0 0.3rem;
}

.newsletter-scores {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin: 0 0 0.45rem;
}

// White on these would fail against the panel; both of these clear 4.5:1.
.newsletter-score {
  background: rgba(255, 255, 255, 0.1);
  border-radius: 0.2rem;
  color: #d6e4ff;
  font-size: 0.72rem;
  padding: 0.1rem 0.4rem;
}

.newsletter-score--none {
  color: rgba(255, 255, 255, 0.6);
}

.newsletter-why {
  font-size: 0.93rem;
  line-height: 1.5;
  margin: 0 0 0.5rem;
}

.newsletter-pick-footer {
  align-items: center;
  /* `clear` is load-bearing now the poster floats. A flex container is a
     block box: it does NOT shorten its line boxes around a float the way
     paragraphs do, so without this the availability line and the hat button
     would sit UNDERNEATH the poster and be unreachable. Clearing puts them
     below it, full width, which is also where a footer belongs. */
  clear: left;
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
  justify-content: space-between;
  padding-top: 0.2rem;
}

.newsletter-where {
  color: #8fd19e;
  font-size: 0.8rem;
  font-weight: 600;
}

.newsletter-feature {
  margin-top: 2.5rem;
}

.newsletter-feature-why {
  color: #ccc;   /* ~11:1 here; Bootstrap's muted grey would not pass */
  font-size: 0.78rem;
  letter-spacing: 0.02em;
  margin: 0.15rem 0 0.6rem;
  text-transform: uppercase;
}

.newsletter-feature-actions {
  display: flex;
  justify-content: center;
  margin-top: 1.25rem;
}

.newsletter-score--crowd { color: #00e054; }

.newsletter-feature-crowd {
  color: #ccc;
  font-size: 0.8rem;
  margin: -0.25rem 0 0.75rem;
}

// "In this issue": a magazine's contents box.
.newsletter-contents {
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 0.3rem;
  margin: 0 0 2.25rem;
  padding: 0.75rem 0.9rem 0.4rem;
}

.newsletter-contents-title {
  color: #f0d68a;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.12em;
  margin: 0 0 0.35rem;
  text-transform: uppercase;
}

.newsletter-contents-item {
  background: none;
  border: 0;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  color: white;
  display: block;
  min-height: 44px;
  padding: 0.45rem 0;
  text-align: left;
  width: 100%;
}

.newsletter-contents-item:first-of-type { border-top: 0; }
.newsletter-contents-item:active { background: rgba(255, 255, 255, 0.08); }

.newsletter-contents-kicker {
  color: #ccc;
  display: block;
  font-size: 0.7rem;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.newsletter-contents-headline {
  display: block;
  font-family: 'Iowan Old Style', 'Palatino', 'Charter', 'Georgia', 'Times New Roman', serif;
  font-size: 1.02rem;
  line-height: 1.3;
}

// The box office story's top five.
.newsletter-chart {
  border-top: 1px solid rgba(255, 255, 255, 0.18);
  list-style: none;
  margin: 1.25rem 0 0.5rem;
  padding: 0;
}

.newsletter-chart-row {
  align-items: baseline;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  display: flex;
  font-size: 0.9rem;
  gap: 0.6rem;
  padding: 0.45rem 0;
}

.newsletter-chart-rank {
  color: #f0d68a;
  font-weight: 700;
  width: 1.2rem;
}

.newsletter-chart-title {
  flex: 1 1 auto;
  min-width: 0;

  a { color: white; text-decoration: none; }
  a:active { color: #9ec5fe; }
}

.newsletter-chart-gross { font-variant-numeric: tabular-nums; }

.newsletter-chart-change {
  color: #ccc;
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
  text-align: right;
  width: 3.2rem;
}

.newsletter-source {
  font-size: 0.82rem;
  margin: 0.5rem 0 0;

  a { color: #9ec5fe; }
}

// The reader's own week, under the column.
.newsletter-viewings {
  border-top: 1px solid rgba(255, 255, 255, 0.18);
  list-style: none;
  margin: 1.25rem 0 0;
  padding: 0;

  li {
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    display: flex;
    font-size: 0.9rem;
    gap: 0.6rem;
    justify-content: space-between;
    padding: 0.45rem 0;
  }
}

.newsletter-viewing-score {
  color: #f0d68a;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
}

.newsletter-footer {
  border-top: 1px solid rgba(255, 255, 255, 0.12);
  display: flex;
  gap: 0.6rem;
  justify-content: center;
  margin-top: 2.5rem;
  padding-top: 1.25rem;
}

// NOT btn-outline-secondary: that is Bootstrap's #6c757d, the same grey
// vue-ui.md calls out as failing against this app's dark surfaces. #ccc on
// near-black is ~11:1. Press feedback only — a phone keeps :hover stuck.
.newsletter-optout {
  background: none;
  border: 1px solid rgba(255, 255, 255, 0.35);
  color: #ccc;
}

.newsletter-optout:active {
  background: rgba(255, 255, 255, 0.12);
  color: white;
}

.newsletter-error {
  color: #ffc107;
  font-size: 0.85rem;
  margin-top: 0.75rem;
  text-align: center;
}

@media (max-width: 420px) {
  /* Still double the old small-screen size, and still under half the content
     width so the wrapped lines do not collapse to a few words each. */
  .newsletter-poster { width: 136px; }
  .newsletter-kicker { font-size: 1.35rem; }
}
</style>
