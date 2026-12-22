/**
 * One invite code, and the project it leads to.
 *
 * Every project is a database of its own, so a code cannot be looked up in
 * one. Instead the code is the name of an object that knows a single thing.
 */

import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env.js';

const KEY = 'project';

export class Invite extends DurableObject<Env> {
  /** Returns false when the code already leads somewhere else. */
  claim(projectId: string): boolean {
    const owner = this.project();
    if (owner === null) this.ctx.storage.kv.put(KEY, projectId);
    return owner === null || owner === projectId;
  }

  project(): string | null {
    return this.ctx.storage.kv.get<string>(KEY) ?? null;
  }

  async release(projectId: string): Promise<void> {
    if (this.project() === projectId) await this.ctx.storage.deleteAll();
  }
}
