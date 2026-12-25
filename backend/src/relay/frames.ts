/**
 * The messages of a live call. Telnyx and Twilio both offer the same kind of
 * relay ("Conversation Relay"): they turn what is said on the line into text
 * and send it here, and speak the text that comes back. No sound ever reaches
 * this server. The messages of the two are the same but for a few fields.
 */

/** What the phone company reports, reduced to what the conversation needs. */
export type HeardFrame =
  /** First of all: the call has been answered, and this is which call it is. */
  | { type: 'setup'; callId: string | null; again: boolean }
  /** Words of the other side. `last: false`: what has been understood so far. */
  | { type: 'prompt'; text: string; last: boolean }
  /** The other side spoke while the voice was talking; the rest was not said. */
  | { type: 'interrupt'; said: string | null }
  | { type: 'speaking'; who: 'voice' | 'other'; on: boolean }
  /** Text the voice has just finished saying. */
  | { type: 'played'; text: string }
  | { type: 'error'; description: string };

/** What this server answers with. */
export type SpokenFrame =
  | { type: 'text'; token: string; last: boolean; interruptible?: false }
  | { type: 'sendDigits'; digits: string }
  | { type: 'end' };

function text(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/** Reads one message. Null for anything unknown or malformed: it is skipped. */
export function readFrame(raw: string): HeardFrame | null {
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    body = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  switch (body.type) {
    case 'setup':
      return {
        type: 'setup',
        callId: text(body.callControlId) ?? text(body.callSid),
        again: body.connectionType === 'reconnect',
      };
    case 'prompt': {
      const words = text(body.voicePrompt);
      return words === null ? null : { type: 'prompt', text: words, last: body.last !== false };
    }
    case 'interrupt':
      return { type: 'interrupt', said: text(body.utteranceUntilInterrupt) };
    case 'info': {
      if (body.name === 'agentSpeaking' || body.name === 'clientSpeaking') {
        const who = body.name === 'agentSpeaking' ? 'voice' : 'other';
        return { type: 'speaking', who, on: body.value === 'on' };
      }
      const played = body.name === 'tokensPlayed' ? text(body.value) : null;
      return played === null ? null : { type: 'played', text: played };
    }
    case 'error':
      return { type: 'error', description: text(body.description) ?? 'no description' };
    default:
      return null;
  }
}
