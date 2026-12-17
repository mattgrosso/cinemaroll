import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import CountPill, { countPillLabel } from '@/components/CountPill.vue';

// The one count style (report 2026-12-17: "standardize where the number goes").
describe('CountPill', () => {
  it('draws the number', () => {
    const w = mount(CountPill, { props: { count: 52 } });
    expect(w.find('.count-pill').text()).toBe('52');
    expect(w.find('.count-pill-dot').exists()).toBe(false);
  });

  it('draws nothing for zero', () => {
    expect(mount(CountPill, { props: { count: 0 } }).find('.count-pill').exists()).toBe(false);
  });

  it('draws a dot when there is something new but no number', () => {
    const w = mount(CountPill, { props: { count: true } });
    expect(w.find('.count-pill.count-pill-dot').exists()).toBe(true);
    expect(w.text()).toBe('');
  });

  it('caps long numbers', () => {
    expect(countPillLabel(7)).toBe('7');
    expect(countPillLabel(140)).toBe('99+');
  });
});
