/**
 * The phone side: the two voice agents this backend uses at Retell — the one
 * that places calls and the one that answers them — and how they are made.
 *
 * On a server of one's own a person does this once, with
 * `npm run retell:setup`. A server for everybody (HOSTED=true) does it by
 * itself when it starts (`preparePhone`): its owner pastes a key into a web
 * form and has no terminal to run a script in.
 */
import { createHash } from 'node:crypto';
import Retell from 'retell-sdk';
import type { RetellConfig } from './config.js';
import type { TaskStore } from './db.js';
import {
  AGENT_PROMPT_TEMPLATE,
  INBOUND_PROMPT_TEMPLATE,
  disclosureLine,
  greetingLine,
} from './prompt.js';
import { ANSWERED_CALLS_KEPT_DAYS, WEBHOOK_EVENTS, describeError } from './providers/retell.js';

const END_CALL_TOOL: Retell.LlmCreateParams.EndCallTool = {
  type: 'end_call',
  name: 'end_call',
  description:
    'End the call when the task is done and goodbyes are said, when the other side cannot help, when it is a wrong number, when a mailbox answered, or when they refuse to talk to an AI.',
};

/** What the agent that places calls is told. Per-call values replace the defaults. */
export const OUTBOUND_LLM: Retell.LlmCreateParams = {
  general_prompt: AGENT_PROMPT_TEMPLATE,
  start_speaker: 'agent',
  begin_message: '{{disclosure}}',
  general_tools: [END_CALL_TOOL],
  default_dynamic_variables: {
    user_name: 'the client',
    language_name: 'English',
    goal: 'Ask politely whether this is a good time to talk, then end the call.',
    disclosure: disclosureLine('en', null),
  },
};

/** What the agent that answers calls is told. */
export const INBOUND_LLM: Retell.LlmCreateParams = {
  general_prompt: INBOUND_PROMPT_TEMPLATE,
  start_speaker: 'agent',
  begin_message: '{{greeting}}',
  general_tools: [END_CALL_TOOL],
  default_dynamic_variables: {
    greeting: greetingLine('en', null),
    owner_name: 'the person you called',
    owner_language: 'English',
    owner_note: 'No special instructions.',
  },
};

export type AgentSettings = Omit<Retell.AgentCreateParams, 'response_engine' | 'voice_id'>;

const SHARED_AGENT: AgentSettings = {
  timezone: 'Europe/Berlin',
  max_call_duration_ms: 600_000,
  end_call_after_silence_ms: 90_000,
  // Automatic deletion as a safety net; the backend deletes each call sooner.
  data_storage_retention_days: 1,
  webhook_events: [...WEBHOOK_EVENTS],
};

export const OUTBOUND_AGENT: AgentSettings = {
  ...SHARED_AGENT,
  agent_name: 'Yaver — places calls',
  language: 'de-DE',
  voicemail_option: { action: { type: 'hangup' } },
};

export const INBOUND_AGENT: AgentSettings = {
  ...SHARED_AGENT,
  agent_name: 'Yaver — answers calls',
  // Calls are answered while the server is off, too: a message has to wait
  // for it longer than a day. The server deletes each call once it has it.
  data_storage_retention_days: ANSWERED_CALLS_KEPT_DAYS,
  // Callers may speak any of the three; the agent follows the caller.
  language: ['de-DE', 'tr-TR', 'en-US'],
};

export function pickVoice(
  voices: Retell.VoiceListResponse,
  wanted: string | undefined,
  say: (line: string) => void,
): Retell.VoiceResponse {
  if (wanted) {
    const chosen = voices.find((voice) => voice.voice_id === wanted);
    if (chosen) return chosen;
    say(`  ! The voice "${wanted}" (RETELL_VOICE_ID) is not in this account; choosing another.`);
  }
  // Retell does not say which language a voice speaks. ElevenLabs and OpenAI
  // voices are multilingual, so they are the safe choice for German and Turkish.
  const preferred =
    voices.find((voice) => voice.provider === 'elevenlabs') ??
    voices.find((voice) => voice.provider === 'openai') ??
    voices[0];
  if (!preferred) throw new Error('This Retell account has no voices to choose from.');
  return preferred;
}

/** Brings an agent up to date, or makes it if there is none. */
export async function upsertAgent(
  client: Retell,
  existingId: string | undefined,
  llm: Retell.LlmCreateParams,
  settings: AgentSettings,
  voiceId: string,
  say: (line: string) => void,
): Promise<{ agentId: string; created: boolean }> {
  if (existingId) {
    try {
      const agent = await client.agent.retrieve(existingId);
      const engine = agent.response_engine;
      if (engine.type === 'retell-llm') {
        await client.llm.update(engine.llm_id, llm);
        await client.agent.update(existingId, { ...settings, voice_id: voiceId });
        return { agentId: existingId, created: false };
      }
      say(`  ! Agent ${existingId} is not a single-prompt agent; creating a new one.`);
    } catch (error) {
      if (!(error instanceof Retell.NotFoundError)) throw error;
      say(`  ! Agent ${existingId} no longer exists; creating a new one.`);
    }
  }
  const created = await client.llm.create(llm);
  const agent = await client.agent.create({
    ...settings,
    voice_id: voiceId,
    response_engine: { type: 'retell-llm', llm_id: created.llm_id },
  });
  return { agentId: agent.agent_id, created: true };
}

