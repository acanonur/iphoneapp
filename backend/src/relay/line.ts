import type { CallErrorCode, Language } from '../types.js';

/**
 * What the two phone companies whose relays this server can use have in
 * common, seen from here: they ring a number, say what became of the call, and
 * end it. How each of them wants to be asked is in providers/telnyx.ts and
 * providers/twilio.ts.
 */

export interface PhoneLine {
  readonly name: 'telnyx' | 'twilio';
  /** Only whole sentences arrive in this language, not the words as they come. */
  sentencesOnly(language: Language): boolean;
  /**
   * Rings a number. Returns the company's own id of the call. Throws
   * `NotPlaced` where the company says why it does not.
   */
  dial(request: DialRequest): Promise<string>;
  /** Ends a call. Fine if it is over already. */
  hangUp(callId: string): Promise<void>;
  /** Reads what the company reports about a call — if it really is the company. */
  read(delivery: Delivery): LineReport | 'not_authentic' | null;
}

export interface DialRequest {
  taskId: string;
  to: string;
  language: Language;
  /** Where the conversation takes place: wss://…, for this call only. */
  relayUrl: string;
  /** Where to report what happens to the call. */
  eventsUrl: string;
  ringSeconds: number;
  maxSeconds: number;
}

/** Why a call came to nothing, or came to its end. */
export interface LineEnding {
  /** Null: it simply ended, as calls do. */
  errorCode: CallErrorCode | null;
  /** In the company's words, for the log. */
  detail: string;
  /** The call was ended from here, not by whoever was called — where the company says so. */
  fromHere?: boolean;
}

/**
 * What the phone company reports about a call. `placed`: it has begun to
 * dial — which is how the call becomes known when the answer to the request
 * for it gets lost.
 */
export type LineEvent = { type: 'placed' } | { type: 'answered' } | { type: 'over'; ending: LineEnding };

/** A report as it came in. */
export interface Delivery {
  /** The address it was sent to, in full, as the company was given it. */
  url: string;
  headers: Record<string, string | string[] | undefined>;
  /** Byte for byte: signatures are about these. */
  body: Buffer;
  now?: number;
}

export interface LineReport {
  callId: string | null;
  /** The task, as it was sent along with the call. */
  taskId: string | null;
  event: LineEvent;
}

/** The company does not place the call, and this is why. */
export class NotPlaced extends Error {
  constructor(
    readonly code: CallErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'NotPlaced';
  }
}

/**
 * What the telephone network means by its answer to a call that was not
 * taken. The numbers are the same everywhere (SIP response codes).
 */
export function bySipCode(code: number): CallErrorCode | null {
  switch (code) {
    case 404: // no such number
    case 410:
    case 484: // too short
    case 604:
      return 'invalid_number';
    case 486:
    case 600:
      return 'busy';
    case 408:
    case 480: // switched off, or no reception
    case 487: // rang long enough
      return 'no_answer';
    case 603:
    case 607: // "unwanted"
      return 'declined';
    case 403:
      return 'blocked';
    default:
      return code >= 500 && code < 600 ? 'technical' : null;
  }
}

/** One header, whatever way it came. */
export function header(headers: Delivery['headers'], name: string): string {
  const value = headers[name];
  return (Array.isArray(value) ? value[0] : value) ?? '';
}
