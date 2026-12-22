import type { Files } from '../src/documents.js';

/** A phone's storage, held in memory, that can be made to fail like one. */
export class Folder implements Files {
  readonly contents = new Map<string, string>();
  /** Characters that still fit; writing past it leaves half a file and throws. */
  space = Infinity;
  /** Stop halfway through the next write without saying so, as when the app is killed. */
  killNextWrite = false;
  readOnly = false;

  list = (): string[] => [...this.contents.keys()];

  async read(name: string): Promise<string> {
    const text = this.contents.get(name);
    if (text === undefined) throw new Error('no such file');
    return text;
  }

  write(name: string, text: string): void {
    if (this.killNextWrite) {
      this.killNextWrite = false;
      this.contents.set(name, text.slice(0, text.length / 2));
      return;
    }
    if (text.length > this.space) {
      this.contents.set(name, text.slice(0, this.space));
      throw new Error('disk full');
    }
    this.contents.set(name, text);
  }

  remove(name: string): void {
    if (this.readOnly) throw new Error('not permitted');
    this.contents.delete(name);
  }
}
