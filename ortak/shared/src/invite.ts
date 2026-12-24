/**
 * Invites: how a second person joins a project.
 *
 * The app has to know which server holds a project, but that is the app's
 * problem and nobody else's. Asking for it, even once, even politely, stops
 * people at the first screen. So the address is built into the app, and an
 * invite carries it along for the rare project that lives somewhere else.
 * Nobody types or reads one.
 *
 * What gets sent is an ordinary web link, because that is the only kind a chat
 * app will make tappable: a bare `ortak://` link arrives in WhatsApp as dead
 * text. The page behind it shows the code and a button that opens the app. The
 * code is short enough to type or read down the phone if all else fails.
 */

/** Characters used by invite codes: no 0/O or 1/I/l to confuse. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;

export interface JoinDetails {
  inviteCode: string | null;
  serverUrl: string | null;
  /** There are codes of more than one project in it, so none was taken. */
  several?: true;
}

/**
 * Tidy a typed invite code into the form the server stores.
 *
 * People retype these from a screenshot or a phone call, so lowercase, missing
 * or extra dashes, and stray spaces all have to arrive at the same answer.
 * Returns null when nothing usable is left.
 */
export function normaliseInviteCode(raw: string): string | null {
  const letters = raw
    .toUpperCase()
    .split('')
    .filter((ch) => CODE_ALPHABET.includes(ch))
    .join('');

  if (letters.length !== CODE_LENGTH) return null;
  return `${letters.slice(0, 4)}-${letters.slice(4)}`;
}

/**
 * Tidy a server address into the form the client stores.
 *
 * A missing scheme becomes http, which is the home-network case — nobody puts
 * a certificate on a Raspberry Pi. A path is *kept*: a server behind a reverse
 * proxy may well live at example.com/ortak, and throwing the prefix away would
 * quietly point every request at the wrong place. Only trailing slashes go.
 */
export function normaliseServerUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (!url.hostname) return null;
    const path = url.pathname.replace(/\/+$/, '');
    return `${url.protocol}//${url.host}${path}`;
  } catch {
    return null;
  }
}

interface Invite {
  serverUrl: string;
  inviteCode: string;
}

/**
 * The link that opens the app directly.
 *
 * This is what the button on the invite page points at, and what older versions
 * of Mandalina sent as the invite itself, so it has to go on being understood.
 */
export function buildJoinLink(input: Invite): string {
  const server = normaliseServerUrl(input.serverUrl) ?? input.serverUrl.trim();
  const code = normaliseInviteCode(input.inviteCode) ?? input.inviteCode.trim();
  return `ortak://join?code=${encodeURIComponent(code)}&server=${encodeURIComponent(server)}`;
}

/** The link to send someone: a web page with the app behind a button. */
export function buildInviteLink(input: Invite): string {
  const server = normaliseServerUrl(input.serverUrl) ?? input.serverUrl.trim();
  const code = normaliseInviteCode(input.inviteCode) ?? input.inviteCode.trim();
  return `${server}/j/${encodeURIComponent(code)}`;
}

/**
 * The whole message to send someone, link included.
 *
 * Written to survive being pasted into WhatsApp, where a bare link with no
 * explanation looks like something you should not tap.
 *
 * `page` is false for a server too old to have an invite page; its invites keep
 * the app link they always had. `byHand` is false when the code alone would lead
 * nowhere, because the app looks for the project on another server.
 */
export function buildInviteMessage(
  input: Invite & { spaceName?: string | null; invitedBy?: string | null; page?: boolean; byHand?: boolean },
): string {
  const project = input.spaceName?.trim();
  const from = input.invitedBy?.trim();
  const code = normaliseInviteCode(input.inviteCode) ?? input.inviteCode.trim();

  const opening = project
    ? `Join ${project} on Mandalina${from ? ` — ${from} invited you` : ''}.`
    : `Join me on Mandalina${from ? ` — ${from}` : ''}.`;

  if (input.page === false) {
    return [
      opening,
      '',
      'Open Mandalina and choose “Join with an invite”, then paste this:',
      buildJoinLink(input),
      ...(input.byHand === false ? [] : ['', `Or type the code by hand: ${code}`]),
    ].join('\n');
  }

  return [
    opening,
    '',
    buildInviteLink(input),
    ...(input.byHand === false ? [] : ['', `Or open Mandalina, choose “Join with an invite” and type ${code}`]),
  ].join('\n');
}

