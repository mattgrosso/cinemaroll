// Draws one Wrapped card to a PNG (see wrappedShare.js for the layout and
// the why). Kept apart from the deck so its tests can stand this in: jsdom
// has no canvas.
import { layoutWrappedShare, font } from '../assets/javascript/wrappedShare.js';

const IMAGE_TIMEOUT_MS = 8000;

// ?canvas=1 misses the service worker's poster cache on purpose: that cache
// holds OPAQUE responses from plain <img> loads, and an opaque response to a
// crossOrigin request fails (LibraryPoster.vue learned this first). TMDB sends
// real CORS headers, so the canvas stays exportable.
function loadImage (url) {
  return new Promise((resolve) => {
    const image = new Image();
    const timer = setTimeout(() => resolve(null), IMAGE_TIMEOUT_MS);
    image.crossOrigin = 'anonymous';
    image.onload = () => { clearTimeout(timer); resolve(image); };
    image.onerror = () => { clearTimeout(timer); resolve(null); };
    image.src = url;
  });
}

const tmdb = (size, path) => `https://image.tmdb.org/t/p/${size}${path}?canvas=1`;

function roundedRect (ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Draw `image` to fill the box, cropping the overflow (object-fit: cover).
function drawCover (ctx, image, x, y, w, h) {
  const scale = Math.max(w / image.width, h / image.height);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(image, (image.width - sw) / 2, (image.height - sh) / 2, sw, sh, x, y, w, h);
}

function shadowed (ctx, pathFn) {
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
  ctx.shadowBlur = 48;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = '#1a1a1a';
  pathFn();
  ctx.fill();
  ctx.restore();
}

// CSS linear-gradient(160deg, ...) on a w × h box, as a canvas gradient.
function cssGradient (ctx, w, h, degrees, stops) {
  const angle = (degrees * Math.PI) / 180;
  const dx = Math.sin(angle);
  const dy = -Math.cos(angle);
  const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  const gradient = ctx.createLinearGradient(w / 2 - dx * half, h / 2 - dy * half, w / 2 + dx * half, h / 2 + dy * half);
  gradient.addColorStop(0, stops[0]);
  gradient.addColorStop(0.6, stops[1]);
  gradient.addColorStop(1, stops[2]);
  return gradient;
}

export async function drawWrappedShare (card, { year, tone = 0 } = {}) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas unavailable');

  // Load the faces before measuring, or the wrap is worked out in a fallback.
  if (typeof document !== 'undefined' && document.fonts?.load) {
    await Promise.all([font(400, 44), font(700, 64), font(800, 190)].map((spec) => document.fonts.load(spec).catch(() => null)));
  }
  const measure = (text, spec) => {
    ctx.font = spec;
    return ctx.measureText(text).width;
  };
  const layout = layoutWrappedShare(card, { year, tone, measure });
  canvas.width = layout.width;
  canvas.height = layout.height;

  const images = await Promise.all(layout.ops.map((op) => {
    if (op.type === 'photo') return loadImage(tmdb('h632', op.path));
    if (op.type === 'poster' && op.path) return loadImage(tmdb(op.width > 320 ? 'w500' : 'w342', op.path));
    return null;
  }));

  ctx.fillStyle = cssGradient(ctx, layout.width, layout.height, 160, layout.tone);
  ctx.fillRect(0, 0, layout.width, layout.height);
  ctx.textBaseline = 'top';

  layout.ops.forEach((op, index) => {
    const image = images[index];
    if (op.type === 'text') {
      ctx.font = op.font;
      ctx.fillStyle = op.color;
      ctx.textAlign = op.align;
      ctx.fillText(op.text, op.x, op.y);
    } else if (op.type === 'photo') {
      const r = op.size / 2;
      const circle = () => { ctx.beginPath(); ctx.arc(op.x + r, op.y + r, r, 0, Math.PI * 2); };
      shadowed(ctx, circle);
      if (image) {
        ctx.save();
        circle();
        ctx.clip();
        drawCover(ctx, image, op.x, op.y, op.size, op.size);
        ctx.restore();
      }
    } else if (op.type === 'poster') {
      const box = () => roundedRect(ctx, op.x, op.y, op.width, op.height, 20);
      shadowed(ctx, box);
      ctx.save();
      box();
      ctx.clip();
      if (image) {
        drawCover(ctx, image, op.x, op.y, op.width, op.height);
      } else {
        ctx.fillStyle = '#2b2b2b';
        ctx.fillRect(op.x, op.y, op.width, op.height);
        ctx.font = font(700, 34);
        ctx.fillStyle = '#dddddd';
        ctx.textAlign = 'center';
        ctx.fillText(op.title, op.x + op.width / 2, op.y + op.height / 2 - 17, op.width - 32);
      }
      ctx.restore();
    }
  });

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('could not export the card');
  return blob;
}
