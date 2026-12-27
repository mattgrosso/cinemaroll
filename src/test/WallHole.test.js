import { describe, it, expect, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineComponent, h } from 'vue';
import WallHole from '../components/WallHole.vue';

// Report 2026-12-26: a big poster that doesn't fit where it comes up moves on
// to where it does. The hole just before it was its score, title and year;
// Matt, the same evening: "It looks dumb. We need to try something else."
// Now it is the film's own backdrop, darkened, no words, and a tap opens it.
describe('a hole in the poster wall', () => {
  const hole = (extra) => ({ row: 1, col: 3, rows: 1, cols: 2, film: 2, caption: true, ...extra });

  it('a caption is the film\'s backdrop, with no words, where the hole is', () => {
    const li = mount(WallHole, { props: { hole: hole(), backdrop: '/abc.jpg' } }).find('li');
    expect(li.classes()).toEqual(expect.arrayContaining(['wall-hole', 'wall-caption']));
    expect(li.find('img.wall-caption-backdrop').attributes('src')).toBe('https://image.tmdb.org/t/p/w780/abc.jpg');
    expect(li.text()).toBe('');
    expect(li.attributes('style')).toContain('grid-column: 3 / span 2');
    expect(li.attributes('style')).toContain('grid-row: 1 / span 1');
  });

  it('a caption with no backdrop, and any other hole, has no picture', () => {
    expect(mount(WallHole, { props: { hole: hole() } }).find('img').exists()).toBe(false);
    const plain = mount(WallHole, { props: { hole: hole({ caption: false }), backdrop: '/abc.jpg' } }).find('li');
    expect(plain.find('img').exists()).toBe(false);
    expect(plain.classes()).not.toContain('wall-caption');
  });

  it('a tap on the caption is a tap on its film\'s poster, just after it', async () => {
    const open = vi.fn();
    const Wall = defineComponent({
      render: () => h('ul', [
        h(WallHole, { hole: hole(), backdrop: '/abc.jpg' }),
        h('li', { class: 'grid-layout-media-result', onClick: open })
      ])
    });
    const wrapper = mount(Wall, { attachTo: document.body });
    await wrapper.find('li.wall-caption').trigger('click');
    expect(open).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it('Home draws each film\'s holes just before it, on both walls, with its backdrop', () => {
    const home = readFileSync(resolve(__dirname, '../components/Home.vue'), 'utf8');
    expect(home.match(/<WallHole\s+v-for="hole in duoHolesBefore\(/g)).toHaveLength(2);
    expect(home.match(/:backdrop="result\.customBackdropPath \|\| result\.movie\.backdrop_path/g)).toHaveLength(2);
    const scss = readFileSync(resolve(__dirname, '../assets/scss/duo.scss'), 'utf8');
    // Plain holes are the page's black: the stripes are gone.
    expect(scss).toMatch(/html\.duo \.home ul\.grid-layout\.duo-mosaic > li\.wall-hole \{\s*background: transparent;/);
    expect(scss).not.toMatch(/repeating-linear-gradient\(135deg, #1a1d20/);
  });
});
