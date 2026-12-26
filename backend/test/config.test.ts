import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

const HOSTED = { HOSTED: 'true', PUBLIC_BASE_URL: 'https://yaver.example.com' };
const TELNYX = { TELNYX_API_KEY: 'KEY_1', TELNYX_PUBLIC_KEY: 'pub' };
const TWILIO = { TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 'token' };
const CLAUDE = { ANTHROPIC_API_KEY: 'key' };

describe('who places the calls', () => {
  it('is, on a shared server, the company whose key is there', () => {
    expect(loadConfig(HOSTED).provider).toBe('mock');
    expect(loadConfig({ ...HOSTED, ...TELNYX }).provider).toBe('telnyx');
    expect(loadConfig({ ...HOSTED, ...TWILIO }).provider).toBe('twilio');
    // Half a key is none.
    expect(loadConfig({ ...HOSTED, TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: '-' }).provider).toBe('mock');
    expect(() => loadConfig({ ...HOSTED, ...TELNYX, ...TWILIO })).toThrow(/CALL_PROVIDER=telnyx/);
    expect(loadConfig({ ...HOSTED, ...TELNYX, ...TWILIO, CALL_PROVIDER: 'Twilio' }).provider).toBe('twilio');
  });

  it('is, on a server of one’s own, only whom the owner names', () => {
    expect(loadConfig({ ...TELNYX, ...CLAUDE }).provider).toBe('mock');
    expect(() => loadConfig({ CALL_PROVIDER: 'telnix' })).toThrow(/mock, retell, telnyx or twilio/);
    const own = { CALL_PROVIDER: 'telnyx', ...TELNYX };
    expect(() => loadConfig(own)).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => loadConfig({ ...own, ...CLAUDE })).toThrow(/PUBLIC_BASE_URL/);
    expect(() => loadConfig({ ...own, ...CLAUDE, PUBLIC_BASE_URL: 'http://192.168.1.2:8787' })).toThrow(/https/);
    expect(loadConfig({ ...own, ...CLAUDE, TUNNEL: 'true' }).telnyx).toMatchObject({ apiKey: 'KEY_1' });
    expect(() => loadConfig({ CALL_PROVIDER: 'telnyx', ...CLAUDE, TUNNEL: 'true' })).toThrow(/TELNYX_API_KEY/);
    expect(() => loadConfig({ CALL_PROVIDER: 'twilio', ...CLAUDE, TUNNEL: 'true' })).toThrow(/TWILIO_AUTH_TOKEN/);
  });

  it('reads the number to call from however it is written, and the voices', () => {
    const config = loadConfig({
      ...HOSTED,
      ...TELNYX,
      TELNYX_FROM_NUMBER: '+49 (30) 555-000',
      VOICE_DE: ' Azure.de-DE-KatjaNeural ',
      VOICE_TR: '-',
    });
    expect(config.telnyx).toMatchObject({
      fromNumber: '+4930555000',
      connectionId: '',
      voices: { de: 'Azure.de-DE-KatjaNeural', tr: undefined },
    });
  });
});

