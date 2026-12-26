import Anthropic from '@anthropic-ai/sdk';

/**
 * What only the owner of the account can put right: the key is not accepted,
 * there is no credit left (or a limit for the month is reached), or the model
 * named in the settings does not exist.
 */
export type ClaudeTrouble = 'key' | 'credit' | 'model';

export interface ClaudeSettings {
  apiKey: string;
  model: string;
  /** Told how the account is, whenever a question has shown it: null when all is well. And when it was asked. */
  onAccount?: (trouble: ClaudeTrouble | null, asked: number) => void;
  /** Replaces the network layer in tests. */
  fetch?: typeof fetch;
}

export interface JsonRequest {
  system: string;
  prompt: string;
  /** JSON Schema the answer must follow. */
  schema: { [key: string]: unknown };
  /** How much thought the task deserves; a call summary needs little. */
  effort: 'low' | 'medium' | 'high';
  /** Shown in the log when the request fails. */
  purpose: string;
  /** For a question somebody is waiting on: how long one try may take ... */
  timeoutMs?: number;
  /** ... and how many more there may be. */
  maxRetries?: number;
  /**
   * How long all of them may take together. For what costs a lot: Claude is
   * not asked a second time when it has worked on it that long already.
   */
  atMostMs?: number;
}

/**
 * When the main model declines a request, the API re-runs it on this one
 * inside the same call. A secretary reads official letters about debt, health
 * and immigration; a refusal there would leave the user with nothing.
 */
const FALLBACK_BETA = 'server-side-fallback-2026-06-01';
const FALLBACK_MODEL = 'claude-opus-4-8';
const MODEL_WITH_FALLBACK = 'claude-opus-5-5';

const MAX_TOKENS = 16_000;

/**
 * What came of a question. Without an answer, it matters why:
 * - `away`: nobody has worked on it — the service was down, or the credit is
 *   used up — so nothing has to be paid for it either;
 * - `slow`: it took longer than there was time;
 * - `declined`: Claude does not want to do this;
 * - `unusable`: there was an answer, but not one in the form that was asked for.
 */
export type JsonAnswer = {
  /** What has to be paid for, in written tokens: reading five costs as much as writing one. */
  tokens: number;
} & (
  | { answer: unknown; why?: undefined }
  | { answer: null; why: 'away' | 'slow' | 'declined' | 'unusable' }
);

/** The part of the API's answer that is looked at here. */
interface Response {
  stop_reason: string | null;
  content: ReadonlyArray<{ type: string; text?: string }>;
  usage?: { input_tokens: number; output_tokens: number };
}

/**
 * Whether it is the account that keeps Claude from answering. Out of credit is
 * told in more than one way: https://platform.claude.com/docs/en/api/errors and
 * https://platform.claude.com/docs/en/api/rate-limits#spend-limits. And a key
 * for a whole organization is of no use here, although it is a real one:
 * https://platform.claude.com/docs/en/manage-claude/api-keys#select-a-workspace
 */
function troubleIn(error: unknown): ClaudeTrouble | null {
  if (!(error instanceof Anthropic.APIError)) return null;
  if (error.status === 401 || error.status === 403 || /not scoped to a workspace/i.test(error.message)) return 'key';
  if (error.status === 404) return 'model';
  if (error.status === 402 || /credit balance|API usage limits/i.test(error.message)) return 'credit';
  return null;
}

/**
 * Asks for the name of the model, which costs nothing: a key with a typing
 * mistake shows at the start, and not only when somebody waits for a letter.
 */
export async function lookAtAccount(settings: ClaudeSettings): Promise<void> {
  const client = new Anthropic({
    apiKey: settings.apiKey,
    timeout: 20_000,
    maxRetries: 2,
    ...(settings.fetch ? { fetch: settings.fetch } : {}),
  });
  const asked = Date.now();
  try {
    await client.models.retrieve(settings.model);
    settings.onAccount?.(null, asked);
  } catch (error) {
    noteTrouble(settings, error);
  }
}

/** Passes on what an error says about the account, if it says anything. */
export function noteTrouble(settings: ClaudeSettings, error: unknown): void {
  const trouble = troubleIn(error);
  if (trouble) settings.onAccount?.(trouble, Date.now());
}

