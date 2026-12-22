import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeSingleByte, singleByte } from '../src/import/charset';

const fetch = vi.fn();
vi.mock('expo/fetch', () => ({ fetch }));
const { loadPage } = await import('../src/import/http');

interface Answer {
  status?: number;
  location?: string;
  type?: string;
  length?: number;
  body?: string | Uint8Array;
}
const answer = ({ status = 200, location, type = 'text/html; charset=utf-8', length, body = 'page' }: Answer) => ({
  status,
  url: '',
  headers: new Headers({
    'content-type': type,
    ...(location ? { location } : {}),
    ...(length ? { 'content-length': String(length) } : {}),
  }),
  text: async () => (typeof body === 'string' ? body : new TextDecoder().decode(body)),
  arrayBuffer: async () => (typeof body === 'string' ? new TextEncoder().encode(body) : body).buffer,
});

beforeEach(() => void fetch.mockReset());
afterEach(() => void vi.useRealTimers());

describe('loadPage', () => {
  it('asks in the reader’s language, without cookies, and never unencrypted', async () => {
    fetch.mockResolvedValue(answer({}));
    expect(await loadPage('http://example.com/soup', 'tr')).toEqual({
      url: 'https://example.com/soup',
      status: 200,
      text: 'page',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]![0]).toBe('https://example.com/soup');
    expect(fetch.mock.calls[0]![1]).toMatchObject({
      redirect: 'manual',
      credentials: 'omit',
      headers: { 'Accept-Language': 'tr' },
    });
  });

  it('follows redirects itself, also relative and unencrypted ones, with the same language', async () => {
    fetch
      .mockResolvedValueOnce(answer({ status: 301, location: 'http://example.com/a' }))
      .mockResolvedValueOnce(answer({ status: 302, location: '/b?x=1' }))
      .mockResolvedValueOnce(answer({ status: 404, body: 'gone' }));
    expect(await loadPage('https://short.example/x', 'de')).toEqual({
      url: 'https://example.com/b?x=1',
      status: 404,
      text: 'gone',
    });
    expect(fetch.mock.calls.map((call) => call[0])).toEqual([
      'https://short.example/x',
      'https://example.com/a',
      'https://example.com/b?x=1',
    ]);
    expect(fetch.mock.calls[2]![1].headers).toEqual({ 'Accept-Language': 'de' });
  });

  it('takes a site that sends it in circles for one that lets nobody in', async () => {
    fetch.mockResolvedValue(answer({ status: 302, location: 'https://example.com/again' }));
    expect(await loadPage('https://example.com/', 'en')).toEqual({
      url: 'https://example.com/',
      status: 403,
      text: '',
    });
    expect(fetch.mock.calls.length).toBeLessThan(15);
  });

  it('can end the way at an address without loading what is there', async () => {
    fetch.mockResolvedValue(answer({ status: 302, location: 'https://example.com/post/7' }));
    expect(await loadPage('https://example.com/share/x', 'en', (url) => url.includes('/post/'))).toEqual({
      url: 'https://example.com/post/7',
      status: 200,
      text: '',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('tries a broken connection twice, not more', async () => {
    fetch.mockRejectedValueOnce(new Error('The network connection was lost.')).mockResolvedValueOnce(answer({}));
    expect((await loadPage('https://example.com/', 'en')).text).toBe('page');
    fetch.mockReset().mockRejectedValue(new Error('offline'));
    await expect(loadPage('https://example.com/', 'en')).rejects.toThrow('offline');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('stops waiting after a while, also when a page breaks off in the middle', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    fetch.mockImplementation(async (_: string, init: { signal: AbortSignal }) => {
      signal = init.signal;
      return { ...answer({}), text: () => new Promise(() => undefined) };
    });
    const page = expect(loadPage('https://example.com/', 'en')).rejects.toThrow('No answer');
    await vi.advanceTimersByTimeAsync(21_000);
    await page;
    expect(signal?.aborted).toBe(true);
  });

  it('leaves pictures, videos and giants alone, and does not let them arrive', async () => {
    fetch.mockResolvedValueOnce(answer({ type: 'video/mp4' }));
    expect((await loadPage('https://example.com/a.mp4', 'en')).text).toBe('');
    fetch.mockResolvedValueOnce(answer({ length: 90_000_000 }));
    expect((await loadPage('https://example.com/a', 'en')).text).toBe('');
    for (const [, init] of fetch.mock.calls) expect(init.signal.aborted).toBe(true);
  });

  it('reads old pages in their own alphabet', async () => {
    const bytes = new Uint8Array([0xde, 0x65, 0x6b, 0x65, 0x72, 0x20, 0x96, 0x20, 0xfd, 0xf0, 0xfe, 0xdd, 0xfc]);
    fetch.mockResolvedValueOnce(answer({ type: 'text/html; charset=windows-1254', body: bytes }));
    expect((await loadPage('https://example.com/', 'tr')).text).toBe('Şeker – ığşİü');
  });

  it('finds the alphabet in the page when the site does not name it', async () => {
    const head = '<meta http-equiv="Content-Type" content="text/html; charset=iso-8859-9"><p>';
    const old = new Uint8Array([...new TextEncoder().encode(head), 0xde, 0xfd, 0xf0]);
    fetch.mockResolvedValueOnce(answer({ type: 'text/html', body: old }));
    expect((await loadPage('https://example.com/', 'tr')).text).toBe(`${head}Şığ`);
    fetch.mockResolvedValueOnce(answer({ type: 'text/html', body: '<meta charset="utf-8"><p>Şığ' }));
    expect((await loadPage('https://example.com/', 'tr')).text).toContain('Şığ');
    fetch.mockResolvedValueOnce(answer({ type: 'text/html', body: 'Käse' }));
    expect((await loadPage('https://example.com/', 'de')).text).toBe('Käse');
  });
});

describe('charset', () => {
  it('knows the names of the two tables', () => {
    expect(singleByte('ISO-8859-9')).toBe('turkish');
    expect(singleByte('windows-1252')).toBe('western');
    expect(singleByte('utf-8')).toBeNull();
    expect(singleByte(undefined)).toBeNull();
  });

  it('decodes long texts in pieces without losing any', () => {
    const bytes = new Uint8Array(10_000).fill(0xe4);
    expect(decodeSingleByte(bytes, 'western')).toBe('ä'.repeat(10_000));
  });
});
