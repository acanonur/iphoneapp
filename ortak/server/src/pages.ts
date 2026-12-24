/** The few web pages Mandalina has. The privacy policy is in privacy.ts. */

import { buildJoinLink, normaliseInviteCode } from '../../shared/src/invite.js';

export function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!,
  );
}

/** The mark from the app's icon, without a ground, because it stands on the roof. From scripts/make-icons.py. */
const LOGO = `<svg viewBox="16.6 12.3 67.6 75.7" width="64" height="72" aria-hidden="true"><path fill="#ff922b" d="M27.38 40A3 3 0 0 1 31.32 40.26L35.78 44.72A8.8 8.8 0 0 0 44.77 46.85A64.6 64.6 0 0 0 54.59 42.67A3 3 0 0 1 58.75 44.17A46.32 46.32 0 0 1 56.56 84.37A7 7 0 0 1 50.61 87.99A33 27.6 0 0 1 27.38 40Z"/><path fill="#ffd45c" d="M68.83 36.92A33.8 28.6 0 0 1 70.08 84.15A4.2 4.2 0 0 1 63.95 79.15A50.92 50.92 0 0 0 62.93 42.23A4.2 4.2 0 0 1 68.83 36.92Z"/><path fill="#b3c750" d="M39.03 41.47L29.03 31.47A4.2 4.2 0 0 1 34.97 25.53L41.93 32.49A46 46 0 0 1 75.88 12.31A1.3 1.3 0 0 1 77.14 14.22A60 60 0 0 1 43.32 42.49A4.2 4.2 0 0 1 39.03 41.47Z"/></svg>`;

/** The colours of the app's own theme, with the fonts of whatever opens the page. */
const STYLE = `
:root { color-scheme: light dark; --paper:#f7f3ea; --card:#fff; --text:#231f2b; --muted:#605966; --roof:#593062; --accent:#60356a; --link:#60356a; }
@media (prefers-color-scheme: dark) { :root { --paper:#151116; --card:#251f27; --text:#f6f3ee; --muted:#b9afbb; --roof:#43234b; --accent:#9351a2; --link:#e2b7ec; } }
* { box-sizing: border-box; }
body { margin:0; background:var(--paper); color:var(--text); font:17px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
header { background:var(--roof); color:#fff; border-radius:0 0 28px 28px; padding:2rem 0 1.6rem; }
header > div, main { max-width:34rem; margin:0 auto; padding:0 1.25rem; }
main { padding-top:.6rem; padding-bottom:4rem; }
h1 { font-size:2.1rem; line-height:1.15; font-weight:800; letter-spacing:-.02em; margin:1rem 0 0; }
h2 { font-size:1.25rem; line-height:1.3; font-weight:700; margin:2rem 0 .4rem; }
p, li { color:var(--muted); } strong { color:var(--text); } a { color:var(--link); }
.code { background:var(--card); border-radius:20px; padding:1.1rem; margin:1.5rem 0; text-align:center; font-size:2rem; line-height:1.2; font-weight:800; letter-spacing:.06em; color:var(--text); }
.button { display:block; background:var(--accent); color:#fff; text-decoration:none; text-align:center; font-weight:700; border-radius:16px; padding:.95rem 1rem; }
`;

/** Who to write to. Told to the server when it is set up, and never kept in the code. */
export interface Contact {
  name: string | null;
  email: string | null;
}

export function mailTo(email: string): string {
  return `<a href="mailto:${escapeHtml(encodeURI(email))}">${escapeHtml(email)}</a>`;
}

/** Headers for every page: nothing runs, nothing is framed, nothing is kept. */
export const PAGE_HEADERS: Record<string, string> = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
};

/** `body` is trusted HTML; anything that came from outside is escaped before it gets here. */
export function page(title: string, heading: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#593062" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#43234b" media="(prefers-color-scheme: dark)">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body><header><div>${LOGO}<h1>${escapeHtml(heading)}</h1></div></header><main>${body}</main></body>
</html>
`;
}

/** The front door, and the page the App Store asks for where people can get help. */
export function homePage(input: { contact: Contact; storeUrl?: string | null }): string {
  const { email } = input.contact;
  return page(
    'Mandalina',
    'Mandalina',
    `<p>A calendar, to-do lists and notes. For yourself, and for what you do with others.</p>
${input.storeUrl ? `<p><a class="button" href="${escapeHtml(input.storeUrl)}">Get Mandalina</a></p>` : ''}
<h2>Were you invited?</h2>
<p>Open the link you were sent on your phone. Or open Mandalina, choose <strong>Join with an invite</strong> and type the code.</p>
<h2>Help</h2>
<p>${
      email
        ? `Is something not working, or is there something you would like to know? Write to ${mailTo(email)}.`
        : 'Is something not working? Ask the person who runs this server.'
    }</p>
<p><a href="privacy">Privacy policy</a></p>`,
  );
}

/**
 * What an invite link opens.
 *
 * An invite is sent as an ordinary link, because that is the only kind a chat
 * app makes tappable. Behind it is the code, and a button that hands it to the
 * app. It is a page rather than a redirect so that somebody who does not have
 * the app yet sees something they can use.
 */
export function invitePage(input: { code: string; serverUrl: string; storeUrl?: string | null }): {
  status: number;
  html: string;
} {
  const code = normaliseInviteCode(input.code);
  if (!code) {
    return {
      status: 404,
      html: page(
        'Invite not found',
        'This invite doesn’t look right',
        `<p>Part of the link may have been lost on the way. Ask for it to be sent again, or for the eight-character code.</p>`,
      ),
    };
  }

  const getTheApp = input.storeUrl
    ? `<a href="${escapeHtml(input.storeUrl)}">Get Mandalina</a> first, then come back to this page.`
    : 'Install it first, then come back to this page.';

  return {
    status: 200,
    html: page(
      'You’re invited to Mandalina',
      'You’re invited',
      `<p>Someone wants to share a calendar, lists and notes with you in Mandalina.</p>
<p><a class="button" href="${escapeHtml(buildJoinLink({ inviteCode: code, serverUrl: input.serverUrl }))}">Open in Mandalina</a></p>
<p>Or open the app, choose <strong>Join with an invite</strong> and type this code:</p>
<div class="code">${code}</div>
<p>Don’t have the app yet? ${getTheApp}</p>
<p><a href="../privacy">Privacy policy</a></p>`,
    ),
  };
}