const CHAR = `[${CODE_ALPHABET}]`;
const HALF = `${CHAR}{4}`;
/** With what phones and chat apps make of a plain one. */
const DASH = '\\u2010-\\u2015\\u2212-';

/** A code and nothing else, in one go or spaced out around the middle. */
const TYPED_CODE = new RegExp(
  `^[^\\p{L}\\p{N}]*(${CHAR}{8}|(?:${CHAR}[\\s${DASH}]*){3}${CHAR}[\\s${DASH}]+(?:${CHAR}[\\s${DASH}]*){3}${CHAR})[^\\p{L}\\p{N}]*$`,
  'iu',
);

/** A code among other words, written as Mandalina shows it, and not part of an address or a longer number. */
const WRITTEN_CODE = new RegExp(
  `(?<![\\p{L}\\p{N}/=@#&]|[\\p{L}\\p{N}][._${DASH}])(${HALF})[${DASH}](${HALF})(?![\\p{L}\\p{N}/=@#]|[._${DASH}][\\p{L}\\p{N}])`,
  'giu',
);

/**
 * Whether people write that for other reasons: “hand-made”, “3hrs-4hrs”,
 * “22nd-24th”, or half a phone number.
 */
function saysSomethingElse(first: string, second: string, around: string): boolean {
  const both = first + second;
  if (!/[a-z]/i.test(both)) return true;
  if (!/\d/.test(both)) {
    // One code in eleven is like that. In capitals it stands out, unless everything is.
    const shouting = around === around.toUpperCase() && around !== around.toLowerCase();
    return shouting || both !== both.toUpperCase();
  }
  const [from, to] = [first, second].map((half) => half.toLowerCase().replace(/\d/g, '#'));
  return from === to || [from, to].some((half) => /^##(st|nd|rd|th)$/.test(half!));
}

/**
 * Read an invite out of whatever someone pasted.
 *
 * Accepts an invite page, an app link, a whole message with any of these or the
 * code somewhere in it, or a bare code. Either field may come back null: a bare
 * code carries no server, and a link missing its code is still worth the address
 * it has.
 */
export function parseJoinInput(raw: string): JoinDetails {
  const text = raw.trim();
  const links: JoinDetails[] = [];
  let firstLink = text.length;

  for (const { 0: link, index } of text.matchAll(/ortak:\/\/join\?[^\s<>"']+/gi)) {
    firstLink = Math.min(firstLink, index);
    const params = new URLSearchParams(link.slice(link.indexOf('?') + 1));
    links.push({
      inviteCode: normaliseInviteCode(params.get('code') ?? ''),
      serverUrl: normaliseServerUrl(params.get('server') ?? ''),
    });
  }
  // Exactly a code, because other places have pages at /j/ too.
  const page = new RegExp(`(https?://[^\\s<>"']+?)/j/(${HALF}-?${HALF})(?![a-z0-9-])`, 'gi');
  for (const { 1: address, 2: code, index } of text.matchAll(page)) {
    firstLink = Math.min(firstLink, index);
    links.push({ inviteCode: normaliseInviteCode(code!), serverUrl: normaliseServerUrl(address!) });
  }

  // A pasted paragraph should not be mistaken for an invite because it happens
  // to contain eight usable letters. In front of the link stand the names of the
  // project and the person, and “TEAM-BERG” could be a code.
  const written = [...text.slice(links.length > 0 ? firstLink : 0).matchAll(WRITTEN_CODE)]
    .filter(([code, first, second]) => !saysSomethingElse(first!, second!, text.split(code).join('')))
    .map(([code]) => normaliseInviteCode(code));
  const typed = TYPED_CODE.exec(text);
  if (typed) written.push(normaliseInviteCode(typed[1]!));

  const codes = new Set([...links.map((link) => link.inviteCode), ...written].filter((code) => code !== null));
  if (codes.size > 1) return { inviteCode: null, serverUrl: null, several: true };
  const [inviteCode = null] = codes;
  return {
    inviteCode,
    serverUrl: links.find((link) => link.inviteCode === inviteCode)?.serverUrl ?? null,
  };
}
