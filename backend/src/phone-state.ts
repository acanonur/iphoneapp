/**
 * Whether this server can place real calls, and if not, what is missing — in
 * words for the person who runs it. They have no terminal and no error codes,
 * only the log page of a hosting service and the website of a phone company.
 */

export type PhoneService = 'retell' | 'telnyx' | 'twilio';

/** What stands between this server and its first real call. */
export type PhoneProblem =
  | 'starting' // not looked at yet
  | 'no_checker' // no Claude: nobody to check a request — or, with a relay, to talk
  | 'no_publisher' // for everybody: whoever is called cannot learn who is behind it
  | 'key_refused'
  | 'no_public_key' // Telnyx only: its reports could not be told from forged ones
  | 'no_number'
  | 'several_numbers'
  | 'number_not_there' // the configured one is not in the account
  | 'unreachable';

export interface NotReady {
  ready: false;
  problem: PhoneProblem;
  detail: string;
}

export type PhoneState = { ready: true; fromNumber: string } | NotReady;

interface ServiceWords {
  name: string;
  keyRefused: string;
  noNumber: string;
  numberSetting: string;
  /** Credit, payment and limits. */
  account: string;
  /** Which countries may be called. */
  countries: string;
  /** A report came in whose signature is wrong. */
  signature: string;
}

const WORDS: Record<PhoneService, ServiceWords> = {
  retell: {
    name: 'Retell',
    keyRefused:
      'Retell does not accept the key in RETELL_API_KEY. Copy it again: dashboard.retellai.com → Settings → API Keys.',
    noNumber:
      'There is no phone number in your Retell account yet. Buy one, or connect your own: dashboard.retellai.com → Phone Numbers. This server notices it by itself.',
    numberSetting: 'RETELL_FROM_NUMBER',
    account:
      'Retell refused a call because of the account: check credit, payment and limits at dashboard.retellai.com → Billing.',
    countries:
      'A call was refused on the way: the number you call from may not be allowed to call that country (dashboard.retellai.com → Phone Numbers).',
    signature:
      'its signature does not match RETELL_API_KEY. Retell signs with the key marked for webhooks (dashboard → Settings → API Keys): use that one as RETELL_API_KEY, or put it in RETELL_WEBHOOK_KEY',
  },
  telnyx: {
    name: 'Telnyx',
    keyRefused:
      'Telnyx does not accept the key in TELNYX_API_KEY. Make a new one: portal.telnyx.com → API Keys → Create API Key.',
    noNumber:
      'There is no active phone number in your Telnyx account yet. Buy one: portal.telnyx.com → Numbers → Buy Numbers. A German number takes about three days until it is active. This server notices it by itself.',
    numberSetting: 'TELNYX_FROM_NUMBER',
    account:
      'Telnyx refused a call because of the account: check the credit, the level of the account and its limits at portal.telnyx.com → Account → Levels, and Billing.',
    countries:
      'A call was refused on the way. Telnyx lets an account call certain countries only: check portal.telnyx.com → Voice → Outbound Voice Profiles → Yaver, and the level of the account (Account → Levels).',
    signature:
      'its signature does not match TELNYX_PUBLIC_KEY. Copy the key again: portal.telnyx.com → API Keys → Public Key',
  },
  twilio: {
    name: 'Twilio',
    keyRefused:
      'Twilio does not accept TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN. Copy both again: console.twilio.com → Account Info.',
    noNumber:
      'There is no phone number for calls in your Twilio account yet. Buy one: console.twilio.com → Phone Numbers → Manage → Buy a number. This server notices it by itself.',
    numberSetting: 'TWILIO_FROM_NUMBER',
    account:
      'Twilio refused a call because of the account: check the credit, whether it is still a trial account, and its limits at console.twilio.com → Billing.',
    countries:
      'A call was refused on the way. Twilio calls only the countries that are switched on: console.twilio.com → Voice → Settings → Geo permissions.',
    signature:
      'its signature does not match. Either TWILIO_AUTH_TOKEN is not the current one (console.twilio.com → Account Info), or this server is reached at another address than the one it knows (PUBLIC_BASE_URL)',
  },
};

