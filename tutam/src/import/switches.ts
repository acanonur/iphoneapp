/**
 * Which services the app reads itself when someone brings a link to a post.
 *
 * Reading means: one page, on the phone, at the cook's tap, without an account
 * and without getting around a wall. The terms of these services do not
 * foresee it, though, so each can be switched off here without touching
 * anything else. A link to that service is then kept as the source, and the
 * form asks for the copied text instead.
 */
export const READS = {
  /** The public page of a video. Off: only the title, from YouTube's oEmbed service. */
  youtube: true,
  /** The public page of a reel or post. */
  instagram: true,
  /** The public page of a video or photo post. */
  tiktok: true,
  /** The oEmbed service of X. */
  x: true,
};
