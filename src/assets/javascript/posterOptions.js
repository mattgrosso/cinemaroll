// The movie page's "Choose Alternate Poster" list (report, 2026-11-28: the
// original "Raiders" poster was never offered for Raiders of the Lost Ark).
// It used to show only the six most-voted posters, so most of a popular
// film's posters (Raiders has 232 on TMDB) could never be picked. Now every
// poster is offered: the reader's language and text-free posters first, most
// voted first, then everything else, also most voted first.

export const POSTER_FIRST_PAGE = 6;
export const POSTER_PAGE_STEP = 18;

// "en-US" -> "en". TMDB tags a poster's text with an ISO 639-1 language.
export function userLanguageFrom (browserLang) {
  const lang = String(browserLang || 'en').split('-')[0].toLowerCase();
  return lang || 'en';
}

function isNoText (poster) {
  const lang = poster?.iso_639_1;
  return lang === null || lang === undefined || lang === 'null' || lang === 'xx';
}

export function orderPosterOptions (posters, language = 'en') {
  const list = (Array.isArray(posters) ? posters : []).filter(p => p?.file_path);
  const seen = new Set();
  const unique = list.filter(p => (seen.has(p.file_path) ? false : seen.add(p.file_path)));
  const byVotes = (a, b) => (b.vote_count || 0) - (a.vote_count || 0) ||
    (b.vote_average || 0) - (a.vote_average || 0);
  const preferred = unique.filter(p => p.iso_639_1 === language || isNoText(p)).sort(byVotes);
  const rest = unique.filter(p => !(p.iso_639_1 === language || isNoText(p))).sort(byVotes);
  return [...preferred, ...rest];
}
