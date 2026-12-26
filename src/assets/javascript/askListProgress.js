// What the Ask screen shows while an answer is being made (Matt, 2026-12-26,
// once some asks took most of a minute: "what can we do to indicate progress
// ... a little progress bar as it fills up, or at least ... a clear
// indication"). The job keeps a `trace` of every lookup Claude has made
// (aws-lambda/askList.js); this turns it into plain lines, the thing it is
// doing now, and how full the bar is. Pure.

const plural = (n, word) => `${Number(n).toLocaleString()} ${word}${Number(n) === 1 ? '' : 's'}`;

const GROUP_WORDS = {
  director: 'director', cast: 'actor', writer: 'writer', composer: 'composer', cinematographer: 'cinematographer', editor: 'editor', producer: 'producer',
  genre: 'genre', keyword: 'keyword', country: 'country', language: 'language', company: 'company', releaseYear: 'release year', releaseDecade: 'decade',
  firstWatchYear: 'the year you first saw them', setIn: 'where they are set', filmedIn: 'where they were shot', timesWatched: 'times watched', scoreBand: 'score',
  awardCategory: 'award', awardPerson: 'award winner', awardYear: 'awards year', awardGiver: 'who gave the award',
  watchYear: 'the year you watched', watchMonth: 'month', watchMonthOfYear: 'month of the year', watchWeekday: 'day of the week', medium: 'how you watched', tag: 'tag'
};
const AWARD_WORDS = { oscars: 'Oscars', mine: 'your own awards', 'golden globes': 'Golden Globes', bafta: 'BAFTAs', cannes: 'Cannes', venice: 'Venice', any: 'awards' };

/** A search's filters in a few words: "Theater, 2026", "Paul Newman", "your films". */
export function describeAsk (asked = {}) {
  const parts = [];
  ['title', 'person', 'genre', 'keyword', 'tag', 'medium', 'company', 'country', 'language', 'setIn', 'filmedIn'].forEach((key) => { if (asked[key]) parts.push(String(asked[key])); });
  if (asked.award || asked.awardCategory || asked.awardPerson) parts.push([AWARD_WORDS[asked.award] || 'awards', asked.awardCategory, asked.awardPerson, asked.awardYear].filter(Boolean).join(' '));
  if (asked.scoreOn && asked.scoreOn !== 'total') parts.push(`${asked.scoreOn} scores`);
  if (asked.rescored) parts.push('films you scored again');
  const year = (day) => String(day || '').slice(0, 4);
  if (asked.watchedFrom || asked.watchedTo) parts.push(year(asked.watchedFrom) === year(asked.watchedTo) ? `watched in ${year(asked.watchedFrom)}` : asked.watchedFrom && asked.watchedTo ? `watched ${year(asked.watchedFrom)} to ${year(asked.watchedTo)}` : asked.watchedFrom ? `watched since ${year(asked.watchedFrom)}` : `watched up to ${year(asked.watchedTo)}`);
  if (asked.releaseYearFrom || asked.releaseYearTo) parts.push(asked.releaseYearFrom === asked.releaseYearTo ? `from ${asked.releaseYearFrom}` : asked.releaseYearFrom && asked.releaseYearTo ? `from ${asked.releaseYearFrom} to ${asked.releaseYearTo}` : asked.releaseYearFrom ? `since ${asked.releaseYearFrom}` : `up to ${asked.releaseYearTo}`);
  return parts.slice(0, 3).join(', ').slice(0, 70) || 'your films';
}

/** One line for each lookup made so far, oldest first. */
export function progressSteps (trace) {
  return (Array.isArray(trace) ? trace : []).map((step) => {
    if (step.details) return `Looked closely at ${step.details.slice(0, 2).join(' and ')}${step.details.length > 2 ? ` and ${step.details.length - 2} more` : ''}`;
    if (step.titles !== undefined && step.titles !== null) return `Read ${plural(step.titles, 'title')}${describeAsk(step.asked) === 'your films' ? '' : ` (${describeAsk(step.asked)})`}`;
    if (step.count) return step.asked?.groupBy ? `Counted ${plural(step.total, 'film')} by ${GROUP_WORDS[step.asked.groupBy] || step.asked.groupBy}` : `Added up ${plural(step.total, 'film')} (${describeAsk(step.asked)})`;
    return `Searched ${describeAsk(step.asked)}: ${plural(step.total, 'film')}`;
  });
}

/** What it is doing right now. */
export function progressNow (trace, { starting = false } = {}) {
  if (starting) return 'Sending your films';
  const steps = Array.isArray(trace) ? trace : [];
  if (!steps.length) return 'Reading your ask';
  const last = steps[steps.length - 1];
  if (last.titles !== undefined && last.titles !== null) return 'Choosing the films that fit';
  return 'Working out the answer';
}

/** About how long this kind of ask takes, in seconds: longer once it is reading titles, and for each extra lookup. */
export function expectedSeconds (trace) {
  const steps = Array.isArray(trace) ? trace : [];
  const titles = steps.reduce((sum, step) => sum + (Number(step.titles) || 0), 0);
  return 14 + Math.min(titles / 40, 40) + Math.max(steps.length - 2, 0) * 4;
}

/**
 * How full the bar is, 0 to 1. Nobody knows how long Claude will take, so the bar is an estimate that
 * always moves and never claims to be done: four fifths full at the expected time, then slower and slower.
 * It never goes backwards when a new step raises the estimate (`floor` is where it last stood).
 */
export function progressFraction (elapsedMs, trace, floor = 0) {
  const ratio = Math.max(elapsedMs, 0) / 1000 / expectedSeconds(trace);
  return Math.max(Math.min(1 - Math.exp(-1.6 * ratio), 0.97), floor);
}
