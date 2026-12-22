/**
 * A live connection to each shared project, for as long as the app is on screen.
 *
 * It only carries nudges ("there is something new") and presence. The data
 * itself always comes through an ordinary sync, which is what makes losing the
 * connection a non-event: reconnect, sync, carry on. It also means that where a
 * connection cannot be opened at all, trying to is enough to stay up to date.
 */

import type { Projects } from './projects.js';
import type { PresenceEntry } from './types.js';

const PING_MS = 25_000;
/** How long an answer may take before the connection counts as dead. */
const PATIENCE_MS = 10_000;
const RETRY_MS = 1_000;
const MAX_RETRY_MS = 30_000;

type Timer = ReturnType<typeof setTimeout>;

class LiveConnection {
  private socket: WebSocket | null = null;
  private ping: ReturnType<typeof setInterval> | undefined;
  private silence: Timer | undefined;
  private retry: Timer | undefined;
  private attempts = 0;

  constructor(
    private readonly projects: Projects,
    private readonly id: string,
    readonly url: string,
  ) {}

  start(): void {
    // Without waiting for the connection, so that what is new shows up at once.
    void this.projects.sync(this.id);
    this.open();
  }

  close(): void {
    clearTimeout(this.retry);
    this.hangUp();
  }

  /** Returns false if there is nobody to say it to. */
  say(message: object): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  /**
   * Is anybody still there?
   *
   * A minute in a basement, or moving from wifi to mobile data, can leave a
   * connection that looks open and carries nothing. Silence is how it gives
   * itself away, and any answer at all means that it works.
   */
  check(): void {
    if (this.silence !== undefined || !this.say({ type: 'ping' })) return;
    this.silence = setTimeout(() => this.lost(), PATIENCE_MS);
  }

  private open(): void {
    const socket = new WebSocket(this.url);
    this.socket = socket;

    socket.onopen = () => {
      if (this.attempts > 0) void this.projects.sync(this.id);
      this.attempts = 0;
      this.ping = setInterval(() => this.check(), PING_MS);
    };

    socket.onmessage = (event) => {
      this.heard();
      let message: { type?: string; rev?: unknown; entries?: unknown };
      try {
        message = JSON.parse(String(event.data)) as typeof message;
      } catch {
        return;
      }
      // What could not be sent or fetched a moment ago has a chance again.
      if (!this.projects.link(this.id).online) void this.projects.sync(this.id);
      else if (typeof message.rev === 'number') void this.projects.catchUp(this.id, message.rev);
      if (message.type === 'presence' && Array.isArray(message.entries)) {
        this.projects.setLink(this.id, { presence: message.entries as PresenceEntry[] });
      }
    };

    socket.onclose = () => this.lost();
    // Always followed by a close, but Node ends the process over it if unheard.
    socket.onerror = () => undefined;
  }

  private heard(): void {
    clearTimeout(this.silence);
    this.silence = undefined;
  }

  private lost(): void {
    this.hangUp();
    this.projects.setLink(this.id, { presence: [] });
    // Also finds out why: no reception, or not in the project any more.
    void this.projects.sync(this.id);
    this.retry = setTimeout(() => this.open(), Math.min(RETRY_MS * 2 ** this.attempts, MAX_RETRY_MS));
    this.attempts++;
  }

  private hangUp(): void {
    clearInterval(this.ping);
    this.heard();
    const { socket } = this;
    this.socket = null;
    if (!socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    try {
      socket.close();
    } catch {
      // Gone already.
    }
  }
}

export class LiveProjects {
  private readonly connections = new Map<string, LiveConnection>();
  private running = false;

  constructor(private readonly projects: Projects) {}

  /** The app is on screen. */
  start(): void {
    this.running = true;
    // Where one of them lets this phone in again, that is a change, and followed.
    for (const { id } of this.projects.all) void this.projects.knock(id);
    this.follow();
  }

  /** The app is not on screen any more. */
  stop(): void {
    this.running = false;
    for (const connection of this.connections.values()) connection.close();
    this.connections.clear();
  }

  /** Projects are shared, joined and left along the way. Call after every change. */
  follow(): void {
    if (!this.running) return;

    const wanted = new Map<string, string>();
    for (const { id } of this.projects.all) {
      const url = this.projects.link(id).shutOut ? null : this.projects.client(id)?.socketUrl();
      if (url) wanted.set(id, url);
    }

    for (const [id, connection] of this.connections) {
      if (wanted.get(id) === connection.url) {
        // A request has just failed. Whether this still works decides what next.
        if (!this.projects.link(id).online) connection.check();
        continue;
      }
      connection.close();
      this.connections.delete(id);
    }
    for (const [id, url] of wanted) {
      if (this.connections.has(id)) continue;
      const connection = new LiveConnection(this.projects, id, url);
      this.connections.set(id, connection);
      connection.start();
    }
  }

  /**
   * Say what this person is doing, so the others can see it: "shopping", or
   * nothing at all.
   */
  announce(id: string, context: string): void {
    const project = this.projects.get(id);
    if (!project || project.members.length < 2) return;
    if (this.connections.get(id)?.say({ type: 'presence', context })) return;
    this.projects
      .client(id)
      ?.presence(context)
      .then(({ entries }) => this.projects.setLink(id, { presence: entries }))
      .catch(() => undefined);
  }
}
