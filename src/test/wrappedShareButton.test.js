import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';

vi.mock('@/utils/drawWrappedShare.js', () => ({
  drawWrappedShare: vi.fn(async () => new Blob(['png'], { type: 'image/png' }))
}));
vi.mock('@/assets/javascript/usageEvents.js', async (importOriginal) => ({
  ...(await importOriginal()),
  trackWhenOnline: vi.fn()
}));

import WrappedDeck from '@/components/WrappedDeck.vue';
import { drawWrappedShare } from '@/utils/drawWrappedShare.js';
import { trackWhenOnline } from '@/assets/javascript/usageEvents.js';

const cards = [
  { key: 'intro', kicker: 'One', headline: 'First' },
  { key: 'boxOffice', kicker: 'Two', headline: 'Second', final: true }
];

describe('Share on a Wrapped card', () => {
  let share;
  beforeEach(() => {
    vi.useFakeTimers();
    drawWrappedShare.mockClear();
    trackWhenOnline.mockClear();
    share = vi.fn(async () => {});
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    URL.createObjectURL = vi.fn(() => 'blob:card');
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => {
    vi.useRealTimers();
    delete navigator.share;
    delete navigator.canShare;
  });

  it('is a 40px button that does not turn the card', async () => {
    const wrapper = mount(WrappedDeck, { props: { cards, year: 2026 } });
    const button = wrapper.find('button.wrapped-share');
    expect(button.attributes('aria-label')).toBe('Share this card');
    await button.trigger('click');
    await flushPromises();
    expect(wrapper.find('.wrapped-headline').text()).toBe('First');
    wrapper.unmount();
  });

  it('builds the picture while the card is up and shares it as a file', async () => {
    const wrapper = mount(WrappedDeck, { props: { cards, year: 2026 } });
    vi.advanceTimersByTime(600);
    await flushPromises();
    expect(drawWrappedShare).toHaveBeenCalledTimes(1);
    expect(drawWrappedShare.mock.calls[0][1]).toEqual({ year: 2026, tone: 0 });

    await wrapper.find('button.wrapped-share').trigger('click');
    await flushPromises();
    expect(drawWrappedShare).toHaveBeenCalledTimes(1); // reused, not rebuilt
    expect(share).toHaveBeenCalledTimes(1);
    const file = share.mock.calls[0][0].files[0];
    expect(file.name).toBe('cinemaroll-2026-wrapped-intro.png');
    expect(trackWhenOnline).toHaveBeenCalledWith('wrapped-share-intro');
    wrapper.unmount();
  });

  it('shares the card on screen, not the one before', async () => {
    const wrapper = mount(WrappedDeck, { props: { cards, year: 2026 } });
    vi.advanceTimersByTime(600);
    await flushPromises();
    await wrapper.find('.wrapped-card').trigger('click', { clientX: 900 });
    await wrapper.find('button.wrapped-share').trigger('click');
    await flushPromises();
    expect(drawWrappedShare.mock.calls.at(-1)[0].key).toBe('boxOffice');
    expect(share.mock.calls[0][0].files[0].name).toBe('cinemaroll-2026-wrapped-boxoffice.png');
    expect(trackWhenOnline).toHaveBeenCalledWith('wrapped-share-box-office');
    wrapper.unmount();
  });

  it('shows the picture to press and hold when the phone refuses to share', async () => {
    share.mockRejectedValueOnce(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
    const wrapper = mount(WrappedDeck, { props: { cards, year: 2026 } });
    await wrapper.find('button.wrapped-share').trigger('click');
    await flushPromises();
    expect(wrapper.find('.wrapped-preview img').attributes('src')).toBe('blob:card');
    expect(wrapper.text()).toContain('Press and hold the picture to save it.');

    await wrapper.find('.wrapped-preview .wrapped-button.primary').trigger('click');
    await flushPromises();
    expect(share).toHaveBeenCalledTimes(2);
    expect(wrapper.find('.wrapped-preview').exists()).toBe(false);
    wrapper.unmount();
  });

  it('closing the share sheet is not a failure', async () => {
    share.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'AbortError' }));
    const wrapper = mount(WrappedDeck, { props: { cards, year: 2026 } });
    await wrapper.find('button.wrapped-share').trigger('click');
    await flushPromises();
    expect(wrapper.find('.wrapped-preview').exists()).toBe(false);
    wrapper.unmount();
  });

  it('says so when the picture cannot be made', async () => {
    drawWrappedShare.mockRejectedValueOnce(new Error('canvas unavailable'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wrapper = mount(WrappedDeck, { props: { cards, year: 2026 } });
    await wrapper.find('button.wrapped-share').trigger('click');
    await flushPromises();
    expect(wrapper.find('.wrapped-share-error').text()).toMatch(/Couldn't make the picture/);
    expect(share).not.toHaveBeenCalled();
    warn.mockRestore();
    wrapper.unmount();
  });
});
