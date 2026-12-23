// What a typed number means on Home's search: a year, a range or a decade.
//
// A typed year is BOTH a year and a title word (report, 2026-12-22: "27"
// found nothing while "dresses" found 27 Dresses). It used to be only a
// year, so "27" looked for films from 2027, and "1917", "2001", "1984",
// "42" and "21" never reached the films named for them. Year chips made
// here carry `titleNumber` (the digits as typed); FILTER_KINDS.year then
// also takes a film whose title holds that number as a whole word. Chips
// made by tapping a year (the year row, a film's page, Add Filter) carry
// none and stay years only.
//
// Two digits never mean a year in the future: "27" in 2026 is 1927, not
// 2027 (which has nothing in a library yet). Decades follow the same rule,
// so "30s" is the 1930s.

const centuryFor = (twoDigits, now) => {
  const currentYear = now.getFullYear();
  const currentCentury = Math.floor(currentYear / 100) * 100;
  return twoDigits <= currentYear % 100 ? currentCentury + twoDigits : currentCentury - 100 + twoDigits;
};

export function detectYearTypes (searchValue, now = new Date()) {
  const text = String(searchValue ?? '').trim();
  const latest = now.getFullYear() + 5;

  if (/^\d{4}$/.test(text)) {
    const year = parseInt(text, 10);
    if (year >= 1900 && year <= latest) {
      return { type: 'year', value: year.toString(), display: year.toString(), titleNumber: text };
    }
  }

  // Two digits ("95" -> 1995, "27" -> 1927).
  if (/^\d{2}$/.test(text)) {
    const fullYear = centuryFor(parseInt(text, 10), now);
    return { type: 'year', value: fullYear.toString(), display: fullYear.toString(), titleNumber: text };
  }

  // A range ("1990-1995").
  const rangeMatch = text.match(/^(\d{4})-(\d{4})$/);
  if (rangeMatch) {
    const startYear = parseInt(rangeMatch[1], 10);
    const endYear = parseInt(rangeMatch[2], 10);
    if (startYear >= 1900 && endYear <= latest && startYear <= endYear) {
      return { type: 'yearRange', value: { startYear, endYear }, display: `${startYear}-${endYear}` };
    }
  }

  // A decade ("90s", "1990s").
  const decadeMatch = text.match(/^(\d{2,4})s$/i);
  if (decadeMatch) {
    let decade = parseInt(decadeMatch[1], 10);
    if (decade < 100) decade = centuryFor(decade, now);
    decade = Math.floor(decade / 10) * 10;
    return { type: 'yearRange', value: { startYear: decade, endYear: decade + 9 }, display: `${decade}s` };
  }

  return null;
}
