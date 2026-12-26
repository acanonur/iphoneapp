import Anthropic from '@anthropic-ai/sdk';
import { noteTrouble, type ClaudeSettings } from '../claude.js';
import { Declined, type Speaker, type Turn } from './conversation.js';

/**
 * Claude on the phone. Somebody is waiting on the line, so what counts here
 * is how soon the first word comes: the text is passed on while it is being
 * written, and the model answers without thinking first where it allows that.
 */

/** Far more than anybody says in one go; a model that thinks first needs it, too. */
const MAX_TOKENS = 2_000;

type Request = Anthropic.MessageCreateParamsStreaming;

/**
 * The setting that makes a model answer straight away. Each model takes its
 * own, or none: one it does not know is refused (and then left out, below).
 */
function withoutThinkingFirst(model: string): Request['thinking'] | undefined {
  // Not in the types of the installed SDK yet.
  if (/^claude-sonnet-5-5/.test(model)) return { type: 'between_tools' } as never;
  if (/^claude-(haiku-5-5|sonnet-5$|opus-5$)/.test(model)) return { type: 'disabled' };
  return undefined;
}

/** Turns of the same side in a row become one: that is how the API wants them. */
function messagesFrom(turns: readonly Turn[]): Anthropic.MessageParam[] {
  const messages: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const turn of turns) {
    const previous = messages[messages.length - 1];
    if (previous?.role === turn.role) previous.content += `\n${turn.text}`;
    else messages.push({ role: turn.role, content: turn.text });
  }
  return messages;
}

/** Models that turned the quick settings down; they are asked plainly from then on. */
const plainModels = new Set<string>();

export class ClaudeSpeaker implements Speaker {
  private readonly client: Anthropic;

  /**
   * `rules` are the same for every call in a language and `task` for the
   * whole of this one, so neither is read — or paid for — in full each time.
   */
  constructor(
    private readonly settings: ClaudeSettings,
    private readonly rules: string,
    private readonly task: string,
  ) {
    this.client = new Anthropic({
      apiKey: settings.apiKey,
      timeout: 20_000,
      // The conversation itself asks again; it knows how long people wait.
      maxRetries: 1,
      ...(settings.fetch ? { fetch: settings.fetch } : {}),
    });
  }

  async *answer(turns: readonly Turn[], signal: AbortSignal): AsyncGenerator<string> {
    const asked = Date.now();
    const stream = await this.open(messagesFrom(turns), signal).catch((error: unknown) => {
      noteTrouble(this.settings, error);
      throw error;
    });
    this.settings.onAccount?.(null, asked);
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        yield event.delta.text;
      } else if (event.type === 'message_delta' && event.delta.stop_reason === 'refusal') {
        throw new Declined('Claude declined to go on with the call');
      }
    }
  }

  private async open(messages: Anthropic.MessageParam[], signal: AbortSignal) {
    const { model } = this.settings;
    const plain: Request = {
      model,
      max_tokens: MAX_TOKENS,
      stream: true,
      system: [
        { type: 'text', text: this.rules, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: this.task },
      ],
      messages,
      // Keeps what has been said so far; the next turn only adds to it.
      cache_control: { type: 'ephemeral' },
    };
    if (plainModels.has(model)) return this.client.messages.create(plain, { signal });
    const thinking = withoutThinkingFirst(model);
    try {
      return await this.client.messages.create(
        { ...plain, output_config: { effort: 'low' }, ...(thinking ? { thinking } : {}) },
        { signal },
      );
    } catch (error) {
      if (!(error instanceof Anthropic.BadRequestError)) throw error;
      // Perhaps this model does not take these settings. If it was something
      // else, the plain request fails in the same way.
      const stream = await this.client.messages.create(plain, { signal });
      plainModels.add(model);
      console.warn(`Claude on calls: ${model} is asked without the quick settings (${error.message})`);
      return stream;
    }
  }
}
