<template>
  <span class="follow-bell-wrap" :class="{ block }">
    <button
      type="button"
      class="follow-bell"
      :class="{ following, block }"
      :disabled="busy"
      :aria-pressed="following ? 'true' : 'false'"
      :aria-label="following ? `Stop following ${name}` : `Follow ${name} for new films`"
      @click.stop="toggle"
    >
      <i class="bi" :class="following ? 'bi-bell-fill' : 'bi-bell'"></i>
      <span>{{ busy ? 'One moment…' : following ? 'Following' : 'Follow' }}</span>
    </button>
    <small v-if="note" class="follow-note">{{ note }}</small>
  </span>
</template>

<script>
// Follow a person for new-film pushes (Matt, 2026-12-17: "choose a person, so it
// could be a director or a performer or a cinematographer, anything at all, and
// I want Cinema Roll to notify me when they have new work"). The push Lambda
// does the watching (aws-lambda/pushCadence.js followNews); this only writes
// push/follows/<tmdbPersonId>. The library keeps people by name, so a name with
// no id is looked up on TMDB when tapped.
import { lookupPerson } from '../utils/personLookup.js';
import { trackWhenOnline } from '../assets/javascript/usageEvents.js';

export default {
  name: 'FollowBell',
  props: {
    name: { type: String, required: true },
    personId: { type: Number, default: null },
    // Full width, for the person card's action row.
    block: { type: Boolean, default: false }
  },
  data () {
    return { busy: false, note: '', resolvedId: null };
  },
  computed: {
    follows () {
      // No store (a component test of the card around it): nobody followed.
      return this.$store?.state?.pushFollows || {};
    },
    knownId () {
      if (this.personId != null) return this.personId;
      if (this.resolvedId != null) return this.resolvedId;
      // Already followed under this name: no lookup needed to show it.
      const match = Object.entries(this.follows).find(([, row]) => row?.name === this.name);
      return match ? Number(match[0]) : null;
    },
    following () {
      return this.knownId != null && Boolean(this.follows[this.knownId]);
    }
  },
  methods: {
    async toggle () {
      if (this.busy) return;
      this.note = '';
      this.busy = true;
      try {
        if (this.following) {
          await this.$store.dispatch('unfollowPerson', this.knownId);
          trackWhenOnline('unfollow-person');
          return;
        }
        let id = this.knownId;
        if (id == null) {
          const found = await lookupPerson(this.name);
          id = found?.id ?? null;
          this.resolvedId = id;
        }
        if (id == null) {
          this.note = "Couldn't find them on TMDB just now.";
          return;
        }
        await this.$store.dispatch('followPerson', { id, name: this.name });
        trackWhenOnline('follow-person');
        if (!this.$store.state.pushSubscribed) {
          this.note = 'Turn on notifications in Settings to hear about new films.';
        }
      } catch (error) {
        this.note = "That didn't save. Try again in a moment.";
      } finally {
        this.busy = false;
      }
    }
  }
};
</script>

<style lang="scss" scoped>
.follow-bell-wrap {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.25rem;

  &.block { display: flex; width: 100%; }
}

.follow-bell {
  align-items: center;
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.55);
  border-radius: 999px;
  color: #fff;
  display: inline-flex;
  font-size: 0.85rem;
  gap: 0.35rem;
  line-height: 1.2;
  min-height: 40px;
  padding: 0.3rem 0.85rem;

  &:active { background: rgba(255, 255, 255, 0.15); }

  // Gold with near-black text: well past 4.5:1.
  &.following {
    background: #e0b100;
    border-color: #e0b100;
    color: #1a1a1a;

    &:active { background: #b88f00; }
  }

  &.block {
    border-radius: 6px;
    justify-content: center;
    font-size: 0.9rem;
    padding: 0.7rem 1.2rem;
    width: 100%;
  }

  &:disabled { opacity: 0.7; }
}

.follow-note {
  color: #f0f0f0;
  font-size: 0.8rem;
}
</style>
