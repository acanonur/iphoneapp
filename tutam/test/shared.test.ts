import { describe, expect, it } from 'vitest';
import { BLANK } from '../src/logic/recipeForm';
import { parseShared } from '../src/share/shared';

const NAME = '1766360000000-0B1C.json';

describe('parseShared', () => {
  it('reads what the share extension writes', () => {
    const file = {
      version: 1,
      url: 'https://example.com/soup',
      title: 'Soup',
      html: '<html></html>',
      createdAt: 1766360000123.5,
    };
    expect(parseShared(NAME, JSON.stringify(file))).toEqual({
      id: NAME,
      url: 'https://example.com/soup',
      title: 'Soup',
      html: '<html></html>',
      createdAt: 1766360000123.5,
    });
    expect(parseShared(NAME, '{"text":"200 g un 🍲\\n2 yumurta"}')).toEqual({
      id: NAME,
      text: '200 g un 🍲\n2 yumurta',
      createdAt: 1766360000000,
    });
  });

  it('gives back the form that was put off with it, unless that is broken', () => {
    const file = { url: 'https://example.com/soup', createdAt: 1, form: { ...BLANK, title: 'Çorba' } };
    expect(parseShared(NAME, JSON.stringify(file))?.form).toEqual(file.form);
    expect(parseShared(NAME, JSON.stringify({ ...file, form: { title: 'Çorba' } }))).toEqual({
      id: NAME,
      url: file.url,
      createdAt: 1,
    });
  });

  it('gives nothing for a broken file, or one without anything to read', () => {
    for (const content of [
      '',
      '{',
      'null',
      '7',
      '[]',
      '{}',
      '{"url":"","text":"  "}',
      '{"url":7}',
      '{"title":"Soup"}',
    ]) {
      expect(parseShared(NAME, content), content).toBeNull();
    }
  });
});
