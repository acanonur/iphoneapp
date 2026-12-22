/**
 * The open connections of one project.
 *
 * A project that nobody is talking to is put to sleep: it leaves memory, and
 * its connections stay open without it. That is what makes them free, and it
 * means nothing here may rely on being remembered. Who a connection belongs to,
 * and what that person is doing, is attached to the connection itself.
 */

import { PRESENCE_TTL_MS, type Realtime } from '../../server/src/projectApi.js';
import type { AuthenticatedUser } from '../../server/src/store.js';
import type { PresenceEntry } from '../../shared/src/types.js';

interface Attachment {
  user: AuthenticatedUser;
  presence: PresenceEntry | null;
}

const attachmentOf = (socket: WebSocket): Attachment => socket.deserializeAttachment() as Attachment;

export class Connections implements Realtime {
  /** What people without a connection said they are doing. Forgotten when the project sleeps. */
  private readonly passingBy = new Map<string, PresenceEntry>();

  constructor(private readonly ctx: DurableObjectState) {
    // Phones check that they are still connected. Answering that for them is
    // left to the runtime, which does it without waking the project.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}'));
  }

  add(socket: WebSocket, user: AuthenticatedUser): void {
    this.ctx.acceptWebSocket(socket, [user.id]);
    this.attach(socket, user, null);
    socket.send(this.roster());
  }

  userOf(socket: WebSocket): AuthenticatedUser {
    return attachmentOf(socket).user;
  }

  /** A phone has hung up, and with that has stopped whatever it was doing. */
  ended(socket: WebSocket): void {
    // It waits for a goodbye. Nobody else says one for a connection that can
    // outlast its project's sleep.
    socket.close();
    if (attachmentOf(socket)?.presence) this.broadcast(this.roster());
  }

  publishRev(_projectId: string, rev: number, exceptUserId?: string): void {
    this.broadcast(JSON.stringify({ type: 'rev', rev }), exceptUserId);
  }

  setPresence(_projectId: string, userId: string, name: string, context: string): void {
    this.note(userId, { userId, name, context, at: Date.now() });
  }

  clearPresence(_projectId: string, userId: string): void {
    this.note(userId, null);
  }

  presenceFor(): PresenceEntry[] {
    const entries = new Map(this.passingBy);
    for (const socket of this.open()) {
      const { presence } = attachmentOf(socket);
      if (presence) entries.set(presence.userId, presence);
    }
    const cutoff = Date.now() - PRESENCE_TTL_MS;
    return [...entries.values()].filter((entry) => entry.at >= cutoff);
  }

  disconnect(_projectId: string, userId: string): void {
    for (const socket of this.open(userId)) socket.close(1000);
  }

  /** Without the ones that are closing, which the runtime still lists. */
  private open(userId?: string): WebSocket[] {
    return this.ctx.getWebSockets(userId).filter((socket) => socket.readyState === WebSocket.OPEN);
  }

  private attach(socket: WebSocket, user: AuthenticatedUser, presence: PresenceEntry | null): void {
    socket.serializeAttachment({ user, presence } satisfies Attachment);
  }

  private note(userId: string, presence: PresenceEntry | null): void {
    const sockets = this.open(userId);
    for (const socket of sockets) this.attach(socket, attachmentOf(socket).user, presence);

    if (presence && sockets.length === 0) this.passingBy.set(userId, presence);
    else this.passingBy.delete(userId);
    this.broadcast(this.roster());
  }

  private roster(): string {
    return JSON.stringify({ type: 'presence', entries: this.presenceFor() });
  }

  private broadcast(message: string, exceptUserId?: string): void {
    for (const socket of this.open()) {
      if (attachmentOf(socket).user.id === exceptUserId) continue;
      try {
        socket.send(message);
      } catch {
        // Gone without a word. The phone connects again and pulls what it missed.
      }
    }
  }
}
