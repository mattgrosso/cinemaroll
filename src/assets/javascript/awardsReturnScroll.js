// Where the page should stand when you come back from an awards category
// (report 2026-12-17: "whatever category I'm returning from should be at the
// top of the page"). Opening a category scrolls to the top; coming back used
// to leave the page as deep as the nominees grid had been scrolled.
//
// Pure, so it can be tested without layout. Inputs are measured by the caller:
//   rowTop      the category row's getBoundingClientRect().top (or null if gone)
//   scrollY     the page's scroll now
//   pinnedBottom how far down the screen anything pinned at the top reaches
//   fallback    where the list stood before the category was opened
//   maxScroll   the most the page can scroll
export const RETURN_GAP = 8;

export function awardsReturnScrollTop ({ rowTop, scrollY, pinnedBottom = 0, fallback = 0, maxScroll = Infinity }) {
  const wanted = Number.isFinite(rowTop)
    ? scrollY + rowTop - pinnedBottom - RETURN_GAP
    : fallback;
  return Math.max(0, Math.min(Math.round(wanted), Math.max(0, maxScroll)));
}
