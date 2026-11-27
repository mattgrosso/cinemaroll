import { describe, it, expect, afterEach } from 'vitest';
import { mount } from '@vue/test-utils';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import InsetBrowserModal from '@/components/InsetBrowserModal.vue';

// Bug report 2026-11-27 (iPhone): the Wikipedia pop-up's X was hidden under
// the bug button. The pop-up sat at z-index 5; the top-right bug button is
// 990. jsdom loads no scoped CSS, so the stacking is read from the source.
const read = (file) => readFileSync(resolve(process.cwd(), file), 'utf8');
const stripComments = (src) => src.slice(src.indexOf('<style')).replace(/\/\*[\s\S]*?\*\//g, '');

describe('InsetBrowserModal (the Wikipedia pop-up)', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  it('sits above the bug button', () => {
    const modalZ = Number(stripComments(read('src/components/InsetBrowserModal.vue'))
      .match(/\.insetBrowserModal\s*\{[^}]*?z-index:\s*(\d+)/)[1]);
    const bugZ = Number(stripComments(read('src/components/BugReportButton.vue'))
      .match(/\.bug-report-trigger\s*\{[^}]*z-index:\s*(\d+)/)[1]);
    expect(modalZ).toBeGreaterThan(bugZ);
  });

  it('has a 40px close button with a pressed state, not a hover one', () => {
    const css = stripComments(read('src/components/InsetBrowserModal.vue'));
    const close = css.match(/\.close\s*\{([^}]*)/)[1];
    expect(close).toMatch(/height:\s*40px/);
    expect(close).toMatch(/width:\s*40px/);
    expect(css).toMatch(/&:active/);
    expect(css).not.toMatch(/:hover/);
  });

  it('renders at the page root and closes from the X', async () => {
    const wrapper = mount(InsetBrowserModal, {
      props: { show: true, url: 'https://en.m.wikipedia.org/' },
      attachTo: document.body,
    });
    const overlay = document.querySelector('.insetBrowserModal');
    expect(overlay).not.toBeNull();
    expect(overlay.parentElement).toBe(document.body);
    overlay.querySelector('.close').click();
    expect(wrapper.emitted('close')).toHaveLength(1);
    wrapper.unmount();
  });
});
