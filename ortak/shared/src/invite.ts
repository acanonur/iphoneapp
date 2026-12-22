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
 * of Hane sent as the invite itself, so it has to go on being understood.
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
    ? `Join ${project} on Hane${from ? ` — ${from} invited you` : ''}.`
    : `Join me on Hane${from ? ` — ${from}` : ''}.`;

  if (input.page === false) {
    return [
      opening,
      '',
      'Open Hane and choose “Join with an invite”, then paste this:',
      buildJoinLink(input),
      ...(input.byHand === false ? [] : ['', `Or type the code by hand: ${code}`]),
    ].join('\n');
  }

  return [
    opening,
    '',
    buildInviteLink(input),
    ...(input.byHand === false ? [] : ['', `Or open Hane, choose “Join with an invite” and type ${code}`]),
  ].join('\n');
}

/**
 * Read an invite out of whatever someone pasted.
 *
 * Accepts an invite page, an app link, a whole forwarded message with either
 * somewhere in it, or a bare code. Either field may come back null: a bare code
 * carries no server, and a link missing its code is still worth the address it
 * has.
 */
export function parseJoinInput(raw: string): JoinDetails {
  const text = raw.trim();
  if (!text) return { inviteCode: null, serverUrl: null };

  const link = /ortak:\/\/join\?[^\s<>"']+/i.exec(text);
  if (link) {
    const query = link[0].slice(link[0].indexOf('?') + 1);
    const params = new URLSearchParams(query);
    return {
      inviteCode: normaliseInviteCode(params.get('code') ?? ''),
      serverUrl: normaliseServerUrl(params.get('server') ?? ''),
    };
  }

  const page = /(https?:\/\/[^\s<>"']+?)\/j\/([a-z0-9-]+)/i.exec(text);
  if (page) {
    return {
      inviteCode: normaliseInviteCode(page[2]!),
      serverUrl: normaliseServerUrl(page[1]!),
    };
  }

  // No link: treat the text as a code, but only if it is plausibly one. A
  // pasted paragraph should not be mistaken for an invite because it happens to
  // contain eight usable letters.
  const looksLikeACode = /^[A-Za-z0-9\s-]{8,20}$/.test(text);
  return {
    inviteCode: looksLikeACode ? normaliseInviteCode(text) : null,
    serverUrl: null,
  };
}