describe('where and when calls go', () => {
  it('is Germany by day only, for strangers’ real calls', () => {
    const real = loadConfig({ ...HOSTED, ...TELNYX });
    expect(real.allowedCountryPrefixes).toEqual(['+49']);
    expect(real.callingHours).toEqual({ from: 8, until: 21 });
    // Trying it out costs nothing, and at home the owner decides.
    expect(loadConfig(HOSTED).allowedCountryPrefixes).toEqual(['+49', '+90', '+44', '+1']);
    expect(loadConfig({}).allowedCountryPrefixes).toEqual(['+49', '+90', '+44', '+1']);
    expect(loadConfig({}).callingHours).toBeNull();
    expect(loadConfig({ ...HOSTED, ...TELNYX, ALLOWED_COUNTRY_PREFIXES: '+49, +43' }).allowedCountryPrefixes).toEqual(['+49', '+43']);
  });

  it.each([
    ['9-18', { from: 9, until: 18 }],
    [' 09:00 – 18:00 ', { from: 9, until: 18 }],
    ['8-24', { from: 8, until: 24 }],
    ['none', null],
    ['0-24', null],
  ])('reads the hours %s', (written, hours) => {
    expect(loadConfig({ CALLING_HOURS: written }).callingHours).toEqual(hours);
  });

  it.each(['21-8', '8', '8-25', '8:30-20', 'day'])('does not guess what %s could mean', (written) => {
    expect(() => loadConfig({ CALLING_HOURS: written })).toThrow(/CALLING_HOURS=8-21/);
  });

  it('takes complete numbers for the block list and for people who changed their mind', () => {
    const config = loadConfig({
      BLOCKED_NUMBER_PREFIXES: '+49 30 1234567, 0049 171',
      MAY_CALL_AGAIN: '+49 30 7654321',
      FORGET_NUMBERS: '+49 (0)30 7654322, 0049 30 7654323',
      TEST_NUMBERS: '0049 30 7654324',
    });
    expect(config.testNumbers).toEqual(['+49307654324']);
    expect(config.alwaysBlockedPrefixes[0]).toBe('+49301234567');
    expect(config.mayCallAgain).toEqual(['+49307654321']);
    expect(config.forgetNumbers).toEqual(['+49307654322', '+49307654323']);
    expect(config.idleEntries).toEqual([]);
  });

  it('reads them however they were written down', () => {
    const forget = (written: string) => {
      const { forgetNumbers, idleEntries } = loadConfig({ FORGET_NUMBERS: written });
      return idleEntries.length > 0 ? idleEntries : forgetNumbers;
    };
    // The 0 that is dialled at home only; Italy keeps it.
    expect(forget('+49 030 7654321, 0090 0212 7654321, +39 06 7654321')).toEqual(['+49307654321', '+902127654321', '+39067654321']);
    expect(forget('+49 30 7654321; +49 30 7654322\n+49 30 7654323')).toEqual(['+49307654321', '+49307654322', '+49307654323']);
    // Two with nothing between them are not one.
    for (const two of ['+49 30 7654321 +49 30 7654322', '49 30 7654321 49 30 7654322']) {
      expect(forget(two), two).toEqual([expect.stringMatching(/^FORGET_NUMBERS: a number there cannot be read.*with commas between/)]);
    }
    // A prefix does not grow to a whole country.
    expect(loadConfig({ BLOCKED_NUMBER_PREFIXES: '+490' }).alwaysBlockedPrefixes).toEqual(['+490']);
  });

  it('takes users and countries apart in the same way', () => {
    const users = '2e6421c4; 0F0F0F0F\n1a2b3c4d';
    const config = loadConfig({ ...HOSTED, BLOCKED_USERS: users, FORGET_USERS: users, ALLOWED_COUNTRY_PREFIXES: '+49;+90' });
    const read = ['2e6421c4', '0f0f0f0f', '1a2b3c4d'];
    expect(config.hosted).toMatchObject({ blockedUsers: read, forgetUsers: read });
    expect(config.allowedCountryPrefixes).toEqual(['+49', '+90']);
    expect(config.idleEntries).toEqual([]);
  });

  it('says of which entries nothing comes, instead of letting the owner believe in them', () => {
    const config = loadConfig({
      ...HOSTED,
      BLOCKED_NUMBER_PREFIXES: '+49 30 1234567, 0171 7654321',
      FORGET_NUMBERS: '030 7654322',
      TEST_NUMBERS: '-',
      BLOCKED_USERS: '2E6421C4, 2e6421c',
      FORGET_USERS: '0f0f0f0f',
    });
    // "0171" would match nothing, whatever stands in front of it.
    expect(config.alwaysBlockedPrefixes).toEqual(['+49301234567']);
    expect(config.forgetNumbers).toEqual([]);
    expect(config.hosted).toMatchObject({ blockedUsers: ['2e6421c4'], forgetUsers: ['0f0f0f0f'] });
    expect(config.idleEntries.map((entry) => entry.split(':')[0])).toEqual([
      'BLOCKED_NUMBER_PREFIXES',
      'FORGET_NUMBERS',
      'BLOCKED_USERS',
    ]);
    // They are read on a page that everybody can open.
    expect(config.idleEntries.join()).not.toMatch(/7654321|7654322|2e6421c\b/);
  });

  it.each([
    'BLOCKED_NUMBER_PREFIXES',
    'MAY_CALL_AGAIN',
    'FORGET_NUMBERS',
    'TEST_NUMBERS',
    'TELNYX_FROM_NUMBER',
    'TWILIO_FROM_NUMBER',
    'BLOCKED_USERS',
    'FORGET_USERS',
  ])('looks at what stands in %s', (name) => {
    expect(loadConfig({ [name]: '0171 1234567' }).idleEntries).toEqual([expect.stringMatching(new RegExp(`^${name}: `))]);
  });

  it('speaks of several numbers only where there can be several', () => {
    const advice = (name: string) => loadConfig({ [name]: '0171 1234567' }).idleEntries.join();
    expect(advice('FORGET_NUMBERS')).toContain('Several numbers');
    expect(advice('TELNYX_FROM_NUMBER')).not.toContain('Several');
  });

  it('takes countries with and without "+", and refuses a list that says nothing', () => {
    const countries = (written: string) => loadConfig({ ALLOWED_COUNTRY_PREFIXES: written }).allowedCountryPrefixes;
    expect(countries('49, 0090')).toEqual(['+49', '+90']);
    expect(countries('-')).toEqual(['+49', '+90', '+44', '+1']);
    for (const wrong of ['Germany', '+49, Türkiye', '030', ',']) {
      expect(() => countries(wrong), wrong).toThrow(/ALLOWED_COUNTRY_PREFIXES=\+49,\+90/);
    }
  });

  it('does without quotation marks around a value', () => {
    const config = loadConfig({
      ...HOSTED,
      ANTHROPIC_API_KEY: ' "sk-ant-x" ',
      TELNYX_API_KEY: '“KEY-1”',
      PUBLIC_BASE_URL: "'https://yaver.example.com'",
      HOSTING_COMPANY: '"Beispiel" GmbH',
    });
    expect(config.anthropicApiKey).toBe('sk-ant-x');
    expect(config.telnyx?.apiKey).toBe('KEY-1');
    expect(config.publicBaseUrl).toBe('https://yaver.example.com');
    // These belong to the name.
    expect(config.hosted?.hostingCompany).toBe('"Beispiel" GmbH');
  });

  it('does without what else came along when a key was copied', () => {
    const config = loadConfig({
      ...HOSTED,
      ANTHROPIC_API_KEY: '"sk-ant-api03-a_b-C\n',
      TELNYX_API_KEY: '\u200bKEY01_ab\u00a0',
      TELNYX_PUBLIC_KEY: 'aB+/9=\ufeff',
      TELNYX_CONNECTION_ID: '\u201c1234567890',
    });
    expect(config.anthropicApiKey).toBe('sk-ant-api03-a_b-C');
    expect(config.telnyx).toMatchObject({ apiKey: 'KEY01_ab', publicKey: 'aB+/9=', connectionId: '1234567890' });
    // And a dash is still none.
    expect(loadConfig({ ...HOSTED, ANTHROPIC_API_KEY: ' \u2013 ' }).anthropicApiKey).toBeNull();
    expect(loadConfig({ ...HOSTED, ANTHROPIC_API_KEY: '-\n' }).anthropicApiKey).toBeNull();
  });
});

