// Wrapped: Year in Review told as tap-through cards, one finding each
// (report 2026-12-02, Matt: "we have a lot of really fun data we can work
// with, so be creative … find some cool things to share", then "we already
// have a year in review … revamp that and turn it into a better wrapped").
//
// Pure and store-free. Every function takes the year's VIEWINGS (the shape
// `allViewings` in yearInReview.js builds, which carries the raw `rating`)
// plus whatever library-wide data it needs, and answers null when there
// isn't enough to say something true. `wrappedCards` turns the answers into
// card objects; a null fact is simply a card that doesn't show.

import { FINGERPRINT_CRITERIA, isImportedRating } from './ratingFingerprint.js';
import { placeNames, PLACE_TYPES } from './places.js';
import { movieBuckets, settingRelation } from './settingTimes.js';
import { movieMoney } from './boxOfficeIndex.js';
import { crowdCount } from './letterboxdCompare.js';
import { expandNomineeFromMinimal } from './personalAwards.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * When a year's Wrapped opens: the start of December 31 of that year, local
 * time (report 2026-12-05, Natalie on Dec 5: "I shouldn't have been able to
 * see" Wrapped). Before then the year is still happening; its cards don't
 * autoplay, there's no Play button, and the screen opens on the latest year
 * that IS open. The full page of numbers stays reachable from the year pill.
 */
export function wrappedReleaseAt (year) {
  return new Date(Number(year), 11, 31, 0, 0, 0, 0);
}

export function wrappedIsOpen (year, now = Date.now()) {
  return Number(now) >= wrappedReleaseAt(year).getTime();
}

/** "Dec 31", for the pill and the note on a year still held. */
export function wrappedOpensLabel (year) {
  const at = wrappedReleaseAt(year);
  return `${MONTHS[at.getMonth()].slice(0, 3)} ${at.getDate()}`;
}

/** The latest viewing of each film in the list (a rewatch counts once). */
export function latestPerFilm (viewings) {
  const byFilm = new Map();
  (viewings || []).forEach((viewing) => {
    const id = viewing?.movie?.id;
    if (id != null) byFilm.set(id, viewing);
  });
  return [...byFilm.values()];
}

const valueOf = (rating, key) => {
  const value = parseFloat(rating?.[key]);
  return Number.isFinite(value) ? value : null;
};

/**
 * Which criteria the year's ratings ran above and below your usual. Each
 * viewing's criterion is measured against the library norm in standard
 * deviations (ratingFingerprint.js's `criterionNorms`), then averaged over
 * the year. Imported Letterboxd ratings score every criterion alike, so
 * they're left out, as they are from the movie page's fingerprint.
 */
export function yearFingerprint (viewings, norms, { minViewings = 5, minLean = 0.15 } = {}) {
  if (!norms) return null;
  const rated = (viewings || []).filter((viewing) => viewing.rating && !isImportedRating(viewing.rating));
  if (rated.length < minViewings) return null;

  const rows = FINGERPRINT_CRITERIA.map(({ key, label, color }) => {
    const { mean = 0, sd = 0 } = norms[key] || {};
    let sum = 0;
    let n = 0;
    let diffSum = 0;
    rated.forEach((viewing) => {
      const value = valueOf(viewing.rating, key);
      if (value == null || !(sd > 0)) return;
      sum += (value - mean) / sd;
      diffSum += value - mean;
      n += 1;
    });
    return n ? { key, label, color, z: sum / n, diff: diffSum / n, count: n } : null;
  }).filter(Boolean);
  if (!rows.length) return null;

  const sorted = [...rows].sort((a, b) => b.z - a.z);
  const high = sorted[0].z >= minLean ? sorted[0] : null;
  const low = sorted.at(-1).z <= -minLean ? sorted.at(-1) : null;
  if (!high && !low) return null;
  return { high, low, rows: sorted, count: rated.length };
}

/**
 * The film that stuck with you hardest: the highest Stickiness given to a
 * viewing this year (0–5, set a week or more after watching), score breaking
 * ties. Only Stickiness actually given counts; an unset one is not a 1.
 */
export function stuckHardest (viewings, { minRated = 3 } = {}) {
  const sticky = (viewings || []).filter((viewing) => {
    if (!viewing.rating || isImportedRating(viewing.rating)) return false;
    const value = valueOf(viewing.rating, 'stickiness');
    return value != null && value >= 0 && value <= 5;
  });
  if (sticky.length < minRated) return null;
  const best = sticky.reduce((top, viewing) => {
    const a = valueOf(viewing.rating, 'stickiness');
    const b = valueOf(top.rating, 'stickiness');
    if (a !== b) return a > b ? viewing : top;
    return (viewing.score ?? -1) > (top.score ?? -1) ? viewing : top;
  });
  const stickiness = valueOf(best.rating, 'stickiness');
  if (stickiness < 3) return null;
  return { viewing: best, stickiness, rated: sticky.length };
}

/** Where the year's stories were set (Wikidata's narrative locations). */
export function placesOnScreen (viewings, { minFilms = 2 } = {}) {
  const counts = new Map();
  const films = latestPerFilm(viewings);
  films.forEach((viewing) => {
    placeNames(viewing.movie, PLACE_TYPES.NARRATIVE).forEach((name) => {
      const bucket = counts.get(name) || { name, count: 0, viewings: [] };
      bucket.count += 1;
      bucket.viewings.push(viewing);
      counts.set(name, bucket);
    });
  });
  if (!counts.size) return null;
  const ranked = [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const top = ranked[0];
  if (top.count < minFilms) return null;
  const best = [...top.viewings].sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  return { top: { name: top.name, count: top.count, viewings: best }, runnerUp: ranked[1] || null, places: counts.size };
}

/** When the year's stories were set: the era you visited most, and how often you went back. */
export function erasOnScreen (viewings, { minFilms = 2 } = {}) {
  const counts = new Map();
  let past = 0;
  let future = 0;
  let told = 0;
  let deepest = null;
  latestPerFilm(viewings).forEach((viewing) => {
    const buckets = movieBuckets(viewing.movie);
    buckets.forEach((bucket) => {
      const entry = counts.get(bucket.key) || { ...bucket, count: 0, viewings: [] };
      entry.count += 1;
      entry.viewings.push(viewing);
      counts.set(bucket.key, entry);
    });
    if (buckets.length && (!deepest || buckets[0].order < deepest.bucket.order)) {
      deepest = { viewing, bucket: buckets[0] };
    }
    const relation = settingRelation(viewing.movie);
    if (relation) told += 1;
    if (relation === 'past') past += 1;
    if (relation === 'future') future += 1;
  });
  if (!counts.size) return null;
  const top = [...counts.values()].sort((a, b) => b.count - a.count || a.order - b.order)[0];
  if (top.count < minFilms) return null;
  return { top, past, future, told, deepest, eras: counts.size };
}

const isTheater = (rating) => String(rating?.medium || '').trim().toLowerCase() === 'theater';

/** Nights out: viewings marked as seen in a theater. */
export function theaterTrips (viewings) {
  const trips = (viewings || []).filter((viewing) => isTheater(viewing.rating));
  if (!trips.length) return null;
  const minutes = trips.reduce((sum, viewing) => sum + (viewing.runtime || 0), 0);
  const best = trips.filter((viewing) => viewing.score !== null)
    .sort((a, b) => b.score - a.score)[0] || null;
  const months = new Set(trips.map((viewing) => new Date(viewing.at).getMonth()));
  return { count: trips.length, minutes, best, share: trips.length / viewings.length, months: months.size };
}

/**
 * What the year's films took at the box office, from Box Office History
 * (`movieMoney`, as reported — the domestic lifetime). Waits for the
 * archive's index: no mixing TMDB's numbers in beside it.
 */
export function boxOfficeYear (viewings, index, { minFilms = 5 } = {}) {
  if (!index) return null;
  const grossed = latestPerFilm(viewings)
    .map((viewing) => ({ viewing, gross: movieMoney(viewing.movie, index).boxOffice }))
    .filter((row) => row.gross > 0)
    .sort((a, b) => b.gross - a.gross);
  if (grossed.length < minFilms) return null;
  return {
    total: grossed.reduce((sum, row) => sum + row.gross, 0),
    films: grossed.length,
    biggest: grossed[0],
    smallest: grossed.at(-1)
  };
}

/**
 * A film you rated near the top of your year that hardly anyone has logged
 * on Letterboxd. Needs the shared crowd figures.
 */
export function hiddenGem (viewings, films, { maxCrowd = 20000, topShare = 0.25 } = {}) {
  if (!films) return null;
  const scored = latestPerFilm(viewings).filter((viewing) => viewing.score !== null)
    .sort((a, b) => b.score - a.score);
  if (scored.length < 4) return null;
  const cut = Math.max(1, Math.ceil(scored.length * topShare));
  const candidates = scored.slice(0, cut)
    .map((viewing) => ({ viewing, crowd: crowdCount(films, viewing.movie.id) }))
    .filter((row) => row.crowd !== null && row.crowd < maxCrowd)
    .sort((a, b) => a.crowd - b.crowd);
  return candidates[0] || null;
}

/**
 * The friend whose scores ran closest to yours on this year's films. A
 * friend's published `ratings` map is tmdbId -> { r } on the same 0–10 scale
 * as yours; shelf-only sharers publish none and can't be compared.
 */
export function clubTwin (viewings, friends, { minShared = 5 } = {}) {
  const mine = latestPerFilm(viewings).filter((viewing) => viewing.score !== null);
  let twin = null;
  (friends || []).forEach((friend) => {
    const theirs = friend?.profile?.ratings;
    if (!theirs) return;
    const shared = [];
    mine.forEach((viewing) => {
      const their = theirs[viewing.movie.id] ?? theirs[String(viewing.movie.id)];
      if (Number.isFinite(their?.r)) shared.push({ viewing, mine: viewing.score, theirs: their.r });
    });
    if (shared.length < minShared) return;
    const gap = shared.reduce((sum, row) => sum + Math.abs(row.mine - row.theirs), 0) / shared.length;
    if (!twin || gap < twin.gap || (gap === twin.gap && shared.length > twin.shared.length)) {
      const bothLoved = [...shared].sort((a, b) => Math.min(b.mine, b.theirs) - Math.min(a.mine, a.theirs))[0];
      twin = { name: friend.name, gap, shared, bothLoved };
    }
  });
  return twin;
}

/** Your own awards' Best Picture for the films of `year`, if you've picked one. */
export function awardsBestPicture (personalAwards, year, library) {
  const winner = personalAwards?.[year]?.categories?.bestPicture?.winner;
  if (!winner) return null;
  const expanded = expandNomineeFromMinimal(winner, library || []);
  const movie = expanded?.movie;
  if (!movie) return null;
  const nominees = (personalAwards[year].categories.bestPicture.nominees || []).length;
  return { movie, nominees };
}

const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/**
 * A film personality for the year, in one title and one line, from facts
 * the cards already showed. Rules, not randomness: the same year always
 * gets the same personality.
 */
export function filmPersonality ({
  viewings = [], year, firstTimeCount = 0, theater = null, longestStreak = 0,
  currentShare = 0, topGenre = null, averageDelta = null
} = {}) {
  const count = viewings.length;
  if (count < 5) return null;
  const ages = viewings.filter((v) => v.releaseYear !== null).map((v) => year - v.releaseYear);
  const age = median(ages) ?? 0;
  const firstShare = firstTimeCount / count;

  let noun = 'Film Lover';
  if (theater && theater.count >= 5 && theater.share >= 0.25) noun = 'Big-Screen Regular';
  else if (longestStreak >= 7) noun = 'Marathoner';
  else if (firstShare <= 0.7) noun = 'Comfort Rewatcher';
  else if (firstShare >= 0.9 && count >= 20) noun = 'Explorer';

  let adjective = 'Wide-Ranging';
  if (currentShare >= 40) adjective = 'Up-to-the-Minute';
  else if (age >= 30) adjective = 'Time-Travelling';
  else if (age >= 15) adjective = 'Old-Soul';

  const decades = new Map();
  viewings.forEach((v) => {
    if (v.releaseYear === null) return;
    const decade = Math.floor(v.releaseYear / 10) * 10;
    decades.set(decade, (decades.get(decade) || 0) + 1);
  });
  const topDecade = [...decades.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0];

  const parts = [`${count} films`];
  if (topDecade != null) parts.push(`mostly from the ${topDecade}s`);
  let line = parts.join(', ');
  if (topGenre) line += `, with a soft spot for ${topGenre.toLowerCase()}`;
  if (averageDelta !== null && averageDelta >= 0.3) line += ', and a generous hand with scores';
  else if (averageDelta !== null && averageDelta <= -0.3) line += ', and a tougher eye than usual';
  return { title: `The ${adjective} ${noun}`, line: `${line}.` };
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const score = (n) => Number(n).toFixed(2);

/** "$1.2 billion", "$84 million", "$310,000". */
export function money (amount) {
  if (amount >= 1e9) return `$${(amount / 1e9).toFixed(1)} billion`;
  if (amount >= 1e6) return `$${Math.round(amount / 1e6)} million`;
  return `$${Math.round(amount).toLocaleString()}`;
}

const hours = (minutes) => {
  const h = Math.round(minutes / 60);
  return h >= 1 ? plural(h, 'hour') : plural(minutes, 'minute');
};

/**
 * Every card the year has something true to say for, in the order they're
 * told. `facts` is whatever the screen worked out; a missing fact drops its
 * card. Each card: { key, kicker, big?, headline, detail?, posters?, photo? }.
 */
export function wrappedCards (facts) {
  const {
    year, viewings = [], days = 0, minutes = 0, comparison = null, ends = null,
    months = [], rhythm = null, weekday = null, signature = [], fingerprint = null,
    sticky = null, places = null, eras = null, theater = null, boxOffice = null,
    best = null, discoveries = null, crowd = null, gem = null, actor = null,
    director = null, twin = null, awards = null, awardsName = null, personality = null,
    inProgress = false
  } = facts || {};
  if (!viewings.length) return [];
  const cards = [];

  cards.push({
    key: 'intro',
    kicker: 'Your year in film',
    big: String(year),
    headline: `${plural(viewings.length, 'film')} on ${plural(days, 'day')}.`,
    detail: minutes ? `${hours(minutes)} in the dark. Tap to see what it added up to.` : 'Tap to see what it added up to.'
  });

  if (comparison && comparison.countDelta !== 0) {
    const more = comparison.countDelta > 0;
    cards.push({
      key: 'versus',
      kicker: `Against ${year - 1}${comparison.partial ? ', by this date' : ''}`,
      big: `${more ? '+' : '−'}${Math.abs(comparison.countDelta)}`,
      headline: `${more ? 'More' : 'Fewer'} films than the year before.`,
      detail: comparison.averageDelta !== null && comparison.averageDelta !== 0
        ? `And you scored them ${comparison.averageDelta > 0 ? 'higher' : 'lower'}: ${score(comparison.now.average)} on average, against ${score(comparison.before.average)}.`
        : null
    });
  }

  if (ends && ends.first.dbKey !== ends.last.dbKey) {
    cards.push({
      key: 'bookends',
      kicker: 'How it opened, how it closed',
      headline: inProgress
        ? `It started with ${ends.first.movie.title}. The latest: ${ends.last.movie.title}.`
        : `It started with ${ends.first.movie.title} and ended with ${ends.last.movie.title}.`,
      posters: [ends.first.movie, ends.last.movie]
    });
  }

  const busiest = [...months].sort((a, b) => b.count - a.count)[0];
  if (busiest && busiest.count >= 3) {
    cards.push({
      key: 'month',
      kicker: 'Your busiest month',
      big: MONTHS[busiest.month],
      headline: `${plural(busiest.count, 'film')}${busiest.best ? `, and the best of them was ${busiest.best.movie.title}.` : '.'}`,
      posters: busiest.best ? [busiest.best.movie] : []
    });
  }

  if (rhythm && rhythm.longest.length >= 3) {
    cards.push({
      key: 'streak',
      kicker: 'Your longest run',
      big: plural(rhythm.longest.length, 'day'),
      headline: 'In a row, with a film every single day.',
      detail: weekday?.busiest
        ? `${weekday.busiest.name} was your night: ${weekday.share}% of the year's films.`
        : null
    });
  }

  const lean = signature[0];
  if (lean) {
    const what = lean.facet === 'decade' ? `films from the ${lean.value}` : lean.facet === 'director' ? lean.value : lean.value.toLowerCase();
    cards.push({
      key: 'signature',
      kicker: `What made ${year} different`,
      big: `${lean.ratio}×`,
      headline: `as much ${what} as you usually watch.`,
      detail: signature[1] ? `Close behind: ${signature[1].facet === 'decade' ? `the ${signature[1].value}` : signature[1].value} (${signature[1].ratio}×).` : null
    });
  }

  if (fingerprint) {
    const { high, low } = fingerprint;
    cards.push({
      key: 'fingerprint',
      kicker: `The shape of your ${year} scores`,
      big: high ? high.label : low.label,
      headline: high
        ? `ran higher than usual. Your films this year gave you more ${high.label.toLowerCase()} than your library does.`
        : `ran lower than usual this year.`,
      detail: high && low ? `${low.label} came in lowest against your norm.` : null,
      color: (high || low).color
    });
  }

  if (sticky) {
    cards.push({
      key: 'sticky',
      kicker: 'The one that stuck',
      headline: `${sticky.viewing.movie.title} stayed with you hardest.`,
      detail: `Stickiness ${sticky.stickiness} out of 5, weeks after the credits rolled.`,
      posters: [sticky.viewing.movie]
    });
  }

  if (places) {
    cards.push({
      key: 'places',
      kicker: 'Where your films took you',
      big: places.top.name,
      headline: `${plural(places.top.count, 'film')} set there, more than anywhere else.`,
      detail: `${plural(places.places, 'place')} on screen in all.`,
      posters: places.top.viewings.slice(0, 3).map((v) => v.movie)
    });
  }

  if (eras) {
    const away = eras.past + eras.future;
    cards.push({
      key: 'eras',
      kicker: 'When your films took you',
      big: eras.top.label,
      headline: `Your most-visited time: ${plural(eras.top.count, 'film')} set there.`,
      detail: eras.deepest && eras.deepest.bucket.key !== eras.top.key
        ? `Furthest back: ${eras.deepest.viewing.movie.title}, in the ${eras.deepest.bucket.label}.${away ? ` ${plural(away, 'film')} left their own time.` : ''}`
        : (away ? `${plural(away, 'film')} left their own time.` : null),
      posters: eras.top.viewings.slice(0, 3).map((v) => v.movie)
    });
  }

  if (theater) {
    cards.push({
      key: 'theater',
      kicker: 'Nights out',
      big: String(theater.count),
      headline: `${theater.count === 1 ? 'trip' : 'trips'} to the theater, ${hours(theater.minutes)} on the big screen.`,
      detail: theater.best ? `The best of them: ${theater.best.movie.title} (${score(theater.best.score)}).` : null,
      posters: theater.best ? [theater.best.movie] : []
    });
  }

  if (boxOffice) {
    cards.push({
      key: 'boxOffice',
      kicker: 'Follow the money',
      big: money(boxOffice.total),
      headline: `What your ${year} films took at the US box office, as reported.`,
      detail: `Biggest: ${boxOffice.biggest.viewing.movie.title} (${money(boxOffice.biggest.gross)}). Smallest: ${boxOffice.smallest.viewing.movie.title} (${money(boxOffice.smallest.gross)}).`,
      posters: [boxOffice.biggest.viewing.movie, boxOffice.smallest.viewing.movie]
    });
  }

  if (discoveries && discoveries.count) {
    cards.push({
      key: 'discoveries',
      kicker: 'New to you',
      big: String(discoveries.count),
      headline: `first-time watches, ${discoveries.share}% of the year.`,
      detail: discoveries.best ? `Best discovery: ${discoveries.best.movie.title} (${score(discoveries.best.score)}).` : null,
      posters: discoveries.best ? [discoveries.best.movie] : []
    });
  }

  if (crowd?.hottest) {
    const row = crowd.hottest;
    cards.push({
      key: 'crowd',
      kicker: 'Your hottest take',
      headline: `You put ${row.viewing.movie.title} way above where Letterboxd does.`,
      detail: `You: ${score(row.mine)}. The crowd: ★ ${row.crowd.toFixed(2)}.`,
      posters: [row.viewing.movie]
    });
  }

  if (gem) {
    cards.push({
      key: 'gem',
      kicker: 'Your hidden gem',
      headline: `${gem.viewing.movie.title}: only ${gem.crowd.toLocaleString()} people have rated it on Letterboxd.`,
      detail: `You gave it ${score(gem.viewing.score)}. Tell someone.`,
      posters: [gem.viewing.movie]
    });
  }

  if (actor || director) {
    cards.push({
      key: 'people',
      kicker: 'The faces of your year',
      big: actor ? actor.name : director.name,
      headline: actor
        ? `showed up more than anyone: ${plural(actor.count, 'film')}.`
        : `directed ${plural(director.count, 'film')} you watched, more than anyone.`,
      detail: actor && director ? `Behind the camera: ${director.name}, ${plural(director.count, 'film')}.` : null,
      photo: actor?.profile_path || null
    });
  }

  if (twin) {
    cards.push({
      key: 'twin',
      kicker: 'Your Film Club twin',
      big: twin.name,
      headline: `${plural(twin.shared.length, 'film')} you both rated, ${twin.gap.toFixed(1)} points apart on average.`,
      detail: twin.bothLoved ? `You both loved ${twin.bothLoved.viewing.movie.title}.` : null,
      posters: twin.bothLoved ? [twin.bothLoved.viewing.movie] : []
    });
  }

  if (best) {
    cards.push({
      key: 'best',
      kicker: 'Your film of the year',
      headline: `${best.movie.title}. Nothing you watched this year scored higher.`,
      detail: score(best.score),
      posters: [best.movie]
    });
  }

  if (awards) {
    cards.push({
      key: 'awards',
      kicker: `${awardsName || 'Your awards'}, films of ${year}`,
      headline: `Best Picture went to ${awards.movie.title}.`,
      detail: awards.nominees > 1 ? `Out of ${awards.nominees} nominees.` : null,
      posters: [awards.movie]
    });
  }

  cards.push({
    key: 'personality',
    kicker: `Your ${year} in one line`,
    big: personality ? personality.title : String(year),
    headline: personality ? personality.line : `${plural(viewings.length, 'film')}. Here's to the next one.`,
    final: true
  });

  return cards;
}