/** The JSON the model wrote: the last text block of the answer. */
function answerText(content: ReadonlyArray<{ type: string; text?: string }>): string | null {
  for (let index = content.length - 1; index >= 0; index -= 1) {
    const block = content[index];
    if (block?.type === 'text' && typeof block.text === 'string') return block.text;
  }
  return null;
}

/**
 * Asks Claude for an answer in a fixed JSON shape. Returns null on any
 * failure — a refusal, a timeout, a bad key — so the caller can fall back to
 * something useful instead of leaving a task stuck.
 */
export async function askForJson(
  settings: ClaudeSettings,
  request: JsonRequest,
): Promise<unknown | null> {
  return (await questionForJson(settings, request)).answer;
}

/** The same, for a caller who has to know why there is no answer. */
export async function questionForJson(
  settings: ClaudeSettings,
  request: JsonRequest,
): Promise<JsonAnswer> {
  const client = new Anthropic({
    apiKey: settings.apiKey,
    timeout: request.timeoutMs ?? 90_000,
    maxRetries: request.maxRetries ?? 2,
    ...(settings.fetch ? { fetch: settings.fetch } : {}),
  });
  const asked = Date.now();
  const enough = new AbortController();
  const timer = request.atMostMs ? setTimeout(() => enough.abort(), request.atMostMs) : undefined;
  const { signal } = enough;
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: request.prompt }];
  const outputConfig = {
    effort: request.effort,
    format: { type: 'json_schema' as const, schema: request.schema },
  };

  try {
    let response: Response;
    const plain = () =>
      client.messages.create(
        {
          model: settings.model,
          max_tokens: MAX_TOKENS,
          system: request.system,
          messages,
          output_config: outputConfig,
        },
        { signal },
      );

    if (settings.model === MODEL_WITH_FALLBACK) {
      try {
        response = await client.beta.messages.create(
          {
            model: settings.model,
            max_tokens: MAX_TOKENS,
            system: request.system,
            messages,
            output_config: outputConfig,
            betas: [FALLBACK_BETA],
            fallbacks: [{ model: FALLBACK_MODEL }],
          },
          { signal },
        );
      } catch (error) {
        // The fallback option is a beta; if the API turns the request down as
        // malformed, ask again the ordinary way rather than give up.
        if (!(error instanceof Anthropic.BadRequestError)) throw error;
        console.warn(`Claude ${request.purpose}: retrying without the fallback option (${error.message})`);
        response = await plain();
      }
    } else {
      response = await plain();
    }

    settings.onAccount?.(null, asked);
    const { input_tokens: read = 0, output_tokens: written = 0 } = response.usage ?? {};
    const tokens = written + Math.ceil(read / 5);
    if (response.stop_reason === 'refusal') {
      console.warn(`Claude ${request.purpose}: the request was declined`);
      return { answer: null, why: 'declined', tokens };
    }
    if (response.stop_reason === 'max_tokens') {
      console.warn(`Claude ${request.purpose}: the answer was cut off`);
      return { answer: null, why: 'unusable', tokens };
    }
    const text = answerText(response.content);
    const answer = text ? readJson(text) : undefined;
    if (answer === undefined) {
      // Not what it says: that would be somebody's letter, or their call.
      console.error(`Claude ${request.purpose} failed: the answer was not in the expected form`);
      return { answer: null, why: 'unusable', tokens };
    }
    return { answer, tokens };
  } catch (error) {
    noteTrouble(settings, error);
    if (error instanceof Anthropic.AuthenticationError) {
      console.error(`Claude ${request.purpose} failed: the Anthropic API key was not accepted`);
    } else if (error instanceof Anthropic.RateLimitError) {
      console.error(`Claude ${request.purpose} failed: rate limited`);
    } else if (error instanceof Anthropic.APIConnectionTimeoutError || signal.aborted) {
      console.error(`Claude ${request.purpose} failed: no answer in time`);
      // What it has written until then nobody is told; at most this much.
      return { answer: null, why: 'slow', tokens: MAX_TOKENS };
    } else if (error instanceof Anthropic.APIError) {
      console.error(`Claude ${request.purpose} failed (${error.status}): ${error.message}`);
    } else {
      console.error(`Claude ${request.purpose} failed:`, error);
    }
    return { answer: null, why: 'away', tokens: 0 };
  } finally {
    clearTimeout(timer);
  }
}

function readJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}
