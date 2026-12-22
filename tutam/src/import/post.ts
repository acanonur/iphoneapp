/**
 * What the readers of the four services have in common: they get the address of
 * a post, load its page through the function they are given, and return its
 * words.
 */

/** One page from the internet. */
export interface Page {
  /** Where the request ended up, after redirects. */
  url: string;
  status: number;
  /** Empty when the address leads to something that is not text: a picture, a video. */
  text: string;
}

/**
 * Loads a page; throws when the phone is offline or nobody answers. `language` is "en", "tr" or "de". With `isThere`
 * the way ends at the first address it accepts, and the page there is not loaded.
 */
export type LoadPage = (address: string, language?: string, isThere?: (url: string) => boolean) => Promise<Page>;

/** Why there is nothing to read. */
export type Refusal =
  /** The service wants an account, or does not let apps read. */
  | 'closed'
  /** Deleted, private, or never there. */
  | 'gone'
  /** The post opened, but it has no words. */
  | 'empty';

export interface Post {
  /** The title of a video; empty where posts have none. */
  title: string;
  text: string;
  /** Where the post lives, when a short link led there. */
  address?: string;
  /** Links in the text that hide where they lead, so that only opening them tells. */
  links?: string[];
  /** The service handed out the title and kept the words to itself. */
  closed?: boolean;
  /** Only the beginning of a long post is handed out. */
  cut?: boolean;
  /** The words are a machine's translation, not the author's. */
  translated?: boolean;
}

export interface PostReader {
  /** The post's address in its plain form, or null when the link leads to something else on that service. */
  address(link: string): string | null;
  read(address: string, load: LoadPage): Promise<Post | Refusal>;
}