describe('the limits of a server for everybody', () => {
  it('have values that are safe, and take a dash for "nothing to say"', () => {
    for (const env of [HOSTED, Object.fromEntries(
      ['USER_CALLS_PER_MONTH', 'TOTAL_MINUTES_PER_MONTH', 'MAX_CALLS_PER_DAY', 'MAX_CALL_MINUTES', 'CALLING_HOURS'].map((name) => [name, '-']),
    )]) {
      const config = loadConfig({ ...HOSTED, ...env });
      expect(config).toMatchObject({ maxCallsPerDay: 20, maxCallMinutes: 10, callingHours: { from: 8, until: 21 } });
      expect(config.hosted).toMatchObject({ callsPerUser: 10, lettersPerUser: 20, minutesPerMonth: 200, lettersPerMonth: 300 });
    }
    expect(loadConfig({ CALLING_HOURS: '-' }).callingHours).toBeNull();
  });

  it.each([
    ['TOTAL_MINUTES_PER_MONTH', '1.000'],
    ['TOTAL_MINUTES_PER_MONTH', '200 minutes'],
    ['MAX_CALLS_PER_DAY', '-5'],
    ['MAX_CALL_MINUTES', '2,5'],
    ['KEEP_DAYS', 'thirty'],
  ])('are not guessed: %s=%s', (name, value) => {
    expect(() => loadConfig({ ...HOSTED, [name]: value })).toThrow(new RegExp(`^${name}=.*cannot be read`));
  });

  it('let no single call take more than there is for the month', () => {
    expect(loadConfig({ ...HOSTED, TOTAL_MINUTES_PER_MONTH: '5' }).maxCallMinutes).toBe(5);
    expect(loadConfig({ ...HOSTED, TOTAL_MINUTES_PER_MONTH: '0' }).maxCallMinutes).toBe(10);
  });

  it('are read more kindly on a server of one’s own', () => {
    expect(loadConfig({ MAX_CALLS_PER_DAY: '0', MAX_CALL_MINUTES: '2.5' })).toMatchObject({
      maxCallsPerDay: 0,
      maxCallMinutes: 2.5,
    });
  });
});

