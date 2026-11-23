<template>
  <div class="setting-timeline">
    <div class="setting-card">
      <p class="setting-title">When They're Set</p>
      <p v-if="!timeline.known" class="setting-caption">
        None of your films say when they're set yet. Settings → When stories are set fills it in from Wikidata; new ratings pick theirs up on their own.
      </p>
      <template v-else>
        <p class="setting-caption">
          {{ timeline.known }} of your {{ timeline.library }} films say when their story takes place.
          <template v-if="relationLine">{{ relationLine }}</template>
          Tap a row to see its films.
        </p>
        <ul>
          <li
            v-for="row in timeline.rows"
            :key="row.key"
            class="setting-row"
            :class="{ empty: !row.films }"
            @click="row.films && $emit('pick', row.label)"
          >
            <span class="setting-label">{{ row.label }}</span>
            <span class="setting-track"><span class="setting-bar" :style="{ width: barWidth(row) }"></span></span>
            <span class="setting-numbers">{{ row.films }}<span v-if="row.average != null" class="setting-average"> · {{ formatScore(row.average) }}</span></span>
          </li>
        </ul>
      </template>
    </div>
  </div>
</template>

<script>
// When the library's stories take place (Matt, 2026-11-23: "do for time
// setting the way what we did for location setting ... an interesting graph
// that shows like when movies are set"). Rows and the tally come from
// settingTimes.js; a tap hands Insights a `setDuring` chip.
import { getRating } from "../assets/javascript/GetRating.js";
import { formatScore } from "../assets/javascript/formatScore.js";
import { settingTimeline } from "../assets/javascript/settingTimes.js";

export default {
  name: "SettingTimeline",
  props: {
    resultsWithRatings: {
      type: Array,
      required: true
    }
  },
  emits: ['pick'],
  computed: {
    timeline () {
      return settingTimeline(this.resultsWithRatings, (entry) => {
        const score = Number(getRating(entry)?.calculatedTotal);
        return Number.isFinite(score) ? score : null;
      });
    },
    relationLine () {
      const { past, present, future } = this.timeline;
      if (!past && !present && !future) return '';
      const parts = [`${past} look back at least ten years before they were made`, `${present} are set in their own time`];
      if (future) parts.push(`${future} look ahead`);
      return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}.`;
    }
  },
  methods: {
    formatScore,
    barWidth (row) {
      if (!row.films || !this.timeline.most) return '0';
      return `${Math.max(3, Math.round((row.films / this.timeline.most) * 100))}%`;
    }
  }
};
</script>

<style lang="scss" scoped>
.setting-timeline {
  width: 100%;
}

.setting-card {
  border: 1px solid white;
  border-radius: 3px;
  color: white;
  overflow: hidden;

  .setting-title {
    background: var(--accent, #3b5aaa);
    color: var(--accent-text, white);
    border-bottom: 1px solid white;
    font-size: 0.8rem;
    margin: 0;
    padding: 2px 8px;
    text-align: center;
  }

  .setting-caption {
    color: #ccc;
    font-size: 0.72rem;
    margin: 0;
    padding: 0.4rem 0.6rem 0;
  }

  ul {
    list-style: none;
    margin: 0;
    padding: 0.25rem 0.6rem 0.4rem;
    max-height: 20rem;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
  }

  .setting-row {
    align-items: center;
    cursor: pointer;
    display: flex;
    gap: 0.5rem;
    /* Touch targets: 40px minimum (vue-ui rules). */
    min-height: 40px;
    padding: 0.2rem 0;

    &:active {
      opacity: 0.6;
    }

    &.empty {
      cursor: default;

      &:active {
        opacity: 1;
      }

      /* #ccc, not dimmer: Insights panels are as light as #4a4a4a. */
      .setting-label,
      .setting-numbers {
        color: #ccc;
        font-weight: 400;
      }
    }
  }

  .setting-label {
    flex: 0 0 6.6rem;
    font-size: 0.8rem;
    font-weight: 700;
  }

  .setting-track {
    background: rgba(255, 255, 255, 0.08);
    border-radius: 2px;
    flex: 1 1 auto;
    height: 0.8rem;
    min-width: 0;
  }

  .setting-bar {
    background: var(--accent, #3b5aaa);
    border-radius: 2px;
    display: block;
    height: 100%;
  }

  .setting-numbers {
    flex: 0 0 auto;
    font-size: 0.8rem;
    font-weight: 700;
    min-width: 2.2rem;
    text-align: right;
  }

  .setting-average {
    color: #ccc;
    font-weight: 400;
  }
}
</style>
