// What a stickiness score did to the film's score, in words, told only AFTER
// the score is locked in (report 2026-12-26: "You just choose the stickiness
// score purely for its stickiness ... It gets locked in and then [it] should
// say, oh, that increased your score a little bit or that decreased your
// score a little bit"). Never numbers: no score, no stars, no rank.
//
// `before` and `after` are calculatedTotal (four decimals). A change that
// leaves the displayed two decimals alone is "didn't move".

const SAME = 0.005;
const LITTLE = 0.1;
const SOME = 0.3;

export function stickinessVerdict (before, after) {
  if (before == null || after == null || Number.isNaN(before) || Number.isNaN(after)) return null;
  const change = after - before;
  const size = Math.abs(change);
  if (size < SAME) return { direction: 'same', text: "That didn't move its score." };
  const up = change > 0;
  let text;
  if (size < LITTLE) text = up ? 'That nudged its score up a little.' : 'That nudged its score down a little.';
  else if (size < SOME) text = up ? 'That raised its score a bit.' : 'That lowered its score a bit.';
  else text = up ? 'That gave its score a real lift.' : 'That pulled its score down a fair way.';
  return { direction: up ? 'up' : 'down', text };
}
