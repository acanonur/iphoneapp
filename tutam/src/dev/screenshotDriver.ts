/**
 * Development only: how scripts/store-screenshots.mjs chooses the screen the app
 * is showing.
 *
 * Following a tutam:// link from outside the app makes iOS ask "Open in Tutam?"
 * every time, and no script can answer that. So the script runs a small server on
 * this Mac, and the app asks it what to show, every 400 ms. The server answers
 * `{ "n": 3, "path": "/make" }`; a new `n` is a new request. When the screen is
 * up, the app calls `/ack?n=3`, so the script knows it can take the picture.
 *
 * This file is plain logic so that it can be tested. ScreenshotDriver.tsx joins
 * it to storage, the network and the router.
 */

export interface DriverDeps {
  /** Address of the script's server, or null when the script has not switched this on. */
  readServer: () => Promise<string | null>;
  getJson: (url: string) => Promise<unknown>;
  /** Shows the screen at `path` and resolves once it is up. */
  show: (path: string) => Promise<void>;
  wait: (ms: number) => Promise<void>;
}

export const POLL_MS = 400;

function parseCommand(value: unknown): { n: number; path: string } | null {
  if (typeof value !== 'object' || value === null) return null;
  const { n, path } = value as { n?: unknown; path?: unknown };
  return typeof n === 'number' && typeof path === 'string' && path !== '' ? { n, path } : null;
}

/** Starts listening, and returns a function that stops it. Does nothing unless the script switched it on. */
export function startScreenshotDriver(deps: DriverDeps): () => void {
  let stopped = false;

  void (async () => {
    let server: string | null = null;
    try {
      server = await deps.readServer();
    } catch {
      server = null;
    }
    if (!server) return;

    let last = 0;
    while (!stopped) {
      try {
        const command = parseCommand(await deps.getJson(`${server}/command`));
        // Only a request newer than the last one counts, so a repeat is never acted on twice.
        if (command && command.n > last) {
          last = command.n;
          await deps.show(command.path);
          await deps.getJson(`${server}/ack?n=${command.n}`);
        }
      } catch {
        // The script is not listening yet, or any more: ask again.
      }
      await deps.wait(POLL_MS);
    }
  })();

  return () => {
    stopped = true;
  };
}
