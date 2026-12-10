// On an open iPhone Duo a film's poster is the left page and the details are
// the right page, which scrolls by itself. A finger on the POSTER should
// scroll the details too, and must not drag the whole screen into iOS's
// rubber-band bounce (Matt, 2026-12-09: "no matter where I scroll, on my
// thumb on the poster or on the content on the right, I want the content on
// the right to scroll smoothly").
//
// So the poster's touches are taken over: the details follow the finger, the
// screen never gets the gesture, and lifting the finger lets the details
// coast to a stop the way a scroll does.

const FRAME_MS = 16;
const FRICTION = 0.95;   // speed kept per frame while coasting
const STOP_BELOW = 0.4;  // points per frame
const TAP_SLOP = 8;       // points a finger may wander and still be a tap

export function createPosterScroll (getPage, { now = () => performance.now(), raf = (fn) => requestAnimationFrame(fn), caf = (id) => cancelAnimationFrame(id) } = {}) {
  let touch = null;
  let coasting = null;

  const stop = () => {
    if (coasting !== null) caf(coasting);
    coasting = null;
  };

  return {
    start (event) {
      stop();
      const point = event.touches && event.touches[0];
      touch = point ? { y: point.clientY, at: now(), speed: 0, dragging: false, from: point.clientY } : null;
    },
    move (event) {
      const point = event.touches && event.touches[0];
      if (!touch || !point) return;
      // Until the finger has really moved, this may be a tap (the back link
      // sits on the poster): leave it alone, or iOS never sends the click.
      if (!touch.dragging && Math.abs(touch.from - point.clientY) < TAP_SLOP) return;
      const page = getPage();
      const travelled = touch.y - point.clientY;
      const time = now();
      if (page) page.scrollTop += travelled;
      // Points per frame, smoothed so one jittery sample doesn't set the coast.
      const speed = travelled / Math.max(1, time - touch.at) * FRAME_MS;
      touch = { ...touch, y: point.clientY, at: time, speed: touch.speed * 0.4 + speed * 0.6, dragging: true };
      // Keep the gesture from the screen: no bounce, nothing else moves.
      if (event.cancelable) event.preventDefault();
    },
    end () {
      const last = touch;
      touch = null;
      const page = getPage();
      // A finger that rested before lifting doesn't fling.
      if (!last || !last.dragging || !page || now() - last.at > 80) return;
      let speed = last.speed;
      const step = () => {
        if (Math.abs(speed) < STOP_BELOW) { coasting = null; return; }
        page.scrollTop += speed;
        speed *= FRICTION;
        coasting = raf(step);
      };
      step();
    },
    stop
  };
}
