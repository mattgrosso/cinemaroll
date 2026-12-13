<template>
  <!-- How to play, the house standard from Matt's other game apps: the card
       opens by itself the first time a game is played on this device, and
       the ? keeps it one tap away after that. Which game, and what the card
       says, both come from the route and gameList.js — nothing per game
       lives in the game components but the one <GameHowTo/> tag. -->
  <template v-if="game">
    <!-- In the iOS shell there is no header to carry the game's art, so
         the game wears it here (styles in duo.scss). -->
    <img v-if="nameplate" :src="game.banner" :alt="game.name" class="game-nameplate">
    <button
      type="button"
      class="howto-button"
      aria-label="How to play"
      @click="open = true"
    ><i class="bi bi-question-lg"></i></button>

    <Teleport to="body">
      <div v-if="open" class="howto-backdrop" @click.self="close">
        <div class="howto-card" role="dialog" :aria-label="`How to play ${game.name}`">
          <img :src="game.banner" :alt="game.name" class="howto-art">
          <div class="howto-body">
            <h2 class="howto-title">How to play</h2>
            <ul class="howto-lines">
              <li v-for="(line, index) in game.howTo" :key="index" class="howto-line">
                <i class="bi" :class="line.icon"></i>
                <span>{{ line.text }}</span>
              </li>
            </ul>
            <button type="button" class="btn-game btn-game-primary full-width" @click="close">Got it</button>
          </div>
        </div>
      </div>
    </Teleport>
  </template>
</template>

<script>
import { gameForPath, howToSeen, markHowToSeen } from '../../assets/javascript/games/gameList.js';
import { spineMixin } from '../../utils/spine.js';
import { duo } from '../../utils/duo.js';

// On the Duo, inside the iOS shell, a game's buttons are the bands of the
// phone's column (utils/spine.js), in the same places in every game: red
// starts a new round, orange is this card, yellow is the game's helper (a
// hint, the next clue, undo) and blue is the stats. This tag is in every
// game, so it publishes them; `g` is the game's own component.
//
// `over` says a round has ended. New round is only live then: mid-round it
// would throw the round away, and the column sits under the thumb. For the
// same reason giving up stays on the page, small, where each game put it.
export const GAME_BANDS = {
  '/games/cineplexity': { over: (g) => !!g.round && g.finished, fresh: (g) => g.startRound() },
  '/games/clue-budget': { over: (g) => !!g.target && g.status !== 'playing', fresh: (g) => g.startNewRound() },
  '/games/connections': {
    over: (g) => !!g.puzzle && g.status !== 'playing',
    fresh: (g) => g.start(),
    helper: (g) => (g.puzzle && g.status === 'playing' ? { label: 'Deselect', icon: 'bi-x-circle', disabled: !g.selectedKeys?.length, run: () => g.deselectAll() } : null)
  },
  '/games/higher-lower': { over: (g) => !!g.gameOver, fresh: (g) => g.start(typeof g.mode === 'string' ? g.mode : 'score') },
  '/games/poster-zoom': { over: (g) => !!g.target && g.status !== 'playing', fresh: (g) => g.startNewRound() },
  '/games/wordle': { over: (g) => !!g.target && g.status !== 'playing', fresh: (g) => g.startNewPuzzle() },
  '/games/six-degrees': {
    over: (g) => !!g.pair && g.status !== 'playing',
    fresh: (g) => g.start(),
    helper: (g) => (g.pair && g.status === 'playing' ? { label: 'Hint', icon: 'bi-lightbulb', run: () => g.giveHint() } : null)
  },
  '/games/stamp': {
    over: (g) => !!g.round && g.finished,
    fresh: (g) => g.startRound(),
    helper: (g) => (g.round && !g.finished ? { label: 'Undo', icon: 'bi-arrow-counterclockwise', disabled: !g.history?.length, run: () => g.undo() } : null)
  },
  '/games/tagline': { over: (g) => !!(g.gameOver || g.noTaglineFound), fresh: (g) => g.playAgain() },
  '/games/timeline': { over: (g) => !!g.gameOver, fresh: (g) => g.start() },
  '/games/trivia': {
    over: (g) => !!g.target && g.status !== 'playing',
    fresh: (g) => g.startNewRound(),
    helper: (g) => (g.target && g.status === 'playing' && !g.loading && !g.loadError
      ? { label: 'Next clue', icon: 'bi-lightbulb', disabled: g.revealedCount >= (g.facts?.length || 0), run: () => g.revealNextFact() }
      : null)
  },
  '/games/you-or-crowd': { over: (g) => !!g.gameOver, fresh: (g) => g.start() }
};

