import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { RELAY_PATH, type RelayCalls } from './calls.js';

/**
 * The door the phone company comes in through when somebody has picked up: a
 * WebSocket at /relay/<secret of this one call>. Everybody else is turned
 * away before a connection exists.
 */

/** A sentence is a few hundred characters; nobody needs to send more than this. */
const LARGEST_MESSAGE = 64 * 1024;
/** Proxies close connections nothing passes through. People on hold are quiet for long. */
const PING_EVERY_MS = 20_000;
/** Somebody who opens a connection has to say which call it is about. */
const INTRODUCE_WITHIN_MS = 10_000;

export function openRelayDoor(
  server: Server,
  relay: RelayCalls,
  log: (message: string) => void,
): { close(): void } {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: LARGEST_MESSAGE });
  const open = new Set<WebSocket>();

  function turnAway(socket: Duplex): void {
    // Also if they keep their end open: it would stay so for as long as they like.
    socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n', () => socket.destroy());
  }

  function onUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void {
    socket.on('error', () => socket.destroy());
    const path = (request.url ?? '').split('?')[0] ?? '';
    const token = path.startsWith(RELAY_PATH) ? path.slice(RELAY_PATH.length) : '';
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      turnAway(socket);
      return;
    }
    // Asked before the connection is made: a stranger does not get one.
    let line: WebSocket | null = null;
    const ear = relay.connect(token, {
      send: (text) => line?.send(text),
      close: () => (line ? line.close() : socket.destroy()),
    });
    if (!ear) {
      turnAway(socket);
      return;
    }
    socket.once('close', () => {
      if (!line) ear.closed();
    });
    sockets.handleUpgrade(request, socket, head, (connected) => {
      line = connected;
      open.add(connected);
      const ping = setInterval(() => connected.ping(), PING_EVERY_MS);
      ping.unref();
      let introduced = false;
      const introduction = setTimeout(() => {
        if (!introduced) connected.close();
      }, INTRODUCE_WITHIN_MS);
      introduction.unref();
      connected.on('message', (data, isBinary) => {
        if (isBinary) return;
        introduced = true;
        ear.message(data.toString());
      });
      connected.on('error', (error) => log(`A connection of the phone company failed: ${error.message}`));
      connected.on('close', () => {
        clearInterval(ping);
        clearTimeout(introduction);
        open.delete(connected);
        ear.closed();
      });
    });
  }

  server.on('upgrade', onUpgrade);
  return {
    close() {
      server.off('upgrade', onUpgrade);
      for (const connected of open) connected.terminate();
      sockets.close();
    },
  };
}
