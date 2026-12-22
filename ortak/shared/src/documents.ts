/**
 * Keeping what a phone holds safe on that phone.
 *
 * Until somebody shares a project, the phone has the only copy of it. So a
 * write has to survive the app being closed halfway through, a full disk, and
 * whatever else phones get up to, without taking the previous version with it.
 *
 * Every save therefore writes a new file next to the old one and only then
 * tidies up, always leaving one older version behind. Loading takes the newest
 * file that reads back whole. There is no separate index that could disagree
 * with the files: what is in the folder is what there is.
 */

/** The little a folder has to be able to do. */
export interface Files {
  list(): string[];
  read(name: string): Promise<string>;
  write(name: string, text: string): void;
  remove(name: string): void;
}

export type Loaded<T> =
  | { status: 'ok'; value: T }
  /** Never saved. */
  | { status: 'missing' }
  /** There are files, but none of them can be read. They are left alone. */
  | { status: 'damaged' };

const FILE_RE = /^([a-z0-9-]+)\.(\d+)\.json$/i;

/**
 * JSON in plain ASCII.
 *
 * Reading a file back means guessing its encoding on some platforms. Text with
 * no accented letters in it reads the same whatever the guess.
 */
function encode(value: unknown): string {
  return JSON.stringify(value).replace(
    /[\u007f-\uffff]/g,
    (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

export class Documents {
  private found: Map<string, number[]> | null = null;

  constructor(private readonly files: Files) {}

  /** Versions on disk per document, oldest first. Throws if the folder cannot be read. */
  private get versions(): Map<string, number[]> {
    if (this.found) return this.found;

    const versions = new Map<string, number[]>();
    for (const file of this.files.list()) {
      const match = FILE_RE.exec(file);
      if (!match) continue;
      const known = versions.get(match[1]!) ?? [];
      known.push(Number(match[2]));
      versions.set(match[1]!, known);
    }
    for (const known of versions.values()) known.sort((a, b) => a - b);
    this.found = versions;
    return versions;
  }

  /** Names of every document that has been saved, optionally only some. */
  names(prefix = ''): string[] {
    return [...this.versions.keys()].filter((name) => name.startsWith(prefix)).sort();
  }

  async load<T>(name: string): Promise<Loaded<T>> {
    const known = this.versions.get(name) ?? [];
    if (known.length === 0) return { status: 'missing' };

    for (const version of [...known].reverse()) {
      try {
        const value: unknown = JSON.parse(await this.files.read(this.file(name, version)));
        return { status: 'ok', value: value as T };
      } catch {
        // Cut short while it was being written. The one before it is whole.
      }
    }
    return { status: 'damaged' };
  }

  /** Save a new version. Throws, with the previous one untouched, if it cannot. */
  save(name: string, value: unknown): void {
    const known = this.versions.get(name) ?? [];
    const version = (known[known.length - 1] ?? 0) + 1;
    const file = this.file(name, version);

    try {
      this.files.write(file, encode(value));
    } catch (error) {
      this.discard(file);
      throw error;
    }

    const kept = known.slice(-1);
    for (const old of known.slice(0, -1)) {
      if (!this.discard(this.file(name, old))) kept.unshift(old);
    }
    this.versions.set(name, [...kept, version]);
  }

  /** Delete a document, every version of it. */
  remove(name: string): void {
    const left = (this.versions.get(name) ?? []).filter((version) => !this.discard(this.file(name, version)));
    if (left.length > 0) this.versions.set(name, left);
    else this.versions.delete(name);
  }

  private file(name: string, version: number): string {
    return `${name}.${version}.json`;
  }

  private discard(file: string): boolean {
    try {
      this.files.remove(file);
      return true;
    } catch {
      return false;
    }
  }
}
