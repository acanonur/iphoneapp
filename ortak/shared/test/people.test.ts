import { describe, expect, it } from 'vitest';
import { initials, sameName } from '../src/people.js';

describe('sameName', () => {
  it('takes no notice of capitals, accents and spaces', () => {
    expect(sameName('Zoë', ' zoe ')).toBe(true);
    expect(sameName('Çağrı', 'CAGRI')).toBe(true);
    expect(sameName('Zoe\u0308', 'Zoë')).toBe(true);
    expect(sameName('Mia  Groß', 'mia gross')).toBe(true);
  });

  it('keeps everybody else apart', () => {
    expect(sameName('Ada', 'Adam')).toBe(false);
    expect(sameName('Ada', 'Ada L')).toBe(false);
    expect(sameName('👩🏽', '👩🏻')).toBe(false);
  });

  it('does not take two people for one because neither has a name', () => {
    expect(sameName('', '')).toBe(false);
    expect(sameName(' ', '')).toBe(false);
  });
});

describe('initials', () => {
  it('are two letters', () => {
    expect(initials('Ada')).toBe('AD');
    expect(initials('ada lovelace')).toBe('AL');
    expect(initials('Ada King Lovelace')).toBe('AK');
    expect(initials('  Özlem ')).toBe('ÖZ');
    expect(initials('X')).toBe('X');
  });

  it('are left out where there is no name', () => {
    expect(initials('')).toBe('');
    expect(initials('   ')).toBe('');
  });

  it('never have half a character in them', () => {
    expect(initials('👩🏽 Ada')).toBe('👩🏽A');
    expect(initials('Ada 👩🏽')).toBe('A👩🏽');
    expect(initials('👩🏽Ada')).toBe('👩🏽A');
    expect(initials('👩‍👩‍👧 Mia')).toBe('👩‍👩‍👧M');
    expect(initials('👩🏽‍🚀 Mia')).toBe('👩🏽‍🚀M');
    expect(initials('🇹🇷 Cem')).toBe('🇹🇷C');
    expect(initials('🇹🇷🇩🇪')).toBe('🇹🇷🇩🇪');
    expect(initials('🏴󠁧󠁢󠁳󠁣󠁴󠁿 Mia')).toBe('🏴󠁧󠁢󠁳󠁣󠁴󠁿M');
    expect(initials('🏳️‍🌈 Ben')).toBe('🏳️‍🌈B');
    expect(initials('❤️Ben')).toBe('❤️B');
    expect(initials('e\u0301lodie')).toBe('E\u0301L');
    expect(initials('नितिन')).toBe('निति');
  });
});
