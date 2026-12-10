// A colour for the iPhone Duo's own column, taken from the banner photo in
// the header. Folded, the page sits beside that column and the column was
// "just so bland … maybe we could make that edge pick a color from the
// banner image … that would tie it together" (Matt, 2026-12-10).
//
// The colour is the photo's main colour: its colourful pixels are sorted
// into twelve hue families, the heaviest family wins, and that family's
// pixels are averaged. (Averaging every pixel turned a blue sky over orange
// desert into mud.) It is then held to a dark-to-middle tone so the clock
// and Wi-Fi marks stay readable on it and it never out-shouts the page.

const FAMILIES = 12;

export function colourFromPixels (data) {
  const families = Array.from({ length: FAMILIES }, () => ({ r: 0, g: 0, b: 0, weight: 0 }));
  const all = { r: 0, g: 0, b: 0, count: 0 };
  for (let i = 0; i + 3 < data.length; i += 4) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    all.r += r; all.g += g; all.b += b; all.count++;
    const [h, s, l] = toHsl(r, g, b);
    // Greys, near-blacks and blown highlights have no say in the hue.
    if (s < 0.2 || l < 0.1 || l > 0.92) continue;
    const family = families[Math.min(FAMILIES - 1, Math.floor(h * FAMILIES))];
    family.r += r * s; family.g += g * s; family.b += b * s; family.weight += s;
  }
  if (!all.count) return null;
  const main = families.reduce((best, family) => (family.weight > best.weight ? family : best));
  // Too little colour to call (a black-and-white photo): an honest grey.
  const coloured = main.weight > all.count * 0.01;
  const [h, s, l] = coloured
    ? toHsl(main.r / main.weight, main.g / main.weight, main.b / main.weight)
    : toHsl(all.r / all.count, all.g / all.count, all.b / all.count);
  const saturation = coloured ? Math.min(0.7, Math.max(s, 0.4)) : Math.min(s, 0.05);
  const [R, G, B] = fromHsl(h, saturation, Math.min(0.36, Math.max(0.2, l)));
  return `rgb(${R}, ${G}, ${B})`;
}

function toHsl (r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b); const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function fromHsl (h, s, l) {
  const hue = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue(p, q, h + 1 / 3), hue(p, q, h), hue(p, q, h - 1 / 3)].map((v) => Math.round(v * 255));
}

// The smallest copy of a TMDB photo, asked for in a way that may be read
// into a canvas (?canvas=1 misses the service worker's opaque image cache;
// see LibraryPoster). Anything else (a game's own banner) is used as it is.
export function sampleUrl (url) {
  if (!url) return null;
  const tmdb = url.match(/^(https:\/\/image\.tmdb\.org\/t\/p\/)[^/]+(\/[^?]+)/);
  return tmdb ? `${tmdb[1]}w300${tmdb[2]}?canvas=1` : url;
}

const known = new Map();

// Resolves to an "rgb(…)" string, or null when the photo can't be read.
export function bannerColour (url) {
  const src = sampleUrl(url);
  if (!src) return Promise.resolve(null);
  if (known.has(src)) return Promise.resolve(known.get(src));
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onerror = () => resolve(null);
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 32; canvas.height = 18;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0, 32, 18);
        const colour = colourFromPixels(ctx.getImageData(0, 0, 32, 18).data);
        known.set(src, colour);
        resolve(colour);
      } catch {
        resolve(null);
      }
    };
    image.src = src;
  });
}
