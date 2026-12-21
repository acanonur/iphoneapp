/**
 * The few web pages Hane has.
 *
 * An invite is sent as an ordinary link, because that is the only kind a chat
 * app makes tappable. This is what the link opens: the code, and a button that
 * hands it to the app. It is a page rather than a redirect so that somebody who
 * does not have the app yet sees something they can use.
 */

import { buildJoinLink, normaliseInviteCode } from '../../shared/src/invite.js';

export function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!,
  );
}

const LOGO = `<svg viewBox="0 0 100 100" width="56" height="56" aria-hidden="true"><rect width="100" height="100" rx="24" fill="#231f2b"/><path fill="#4cb7b1" d="M44 44 H58 A17 17 0 0 1 75 61 V73.5 A8.5 8.5 0 0 1 58 73.5 V67 A6 6 0 0 0 52 61 H44 Z"/><rect fill="#f0704f" x="28" y="18" width="17" height="64" rx="8.5"/></svg>`;

const STYLE = `
:root { color-scheme: light dark; --bg:#faf6ef; --card:#fff; --text:#231f2b; --muted:#655e70; --accent:#c9432a; --on:#fff; --line:rgba(35,31,43,.14); }
@media (prefers-color-scheme: dark) { :root { --bg:#16131c; --card:#211d2a; --text:#f4efe8; --muted:#b0a9bb; --accent:#f0704f; --on:#1b1210; --line:rgba(244,239,232,.16); } }
* { box-sizing: border-box; }
body { margin:0; background:var(--bg); color:var(--text); font:17px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
main { max-width:34rem; margin:0 auto; padding:3rem 1.25rem 4rem; }
h1 { font:600 2rem/1.2 ui-serif, Georgia, serif; margin:1.25rem 0 .5rem; }
h2 { font:600 1.2rem/1.3 ui-serif, Georgia, serif; margin:2rem 0 .4rem; }
p, li { color:var(--muted); } strong { color:var(--text); } a { color:var(--accent); }
.code { background:var(--card); border:1px solid var(--line); border-radius:20px; padding:1.1rem; margin:1.5rem 0; text-align:center; font:600 1.9rem/1.2 ui-monospace, Menlo, monospace; letter-spacing:.08em; color:var(--text); }
.button { display:block; background:var(--accent); color:var(--on); text-decoration:none; text-align:center; font-weight:600; border-radius:14px; padding:.95rem 1rem; }
`;

/** Headers for every page: nothing runs, nothing is framed, nothing is kept. */
export const PAGE_HEADERS: Record<string, string> = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
};

/** `body` is trusted HTML; anything that came from outside is escaped before it gets here. */
export function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body><main>${LOGO}${body}</main></body>
</html>
`;
}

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
        `<h1>This invite doesn’t look right</h1>
<p>Part of the link may have been lost on the way. Ask for it to be sent again, or for the eight-character code.</p>`,
      ),
    };
  }

  const getTheApp = input.storeUrl
    ? `<a href="${escapeHtml(input.storeUrl)}">Get Hane</a> first, then come back to this page.`
    : 'Install it first, then come back to this page.';

  return {
    status: 200,
    html: page(
      'You’re invited to Hane',
      `<h1>You’re invited</h1>
<p>Someone wants to share a calendar, lists and notes with you in Hane.</p>
<p><a class="button" href="${escapeHtml(buildJoinLink({ inviteCode: code, serverUrl: input.serverUrl }))}">Open in Hane</a></p>
<p>Or open the app, choose <strong>Join with an invite</strong> and type this code:</p>
<div class="code">${code}</div>
<p>Don’t have the app yet? ${getTheApp}</p>`,
    ),
  };
}