/** What a server for everybody has to say about itself, and does not yet. */
export const NO_PUBLISHER =
  'Your name and address are missing. Whoever uses this server, or is called by it, has a right to know who is behind it: fill in PUBLISHER_NAME, PUBLISHER_ADDRESS and PUBLISHER_EMAIL. They appear on the imprint and the privacy page of this server.';
/** Announcing a recording is not enough everywhere. */
export const RETELL_RECORDS =
  'Retell makes a sound recording of every call. In Germany, the data protection authorities expect the person who is called to agree before a recording starts, and Yaver only announces it. With Telnyx or Twilio nothing is recorded.';
export const NO_HOSTING_COMPANY =
  'HOSTING_COMPANY is missing. The privacy page has to name the company this server runs at, for example HOSTING_COMPANY=Sliplane GmbH, Berlin';

export const NO_ADDRESSES =
  'This server cannot see which internet connection its users come from, so it cannot stop one person from taking keys, calls and letters in bulk. Your hosting company can tell you the name of the header it writes a visitor’s address into: put that name into CLIENT_ADDRESS_HEADER.';
export const DISK_ALMOST_FULL =
  'The disk is almost full. Make it larger at your hosting company, or lower KEEP_DAYS.';

export function serviceName(service: PhoneService): string {
  return WORDS[service].name;
}

/** Trouble only the owner of the account can end, by the code a call failed with. */
export function ownerAdvice(service: PhoneService, code: string | null): string | null {
  if (code === 'provider_account') return WORDS[service].account;
  if (code === 'blocked') return WORDS[service].countries;
  return null;
}

/** Why a report about a call was turned away, for whoever runs the server. */
export function wrongSignature(service: PhoneService): string {
  return WORDS[service].signature;
}

/** For whoever runs the server: what is missing, and what to do about it. */
export function phoneProblem(service: PhoneService, problem: PhoneProblem, detail = ''): NotReady {
  const words = WORDS[service];
  const sentence: Record<PhoneProblem, string> = {
    starting: 'The phone service is being set up.',
    no_checker:
      service === 'retell'
        ? 'ANTHROPIC_API_KEY is missing. On a server for everybody each request is read before a real call is placed, so that nobody can use your number to threaten or deceive people — and that needs Claude.'
        : `ANTHROPIC_API_KEY is missing. With ${words.name}, it is Claude who talks on the phone — and who reads each request before a call is placed, so that nobody can use your number to threaten or deceive people.`,
    no_publisher: NO_PUBLISHER,
    key_refused: words.keyRefused,
    no_public_key:
      'TELNYX_PUBLIC_KEY is missing or not complete. It shows this server which reports about calls really come from Telnyx. Copy it: portal.telnyx.com → API Keys → Public Key.',
    no_number: words.noNumber,
    several_numbers: `There are several phone numbers in your ${words.name} account. Choose the one to call from and set it as ${words.numberSetting}: ${detail}`,
    number_not_there: `The number in ${words.numberSetting} is not in your ${words.name} account. The numbers there: ${detail || 'none'}`,
    unreachable: `${words.name} could not be asked (${detail}). This server tries again by itself.`,
  };
  return { ready: false, problem, detail: sentence[problem] };
}

/** Whether trying again helps, or only a new setting does (which restarts the server). */
export function waitsForSetting(problem: PhoneProblem): boolean {
  return problem === 'no_checker' || problem === 'no_publisher' || problem === 'no_public_key';
}

/** The number to call from: the one that was asked for, the one used before, or the only one. */
export function chooseNumber(
  service: PhoneService,
  numbers: string[],
  wanted: string,
  before: string | undefined,
): string | NotReady {
  if (wanted) {
    return numbers.includes(wanted)
      ? wanted
      : phoneProblem(service, 'number_not_there', numbers.join(', '));
  }
  // A second number, bought for something else, does not stop the calls.
  if (before && numbers.includes(before)) return before;
  if (numbers.length > 1) return phoneProblem(service, 'several_numbers', numbers.join(', '));
  return numbers[0] ?? phoneProblem(service, 'no_number');
}
