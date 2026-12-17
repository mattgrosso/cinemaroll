<template>
  <!-- Teleported, above the bug button (990) like every pop-up. -->
  <Teleport to="body">
    <div class="follow-sheet-backdrop" @click.self="$emit('close')">
      <div class="follow-sheet" role="dialog" aria-modal="true" aria-labelledby="follow-sheet-title">
        <div class="follow-sheet-head">
          <h3 id="follow-sheet-title">Follow someone</h3>
          <button type="button" class="follow-sheet-close" aria-label="Close" @click="$emit('close')"><i class="bi bi-x-lg"></i></button>
        </div>
        <p class="follow-sheet-hint">Cinema Roll will tell you when they have a new film announced, and again the day it comes out.</p>
        <ul class="follow-sheet-list">
          <li v-for="person in people" :key="person.name" class="follow-sheet-row">
            <span class="follow-sheet-who">
              <span class="follow-sheet-name">{{ person.name }}</span>
              <span class="follow-sheet-role">{{ person.roles.join(', ') }}</span>
            </span>
            <FollowBell :name="person.name" :person-id="person.id" />
          </li>
        </ul>
      </div>
    </div>
  </Teleport>
</template>

<script>
// The movie page's list of who made the film, each with a Follow bell
// (Matt, 2026-12-17: "a director or a performer or a cinematographer,
// anything at all").
import FollowBell from './FollowBell.vue';
import backgroundScrollLock from '../mixins/backgroundScrollLock.js';

export default {
  name: 'FollowPeopleSheet',
  components: { FollowBell },
  mixins: [backgroundScrollLock],
  props: {
    // [{ name, id (TMDB person id or null), roles: ['Director', …] }]
    people: { type: Array, required: true }
  },
  emits: ['close'],
  mounted () {
    this.lockBackgroundScroll(true);
  }
};
</script>

<!-- Unscoped: teleported to <body>, outside this component's scope root. -->
<style lang="scss">
.follow-sheet-backdrop {
  background: rgba(0, 0, 0, 0.6);
  display: flex;
  align-items: flex-end;
  justify-content: center;
  inset: 0;
  position: fixed;
  z-index: 1000;
}

.follow-sheet {
  background: #1e1e1e;
  border: 1px solid #2e2e2e;
  border-radius: 14px 14px 0 0;
  color: #fff;
  max-height: 80dvh;
  max-width: 560px;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 1rem 1rem 1.5rem;
  width: 100%;
}

.follow-sheet-head {
  align-items: center;
  display: flex;
  justify-content: space-between;

  h3 { font-size: 1.15rem; margin: 0; }
}

.follow-sheet-close {
  background: transparent;
  border: 0;
  color: #fff;
  font-size: 1.1rem;
  height: 40px;
  width: 40px;

  &:active { opacity: 0.6; }
}

.follow-sheet-hint {
  color: #ccc;
  font-size: 0.85rem;
  margin: 0.25rem 0 0.75rem;
}

.follow-sheet-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.follow-sheet-row {
  align-items: center;
  border-top: 1px solid #2e2e2e;
  display: flex;
  gap: 0.75rem;
  justify-content: space-between;
  padding: 0.5rem 0;
}

.follow-sheet-who {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.follow-sheet-name { font-size: 0.95rem; }

.follow-sheet-role {
  color: #ccc;
  font-size: 0.78rem;
}
</style>
