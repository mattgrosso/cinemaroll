// Where the newsletter's facts come from: TMDB for what became available and
// where it can be watched, OMDb for what critics scored it.
//
// Split out of newsletter.js so it can be imported WITHOUT web-push or the
// Anthropic SDK — scripts/newsletter-dry-run.mjs builds a real brief from a
// laptop with no VAPID keys and no model access, which is how the pipeline
// gets checked against live data before anything is deployed.
//
// `fetch` is the only dependency. Nothing here decides anything; every
// judgement lives in newsletterCompose.js.

const { cinemaScoreSearchUrl, pickCinemaScore } = require('./cinemaScore.js');

const TMDB = 'https://api.themoviedb.org/3';

// --- The facts ---------------------------------------------------------------

const json = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GET ${url.replace(/api_key=[^&]+/, 'api_key=***')} failed: ${res.status}`);
  return res.json();
};

/**
 * Everything that reached streaming or rental in the window.
 *
 * `with_release_type=4|5` is digital and physical — the dates that mean "you
 * can watch this at home now", as opposed to a theatrical date months
 * earlier. Three pages is sixty candidates, which on a measured real week
 * (2026-09-06..19) was comfortably more than enough to find eleven worth
 * considering.
 */
const discoverReleases = async (key, startISO, endISO, pages = 3) => {
  const out = [];
  for (let page = 1; page <= pages; page += 1) {
    const data = await json(`${TMDB}/discover/movie?api_key=${key}&region=US&with_release_type=4|5`
      + `&release_date.gte=${startISO}&release_date.lte=${endISO}&sort_by=popularity.desc&page=${page}`);
    out.push(...(data.results || []));
    if (page >= (data.total_pages || 1)) break;
  }
  return out;
};

/**
 * Providers, genres, director and critic scores for one candidate.
 *
 * Every failure here is swallowed into an empty enrichment rather than thrown:
 * one film whose OMDb lookup 500s must not cost the whole issue, and
 * shortlistReleases already treats a missing score as unknown and a missing
 * provider as "not available", both of which are the right answers.
 */
/**
 * CinemaScore (Matt, 2026-10-06: "you can add cinema score to the
 * newsletter"): the opening-night exit-poll grade, from the site's own
 * title search — the same lookup the movie page uses (cinemaScore.js is
 * the generated twin). Wide releases only; null for everything else, and
 * null on any failure: a grade is a nice-to-have, never a reason to lose
 * the issue.
 */
const cinemaScoreFor = async (title, year) => {
  try {
    const results = await json(cinemaScoreSearchUrl(title));
    return pickCinemaScore(results, { title, year })?.grade || null;
  } catch {
    return null;
  }
};

const enrichCandidate = async (key, omdbKey, movie) => {
  try {
    const [providers, details] = await Promise.all([
      json(`${TMDB}/movie/${movie.id}/watch/providers?api_key=${key}`),
      json(`${TMDB}/movie/${movie.id}?api_key=${key}&append_to_response=credits,release_dates`)
    ]);
    const director = (details.credits?.crew || []).find((c) => c.job === 'Director')?.name || null;
    let omdb = null;
    if (details.imdb_id && omdbKey) {
      omdb = await json(`https://www.omdbapi.com/?i=${details.imdb_id}&apikey=${omdbKey}`)
        .catch(() => null);
    }
    const cinemaScore = await cinemaScoreFor(movie.title, Number(String(details.release_date || movie.release_date || '').slice(0, 4)) || null);
    return {
      providers,
      omdb,
      cinemaScore,
      director,
      imdbId: details.imdb_id || null,
      runtime: details.runtime || null,
      posterPath: details.poster_path || null,
      backdropPath: details.backdrop_path || null,
      releaseDate: details.release_date || null,
      // Every US date TMDB has, so shortlistReleases can tell a film's first
      // trip home from a later move between services.
      usReleases: (details.release_dates?.results || [])
        .find((r) => r.iso_3166_1 === 'US')?.release_dates
        ?.map((r) => ({ type: r.type, date: r.release_date })) || [],
      genres: (details.genres || []).map((g) => g.name),
      // Top-billed cast, for the performer spotlight: an actor the reader
      // rates who is IN one of this week's releases is its best hook.
      cast: (details.credits?.cast || []).slice(0, 8).map((c) => ({ id: c.id, name: c.name, character: c.character || null }))
    };
  } catch (error) {
    console.error(`Enrichment failed for ${movie.id} (${movie.title}):`, error.message);
    return {};
  }
};

