/**
 * Which services the app reads itself when someone brings a link to a post.
 *
 * Reading means: the page of that one post, on the phone, at the cook's tap,
 * without an account, and no further than a login page. Whether an app may do
 * that is for the terms of each service to say, and those change. So each can
 * be switched off here, without touching anything else: a link to it is then
 * kept as the source, and the form asks for the copied text instead.
 */
export const READS = {
  /** The public page of a video. Off: only the title, from YouTube's oEmbed service. */
  youtube: true,
  /** The page for showing a public reel or post elsewhere. */
  instagram: true,
  /** The public page of a video or photo post. */
  tiktok: true,
  /** The oEmbed service of X. */
  x: true,
};

const NAMES: Record<keyof typeof READS, string> = {
  youtube: 'YouTube',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  x: 'X',
};

/** Their names, for the hint on the import card. */
export const servicesRead = (): string =>
  (Object.keys(NAMES) as (keyof typeof READS)[])
    .filter((service) => READS[service])
    .map((service) => NAMES[service])
    .join(', ');