describe('who is behind a server for everybody', () => {
  const PUBLISHER = {
    PUBLISHER_NAME: 'Erika Muster',
    PUBLISHER_ADDRESS: 'Musterweg 1, 12345 Berlin',
    PUBLISHER_EMAIL: 'post@example.com',
  };

  it('is said completely or not at all', () => {
    expect(loadConfig({ ...HOSTED, ...PUBLISHER }).hosted?.publisher).toEqual({
      name: 'Erika Muster',
      address: 'Musterweg 1, 12345 Berlin',
      email: 'post@example.com',
      more: [],
      privacyOfficer: null,
    });
    for (const missing of Object.keys(PUBLISHER)) {
      expect(loadConfig({ ...HOSTED, ...PUBLISHER, [missing]: '' }).hosted?.publisher).toBeNull();
    }
  });

  it('can say more', () => {
    const { hosted } = loadConfig({
      ...HOSTED,
      ...PUBLISHER,
      PUBLISHER_MORE: 'Phone: +49 30 1234 | VAT ID: DE123 |',
      PRIVACY_OFFICER: 'Kanzlei Beispiel, dsb@example.com',
      HOSTING_COMPANY: 'Beispiel GmbH, Berlin',
      KEEP_DAYS: '14',
    });
    expect(hosted?.publisher).toMatchObject({
      more: ['Phone: +49 30 1234', 'VAT ID: DE123'],
      privacyOfficer: 'Kanzlei Beispiel, dsb@example.com',
    });
    expect(hosted).toMatchObject({ hostingCompany: 'Beispiel GmbH, Berlin', keepDays: 14 });
    expect(loadConfig(HOSTED).hosted?.keepDays).toBe(30);
  });

  it('says how long the hosting company keeps the log only where that is known', () => {
    expect(loadConfig(HOSTED).hosted?.logDays).toBeNull();
    expect(loadConfig({ ...HOSTED, LOG_DAYS: '7' }).hosted?.logDays).toBe(7);
    expect(loadConfig({ ...HOSTED, LOG_DAYS: '0' }).hosted?.logDays).toBeNull();
    const sliplane = { ...HOSTED, SLIPLANE_DOMAIN: 'yaver.sliplane.app' };
    expect(loadConfig(sliplane).hosted?.logDays).toBe(14);
    expect(loadConfig({ ...sliplane, LOG_DAYS: '30' }).hosted?.logDays).toBe(30);
  });
});

describe('a hosting service that knows the address', () => {
  it('Sliplane: tells it, and vouches for who is asking', () => {
    const config = loadConfig({ HOSTED: 'true', SLIPLANE_DOMAIN: 'yaver-ab12.sliplane.app' });
    expect(config.publicBaseUrl).toBe('https://yaver-ab12.sliplane.app');
    expect(config.hosted?.addressHeader).toBe('x-forwarded-for');
    // A domain of one's own goes first.
    expect(
      loadConfig({ ...HOSTED, SLIPLANE_DOMAIN: 'yaver-ab12.sliplane.app' }).publicBaseUrl,
    ).toBe('https://yaver.example.com');
    expect(loadConfig({ SLIPLANE_DOMAIN: 'yaver-ab12.sliplane.app' }).publicBaseUrl).toBeNull();
  });
});
