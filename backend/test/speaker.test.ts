import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ClaudeTrouble } from '../src/claude.js';
import { Declined, type Turn } from '../src/relay/conversation.js';
import { ClaudeSpeaker } from '../src/relay/speaker.js';
import { streamed } from './phone.js';

afterEach(() => void vi.restoreAllMocks());

const TURNS: Turn[] = [
  { role: 'user', text: '<line>The call has been answered.</line>' },
  { role: 'user', text: '<heard>Praxis Müller.</heard>' },
  { role: 'assistant', text: 'Guten Tag.' },
  { role: 'user', text: '<heard>Ja, bitte?</heard>' },
];

function speaker(model: string, answers: Array<Response | Error>) {
  const asked: any[] = [];
  const signals: AbortSignal[] = [];
  const told: Array<ClaudeTrouble | null> = [];
  const fetchImpl = async (...args: Parameters<typeof fetch>): Promise<Response> => {
    asked.push(JSON.parse(String(args[1]?.body)));
    if (args[1]?.signal) signals.push(args[1].signal);
    const next = answers.shift() ?? streamed('Guten Tag.');
    if (next instanceof Error) throw next;
    return next;
  };
  const claude = new ClaudeSpeaker(
    { apiKey: 'key', model, fetch: fetchImpl as typeof fetch, onAccount: (what) => void told.push(what) },
    'the rules',
    'the task',
  );
  return {
    asked,
    signals,
    told,
    async answer(signal = new AbortController().signal): Promise<string> {
      let text = '';
      for await (const piece of claude.answer(TURNS, signal)) text += piece;
      return text;
    },
  };
}

const failure = (status: number, type: string, message = 'no') =>
  new Response(JSON.stringify({ type: 'error', error: { type, message } }), {
    status,
    headers: { 'content-type': 'application/json' },
  });

describe('how Claude is asked while somebody is waiting', () => {
  it('passes on how the account is, as with a letter', async () => {
    const { answer, told } = speaker('claude-sonnet-5-5', [failure(401, 'authentication_error'), streamed('Guten Tag.')]);
    await expect(answer()).rejects.toThrow();
    expect(told).toEqual(['key']);
    await answer();
    expect(told).toEqual(['key', null]);
  });

  it('streams, reads the rules once, and hears both sides in turn', async () => {
    const { asked, answer } = speaker('claude-sonnet-5-5', [streamed('Ich rufe wegen eines Termins an.')]);
    expect(await answer()).toBe('Ich rufe wegen eines Termins an.');
    expect(asked[0]).toEqual({
      model: 'claude-sonnet-5-5',
      max_tokens: 2000,
      stream: true,
      system: [
        { type: 'text', text: 'the rules', cache_control: { type: 'ephemeral' } },
        { type: 'text', text: 'the task' },
      ],
      cache_control: { type: 'ephemeral' },
      messages: [
        {
          role: 'user',
          content: '<line>The call has been answered.</line>\n<heard>Praxis Müller.</heard>',
        },
        { role: 'assistant', content: 'Guten Tag.' },
        { role: 'user', content: '<heard>Ja, bitte?</heard>' },
      ],
      output_config: { effort: 'low' },
      thinking: { type: 'between_tools' },
    });
  });

  it.each([
    ['claude-haiku-5-5', { type: 'disabled' }],
    ['claude-sonnet-5', { type: 'disabled' }],
    ['claude-opus-5', { type: 'disabled' }],
    ['claude-opus-5-5', undefined],
  ])('asks %s for an answer without thinking first where it takes that', async (model, thinking) => {
    const { asked, answer } = speaker(model, []);
    await answer();
    expect(asked[0].thinking).toEqual(thinking);
    expect(asked[0].output_config).toEqual({ effort: 'low' });
  });

  it('says so when Claude does not want to go on', async () => {
    const { answer } = speaker('claude-sonnet-5-5', [streamed('', 'refusal')]);
    await expect(answer()).rejects.toBeInstanceOf(Declined);
  });

  it('does not take a request that is wrong altogether for a setting that is', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wrong = () => failure(400, 'invalid_request_error', 'messages: too long');
    const { asked, answer } = speaker('claude-of-the-day', [wrong(), wrong()]);
    await expect(answer()).rejects.toThrow('too long');
    expect(warned).not.toHaveBeenCalled();
    // The next one is asked with the quick settings again.
    await answer();
    expect(asked.map((request) => 'output_config' in request)).toEqual([true, false, true]);
  });

  it('tries again when Claude is busy, once', async () => {
    const { asked, answer } = speaker('claude-sonnet-5-5', [failure(529, 'overloaded_error'), streamed('Ja.')]);
    expect(await answer()).toBe('Ja.');
    expect(asked).toHaveLength(2);
  });

  it('stops at once when nobody waits for the answer any more', async () => {
    const stop = new AbortController();
    const { answer } = speaker('claude-sonnet-5-5', []);
    stop.abort();
    await expect(answer(stop.signal)).rejects.toThrow();
  });
});