/**
 * Candidates for the anniversary piece: well-known films released on this
 * week's dates in years gone by.
 *
 * Pulled from TMDB by release-date window across each candidate year rather
 * than from the library, because the section is "a film worth writing about
 * this week", not "a film you own". A vote floor keeps it to films a reader
 * has plausibly heard of — a 50th anniversary of something nobody saw is not
 * a hook, it is a coincidence.
 */
const anniversaryPool = async (key, now) => {
  const today = new Date(now);
  const films = [];
  const ANNIVERSARIES = [10, 15, 20, 25, 30, 40, 50, 60, 70, 75, 80, 90, 100];
  for (const age of ANNIVERSARIES) {
    const year = today.getUTCFullYear() - age;
    const start = new Date(Date.UTC(year, today.getUTCMonth(), today.getUTCDate()));
    const end = new Date(start.getTime() + 6 * 86400000);
    const iso = (d) => d.toISOString().slice(0, 10);
    try {
      const data = await json(`${TMDB}/discover/movie?api_key=${key}&region=US`
        + `&primary_release_date.gte=${iso(start)}&primary_release_date.lte=${iso(end)}`
        + '&sort_by=vote_count.desc&vote_count.gte=500&page=1');
      films.push(...(data.results || []).slice(0, 6));
    } catch (error) {
      console.error(`Anniversary pool for ${year} failed:`, error.message);
    }
  }
  return films;
};

/**
 * Films in TMDB's weekly trending list that are NOT new.
 *
 * An old film back in circulation is having a moment for a reason we cannot
 * see from here — a re-release, a death, an awards run, a reference in
 * something new — and the effect is enough to justify a piece even when the
 * cause is invisible. The age filter is applied by featureCandidates, not
 * here; this just fetches the week's list.
 */
const trendingThisWeek = async (key) => {
  const data = await json(`${TMDB}/trending/movie/week?api_key=${key}&region=US`);
  return data.results || [];
};

/**
 * Poster and backdrop for one film, so the feature can carry a hat button
 * with the fields toHatMovie actually reads.
 */
const filmCard = async (key, id) => {
  const d = await json(`${TMDB}/movie/${id}?api_key=${key}`);
  return {
    id: d.id,
    title: d.title || '',
    poster_path: d.poster_path || null,
    backdrop_path: d.backdrop_path || null,
    release_date: d.release_date || '',
    overview: d.overview || '',
    vote_average: Number.isFinite(d.vote_average) ? d.vote_average : null
  };
};

/**
 * A person's TMDB record and their best-known directing (or writing) credit.
 *
 * Looked up by name because that is all the taste profile carries. A miss is
 * `null` rather than an error — one unfindable name must not cost the issue
 * its feature.
 */
const personWithSignatureFilm = async (key, name) => {
  try {
    const found = await json(`${TMDB}/search/person?api_key=${key}&query=${encodeURIComponent(name)}`);
    const hit = (found.results || [])[0];
    if (!hit?.id) return null;

    const [person, credits] = await Promise.all([
      json(`${TMDB}/person/${hit.id}?api_key=${key}`),
      json(`${TMDB}/person/${hit.id}/movie_credits?api_key=${key}`)
    ]);
    if (!person.birthday) return null;

    // Their signature film: the most-voted thing they DIRECTED, falling back
    // to writing, falling back to their most-voted credit of any kind. The
    // article is about the person; the film is what carries the hat button.
    const crew = credits.crew || [];
    const pick = (jobs) => crew
      .filter((c) => jobs.includes(c.job))
      .sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0))[0];
    const film = pick(['Director'])
      || pick(['Writer', 'Screenplay', 'Story'])
      || (credits.cast || []).sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0))[0];
    if (!film?.id) return null;

    return {
      id: person.id,
      name: person.name,
      birthday: person.birthday,
      deathday: person.deathday || null,
      knownFor: person.known_for_department || null,
      film: {
        id: film.id,
        title: film.title || '',
        release_date: film.release_date || '',
        vote_count: film.vote_count || 0,
        overview: film.overview || ''
      }
    };
  } catch {
    return null;
  }
};

/**
 * An older film sharing a title with one of this week's new releases —
 * usually the thing being remade.
 *
 * Title-and-year matching only, so it is a LEAD, not a fact. The brief says
 * as much and the model is told to drop it if the two are unrelated. The vote
 * floor keeps it to films somebody has actually heard of, which is most of
 * what stops a coincidence getting through.
 *
 * `minGap` is 8, not 12: measured against a real week, MOANA (2026) is ten
 * years after MOANA (2016) and a twelve-year minimum threw away the clearest
 * remake on the list.
 */
