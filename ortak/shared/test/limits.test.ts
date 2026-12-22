import { describe, expect, it } from 'vitest';
import { cutTo, textLimit, withinLimits } from '../src/limits.js';

describe('text that is too long', () => {
  it('is cut where it stops fitting, but never through a character', () => {
    expect(cutTo('short', 5)).toBe('short');
    expect(cutTo('longer', 5)).toBe('longe');
    expect(cutTo('abc😀', 4)).toBe('abc');
    expect(cutTo('abc😀', 5)).toBe('abc😀');
  });

  it('leaves everything else in a record as it is', () => {
    const row = { id: 'x'.repeat(100), title: 'x'.repeat(501), done: false, assigneeId: null, order: 3 };
    expect(withinLimits('tasks', row)).toEqual({ ...row, title: 'x'.repeat(500) });
    expect(row.title).toHaveLength(501);
  });

  it('does not make an address into another one', () => {
    const url = `https://example.com/${'x'.repeat(5000)}`;
    expect(withinLimits('links', { url })).toEqual({ url });
  });

  it('knows which fields it is about', () => {
    expect(textLimit('notes', 'title')).toBe(500);
    expect(textLimit('notes', 'pinned')).toBeUndefined();
  });
});