// MARK: - A server that sets itself up

/** What stands between this server and its first real call. */
export type PhoneProblem =
  | 'starting' // not looked at yet
  | 'no_checker' // no report writer, so nobody could check a stranger's request
  | 'key_refused'
  | 'no_number'
  | 'several_numbers'
  | 'number_not_there' // the configured one is not in the account
  | 'unreachable';

export type PhoneState =
  | { ready: true; agentId: string; fromNumber: string }
  | { ready: false; problem: PhoneProblem; detail: string };

/** For whoever runs the server: what is missing, and what to do about it. */
export function phoneProblem(problem: PhoneProblem, detail = ''): PhoneState {
  const sentence: Record<PhoneProblem, string> = {
    starting: 'The phone service is being set up.',
    no_checker:
      'ANTHROPIC_API_KEY is missing. On a server for everybody each request is read before a real call is placed, so that nobody can use your number to threaten or deceive people — and that needs Claude.',
    key_refused:
      'Retell does not accept the key in RETELL_API_KEY. Copy it again: dashboard.retellai.com → Settings → API Keys.',
    no_number:
      'There is no phone number in your Retell account yet. Buy one, or connect your own: dashboard.retellai.com → Phone Numbers. This server notices it by itself.',
    several_numbers: `There are several phone numbers in your Retell account. Choose the one to call from and set it as RETELL_FROM_NUMBER: ${detail}`,
    number_not_there: `The number in RETELL_FROM_NUMBER is not in your Retell account. The numbers there: ${detail || 'none'}`,
    unreachable: `Retell could not be asked (${detail}). This server tries again by itself.`,
  };
  return { ready: false, problem, detail: sentence[problem] };
}

const AGENT_SETTING = 'retell_agent_id';
const AGENT_VERSION_SETTING = 'retell_agent_version';
const NUMBER_SETTING = 'retell_from_number';

/** Changes whenever what the agent is told, or how it behaves, does. */
export function agentVersion(voiceId: string | undefined): string {
  return createHash('sha256')
    .update(JSON.stringify([OUTBOUND_LLM, OUTBOUND_AGENT, voiceId ?? null]))
    .digest('hex')
    .slice(0, 16);
}

async function chooseNumber(
  client: Retell,
  wanted: string,
  before: string | undefined,
): Promise<string | PhoneState> {
  const numbers = (await client.phoneNumber.list({ limit: 100 })).items.map(
    (entry) => entry.phone_number,
  );
  if (wanted) {
    return numbers.includes(wanted) ? wanted : phoneProblem('number_not_there', numbers.join(', '));
  }
  // A second number, bought for something else, does not stop the calls.
  if (before && numbers.includes(before)) return before;
  if (numbers.length > 1) return phoneProblem('several_numbers', numbers.join(', '));
  return numbers[0] ?? phoneProblem('no_number');
}

/** The agent an earlier start made, should its number have been lost with the disk. */
async function findAgent(client: Retell): Promise<string | undefined> {
  const name = OUTBOUND_AGENT.agent_name;
  const answer = await client.agent.list({ limit: 100, filter_criteria: { query: name ?? '' } });
  return answer.items.find((agent) => agent.agent_name === name)?.agent_id;
}

/** It may have been deleted in the dashboard since. */
async function agentExists(client: Retell, agentId: string): Promise<boolean> {
  try {
    await client.agent.retrieve(agentId);
    return true;
  } catch (error) {
    if (error instanceof Retell.NotFoundError) return false;
    throw error;
  }
}

/**
 * Gets the phone side ready: finds the number to call from, and makes the
 * voice agent — or brings it up to date after an update of this server. Safe
 * to run at every start; it changes nothing that is as it should be.
 */
export async function preparePhone(
  cfg: RetellConfig,
  store: TaskStore,
  options: { fetch?: typeof fetch; voiceId?: string; say?: (line: string) => void } = {},
): Promise<PhoneState> {
  const client = new Retell({
    apiKey: cfg.apiKey,
    timeout: 20_000,
    maxRetries: 1,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  const say = options.say ?? (() => {});
  try {
    const number = await chooseNumber(client, cfg.fromNumber, store.getSetting(NUMBER_SETTING));
    if (typeof number !== 'string') return number;
    store.setSetting(NUMBER_SETTING, number);
    // An agent the owner made and named is used as it is.
    if (cfg.agentId) return { ready: true, agentId: cfg.agentId, fromNumber: number };

    const version = agentVersion(options.voiceId);
    const known = store.getSetting(AGENT_SETTING) ?? (await findAgent(client));
    const upToDate = store.getSetting(AGENT_VERSION_SETTING) === version;
    if (known && upToDate && (await agentExists(client, known))) {
      return { ready: true, agentId: known, fromNumber: number };
    }
    const voice = pickVoice(await client.voice.list(), options.voiceId, say);
    const { agentId } = await upsertAgent(
      client,
      known,
      OUTBOUND_LLM,
      OUTBOUND_AGENT,
      voice.voice_id,
      say,
    );
    store.setSetting(AGENT_SETTING, agentId);
    store.setSetting(AGENT_VERSION_SETTING, version);
    return { ready: true, agentId, fromNumber: number };
  } catch (error) {
    if (error instanceof Retell.AuthenticationError) return phoneProblem('key_refused');
    return phoneProblem('unreachable', describeError(error));
  }
}
