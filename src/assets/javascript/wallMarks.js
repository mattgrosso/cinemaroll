// What a hole in Home's poster wall says (duoMosaic.js place, WallHole.vue).
// Report 2026-12-27: the film's own backdrop in the hole "just looks like some
// movies are listed twice … Try come up with something else." So a hole is a
// quiet landmark for the order the wall is in: the month and year of the
// viewing in date-watched order, the year in release order, the first letter
// in title order. Any other order has nothing to say, and its holes are the
// page's black. The wall prefers to put a hole where the landmark changes.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// A viewing's date is a timestamp (a string of digits) or a date string.
function dateOf (value) {
  if (value === null || value === undefined || value === '') return null;
  const date = /^\d+$/.test(String(value)) ? new Date(Number(value)) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * One label per film, for the sort Home is in, or null when that sort has
 * no landmarks. `getRating` is Home's mostRecentRating.
 */
export function wallMarks (results, sortValue, getRating) {
  if (!Array.isArray(results)) return null;
  if (sortValue === 'watched') {
    return results.map((result) => {
      const date = dateOf(getRating(result)?.date);
      return date ? `${MONTHS[date.getMonth()]} ${date.getFullYear()}` : '';
    });
  }
  if (sortValue === 'release') {
    return results.map((result) => {
      const year = String(result?.movie?.release_date || '').slice(0, 4);
      return /^\d{4}$/.test(year) ? year : '';
    });
  }
  if (sortValue === 'title') {
    return results.map((result) => {
      const first = String(result?.movie?.title || '').trim().charAt(0).toUpperCase();
      if (!first) return '';
      return /[A-Z]/.test(first) ? first : (/\d/.test(first) ? '#' : first);
    });
  }
  return null;
}
