<template>
  <!-- A prompt-card in Home's unified notification space, wearing the neutral
       "app" accent — the app talking about itself, per _prompt-card.scss.
       This is the newsletter's only entry point in the app, and deliberately
       so: a weekly issue is NEWS, not a permanent destination, and the
       rainbow button row is documented as fragile (see vue-ui.md, "the extra
       watchlist button broke the rainbow"). Unread, it's here; read, it's
       gone until Friday. -->
  <div v-if="unread" class="prompt-card" :class="{ 'prompt-card--art': art }" @click="open">
    <!-- The issue's own picture behind the words (Matt, 2026-12-25: "sort of
         a boring box … put a poster in there or some artwork"). Decorative:
         a picture that fails to load just leaves the plain card. -->
    <img v-if="art" class="prompt-art" :src="art" alt="" draggable="false" @error="artFailed = true" />
    <span class="prompt-badge prompt-badge-app"><i class="bi bi-envelope-paper-fill"></i></span>
    <span class="prompt-body">
      <span class="prompt-label">This week in film</span>
      <p class="prompt-text">{{ summary }}</p>
      <!-- Short on purpose: "Read this week's issue" broke onto two lines
           in the Duo's pane (Matt, 2026-12-25). The label above already says
           which week. -->
      <a class="prompt-action prompt-action-app newsletter-action" @click.stop="open">Read the issue</a>
    </span>
  </div>
</template>

<script>
// Whether there is an issue the reader hasn't opened yet.
//
// "Read" is remembered in localStorage rather than in the database on
// purpose: it is a per-DEVICE convenience, the same class of state as a
// remembered tab, and syncing it would mean a write on every open of a screen
// whose whole job is to be read once. Reading it on the phone and finding the
// card still up on the laptop is the correct, unsurprising behaviour for a
// newsletter.
import { NEWSLETTER_READ_KEY as READ_KEY } from '../assets/javascript/newsletterRead.js';
import { stillUrl } from '../assets/javascript/newsletterStory.js';
import { posterUrl } from '../assets/javascript/offlinePosterCache.js';

export default {
  name: 'NewsletterNotice',
  // The unread week, or null — for Home's one-at-a-time slot (homeNotices.js).
  // `settled` once the newsletter read has come back (homeNotices.js, settle
  // then hold).
  emits: ['notice', 'settled'],
  data () {
    return { lastRead: null, artFailed: false };
  },
  computed: {
    issue () {
      return this.$store.state.newsletterIssue || null;
    },
    optedIn () {
      return Boolean(this.$store.state.newsletterPrefs?.newsletter);
    },
    unread () {
      if (!this.optedIn || !this.issue?.weekKey) return false;
      return this.issue.weekKey !== this.lastRead;
    },
    // The picture for the card: the feature's still first (the summary names
    // the feature), then any other story's, then the first pick's poster.
    art () {
      if (this.artFailed) return null;
      const i = this.issue || {};
      const still = [i.feature, i.spotlight, i.boxOffice, i.fromYourLog].map((story) => story?.hero).find(Boolean);
      if (still) return stillUrl(still, 'w780');
      return posterUrl((i.picks || []).map((pick) => pick?.posterPath).find(Boolean)) || null;
    },
    noticeSignature () {
      return this.unread ? this.issue.weekKey : null;
    },
    summary () {
      const picks = this.issue?.picks?.length || 0;
      const feature = this.issue?.feature;
      const parts = [];
      if (picks) parts.push(`${picks} new ${picks === 1 ? 'film' : 'films'} worth your time`);
      // Only an anniversary piece has an age; the trending, person and
      // original pieces read "at undefined" (Matt, 2026-10-09).
      if (feature?.title) parts.push(feature.turning ? `${feature.title} at ${feature.turning}` : `a piece on ${feature.title}`);
      return parts.length ? `${parts.join(', plus ')}.` : 'This week’s issue is ready.';
    }
  },
  watch: {
    noticeSignature: {
      immediate: true,
      handler (signature) {
        this.$emit('notice', signature);
      }
    },
    // After the tick, so the `notice` watcher has told Home what the week
    // is before Home hears that this source is done.
    '$store.state.newsletterLoaded': {
      immediate: true,
      async handler (loaded) {
        if (!loaded) return;
        await this.$nextTick();
        this.$emit('settled');
      }
    }
  },
  created () {
    // Wrapped: localStorage throws outright in a locked-down private window,
    // and a notice card must never be what takes Home down.
    try {
      this.lastRead = localStorage.getItem(READ_KEY);
    } catch {
      this.lastRead = null;
    }
    // Home does not otherwise read the newsletter, so the card has to ask for
    // it. The action is a no-op without a signed-in account key.
    this.$store.dispatch('loadNewsletter')?.catch?.(() => {});
  },
  methods: {
    open () {
      const week = this.issue?.weekKey;
      if (week) {
        try {
          localStorage.setItem(READ_KEY, week);
        } catch {
          // A device that can't remember it shows the card again. Harmless.
        }
        this.lastRead = week;
      }
      this.$router.push('/newsletter');
    }
  }
};
</script>

<style>
.newsletter-action {
  white-space: nowrap;
}
</style>