const olderNamesake = async (key, title, newYear, { minGap = 8, minVotes = 800 } = {}) => {
  try {
    const found = await json(`${TMDB}/search/movie?api_key=${key}&query=${encodeURIComponent(title)}`);
    const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const target = norm(title);
    const older = (found.results || [])
      .filter((m) => norm(m.title) === target)
      .filter((m) => (m.vote_count || 0) >= minVotes)
      .map((m) => ({ ...m, year: parseInt(String(m.release_date || '').slice(0, 4), 10) }))
      .filter((m) => Number.isFinite(m.year) && newYear - m.year >= minGap)
      .sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0));
    return older[0] || null;
  } catch {
    return null;
  }
};

// --- The magazine's pictures and its other stories (2026-11-20) --------------

/** A film's textless stills (newsletterMagazine.js pickStills chooses among them). */
const filmImages = async (key, id) => {
  try {
    return await json(`${TMDB}/movie/${id}/images?api_key=${key}&include_image_language=null`);
  } catch {
    return { backdrops: [] };
  }
};

/**
 * Pictures tagged with this person on TMDB (mostly posters; now and then a
 * still that really shows them). spotlightPicture decides what is usable.
 */
const personTaggedImages = async (key, id) => {
  try {
    const first = await json(`${TMDB}/person/${id}/tagged_images?api_key=${key}`);
    const results = first?.results || [];
    if ((first?.total_pages || 1) > 1) {
      const second = await json(`${TMDB}/person/${id}/tagged_images?api_key=${key}&page=2`).catch(() => null);
      results.push(...(second?.results || []));
    }
    return results;
  } catch {
    return [];
  }
};

/** A person's TMDB record by name: what the spotlight needs to pick and to write. */
const personByName = async (key, name) => {
  try {
    const found = await json(`${TMDB}/search/person?api_key=${key}&query=${encodeURIComponent(name)}`);
    const norm = (n) => String(n || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
    const hit = (found.results || []).find((p) => norm(p.name) === norm(name) && p.known_for_department === 'Acting')
      || (found.results || []).find((p) => norm(p.name) === norm(name));
    if (!hit?.id) return null;
    const person = await json(`${TMDB}/person/${hit.id}?api_key=${key}`);
    return {
      id: person.id,
      name: person.name,
      birthday: person.birthday || null,
      deathday: person.deathday || null,
      place_of_birth: person.place_of_birth || null,
      biography: person.biography || '',
      profile_path: person.profile_path || null
    };
  } catch {
    return null;
  }
};

const personCredits = async (key, id) => {
  try {
    return await json(`${TMDB}/person/${id}/movie_credits?api_key=${key}`);
  } catch {
    return { cast: [] };
  }
};

/**
 * A new film's TMDB record by title, for a box office chart row (Box Office
 * History doesn't bridge a film to TMDB until its run is archived). Exact
 * title only, released within a year of the weekend: a near miss would put
 * the wrong film's picture on the story.
 */
const tmdbByTitle = async (key, title, year) => {
  try {
    const found = await json(`${TMDB}/search/movie?api_key=${key}&query=${encodeURIComponent(title)}`);
    const norm = (t) => String(t || '').toLowerCase().replace(/^the /, '').replace(/[^a-z0-9]/g, '');
    return (found.results || [])
      .filter((m) => norm(m.title) === norm(title))
      .filter((m) => Math.abs((Number(String(m.release_date || '').slice(0, 4)) || 0) - year) <= 1)
      .sort((a, b) => (b.popularity || 0) - (a.popularity || 0))[0] || null;
  } catch {
    return null;
  }
};

// Box Office History, Matt's own archive (boxofficehistory.com, static JSON).
const BOX_OFFICE_API = 'https://boxofficehistory.com/api/v1';
const boxOffice = async (path) => {
  try {
    const res = await fetch(`${BOX_OFFICE_API}/${path}`, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
};

module.exports = {
  json,
  filmImages,
  personByName,
  personCredits,
  personTaggedImages,
  tmdbByTitle,
  boxOffice,
  discoverReleases,
  enrichCandidate,
  anniversaryPool,
  trendingThisWeek,
  filmCard,
  personWithSignatureFilm,
  olderNamesake
};