export function gameBands (path, g, { howTo, stats }) {
  const bands = GAME_BANDS[path];
  const over = !!(bands && g && bands.over(g));
  const helper = bands?.helper && g ? bands.helper(g) : null;
  return [
    { id: 'new', label: 'New round', icon: 'bi-arrow-repeat', disabled: !over, action: () => { if (bands && g && bands.over(g)) bands.fresh(g); } },
    { id: 'howto', label: 'How to', icon: 'bi-question-lg', action: howTo },
    helper ? { id: 'helper', label: helper.label, icon: helper.icon, disabled: !!helper.disabled, action: helper.run } : null,
    null,
    { id: 'stats', label: 'Stats', icon: 'bi-bar-chart', action: stats }
  ];
}

export default {
  name: 'GameHowTo',
  mixins: [spineMixin],
  data () {
    return {
      open: false
    };
  },
  computed: {
    game () {
      return gameForPath(this.$route?.path);
    },
    // The shell has no header at all; a wide page's header is one plain
    // line with no art (2026-12-12). Either way the game wears its own.
    nameplate () {
      return duo.native || duo.open;
    },
    spineButtons () {
      if (!this.game) return [];
      return gameBands(this.game.path, this.$parent, {
        howTo: () => { this.open = true; },
        stats: () => this.$router.push('/games/stats')
      });
    }
  },
  created () {
    if (this.game && !howToSeen(this.game.path)) this.open = true;
  },
  methods: {
    // Seen means dismissed, not merely shown: a card closed by leaving the
    // screen mid-read comes back next time.
    close () {
      this.open = false;
      if (this.game) markHowToSeen(this.game.path);
    }
  }
};
</script>

<style lang="scss" scoped>
@import '@/assets/scss/game-buttons';

// Mirrors BackLink on the opposite corner: same dark pill over the header
// banner, same 40px target. The version badge sits bottom-right, so the top
// right corner is free.
.howto-button {
  align-items: center;
  background: rgba(0, 0, 0, 0.6);
  border: none;
  border-radius: 6px;
  color: #eee;
  display: flex;
  font-size: 1.1rem;
  justify-content: center;
  min-height: 40px;
  min-width: 40px;
  position: absolute;
  right: 6px;
  top: 6px;
  z-index: 600;
}

.howto-button:active {
  opacity: 0.7;
}

.howto-backdrop {
  align-items: center;
  background: rgba(0, 0, 0, 0.75);
  display: flex;
  inset: 0;
  justify-content: center;
  padding: 1rem;
  position: fixed;
  z-index: 2000;
}

.howto-card {
  background: #161616;
  border: 1px solid #2e2e2e;
  border-radius: 12px;
  color: #eee;
  max-height: calc(100dvh - 2rem);
  max-width: 400px;
  overflow-y: auto;
  width: 100%;
}

// The game's own banner art, which carries its name — so the card needs no
// separate title for the game.
// Every banner is 16:9; reserving it keeps the lines from jumping when the
// art arrives.
.howto-art {
  aspect-ratio: 16 / 9;
  border-radius: 12px 12px 0 0;
  display: block;
  width: 100%;
}

.howto-body {
  padding: 1rem 1.25rem 1.25rem;
}

.howto-title {
  font-size: 1.1rem;
  font-weight: 700;
  margin: 0 0 0.75rem;
}

.howto-lines {
  list-style: none;
  margin: 0 0 1.25rem;
  padding: 0;
}

.howto-line {
  align-items: flex-start;
  display: flex;
  font-size: 0.95rem;
  gap: 0.75rem;
  line-height: 1.35;
  margin-bottom: 0.7rem;

  i {
    color: #ffc107;
    flex: 0 0 1.25rem;
    font-size: 1.1rem;
    line-height: 1.3;
    text-align: center;
  }
}
</style>
