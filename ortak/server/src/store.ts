/**
 * Who is in a project, and how their phones prove it.
 *
 * Knows nothing about files or web frameworks, so the Node server and the
 * hosted service share it.
 */

import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Db } from './database.js';
import { normaliseInviteCode } from '../../shared/src/invite.js';
import type { Member, Space } from '../../shared/src/types.js';

export function newId(): string {
  return randomUUID();
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Invite codes are read aloud and typed in by hand, so the alphabet leaves out
 * characters that get confused with each other (0/O, 1/I/l).
 */
export function newInviteCode(): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(8);
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += alphabet[bytes[i]! % alphabet.length];
    if (i === 3) code += '-';
  }
  return code;
}

/**
 * Member inks: coral for the first person, teal for the second.
 *
 * These are the light-theme values and only a fallback. The phones assign the
 * ink themselves by join order (`memberInk` in the app's theme), so that light
 * and dark each get the right shade; what is stored here is what a client that
 * does not know better would show.
 */
const MEMBER_COLORS = ['#c9432a', '#167a78', '#6b4fb3', '#925809', '#2c6fb0', '#b0457a'];

export interface AuthenticatedUser {
  id: string;
  spaceId: string;
  name: string;
  color: string;
}

/**
 * Space, membership and token storage.
 *
 * There are no accounts. Joining a project gives a phone one random token, kept
 * here only as a hash, and that token is good for that one project: everything
 * is scoped by space_id, so it can only ever reach its own project's rows.
 */
export class Store {
  constructor(readonly db: Db) {}

  /** `given` lets a host that has to find projects by id or code choose them. */
  createSpace(
    name: string,
    baseCurrency = 'EUR',
    given: { id?: string; inviteCode?: string } = {},
  ): Space {
    const space: Space = {
      id: given.id ?? newId(),
      name,
      baseCurrency,
      rev: 0,
      createdAt: Date.now(),
    };
    const inviteCode = given.inviteCode ?? newInviteCode();
    this.db
      .prepare(
        `INSERT INTO spaces (id, name, invite_code, base_currency, rev, created_at)
         VALUES (?, ?, ?, ?, 0, ?)`,
      )
      .run(space.id, space.name, inviteCode, baseCurrency, space.createdAt);
    return space;
  }

  getSpace(spaceId: string): (Space & { inviteCode: string }) | null {
    const row = this.db.prepare('SELECT * FROM spaces WHERE id = ?').get(spaceId) as
      | {
          id: string;
          name: string;
          invite_code: string;
          base_currency: string;
          rev: number;
          created_at: number;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      inviteCode: row.invite_code,
      baseCurrency: row.base_currency,
      rev: row.rev,
      createdAt: row.created_at,
    };
  }

  renameSpace(spaceId: string, name: string): void {
    this.db.prepare('UPDATE spaces SET name = ? WHERE id = ?').run(name, spaceId);
  }

  /**
   * Forget a project and everything in it.
   *
   * The record tables, members and history all hang off the space and go with
   * it. A search index does not, so whoever keeps one clears it first.
   */
  deleteSpace(spaceId: string): void {
    this.db.prepare('DELETE FROM spaces WHERE id = ?').run(spaceId);
  }

  findSpaceByInviteCode(code: string): string | null {
    const normalized = normaliseInviteCode(code);
    if (!normalized) return null;
    const row = this.db.prepare('SELECT id FROM spaces WHERE invite_code = ?').get(normalized) as
      | { id: string }
      | undefined;
    return row?.id ?? null;
  }

  /** Replace the invite code, e.g. after it went to the wrong person. */
  setInviteCode(spaceId: string, code: string): void {
    this.db.prepare('UPDATE spaces SET invite_code = ? WHERE id = ?').run(code, spaceId);
  }

  /**
   * Adds a member and returns the one-time plaintext token for their phone.
   *
   * The token starts with the project's id. That is no secret from someone who
   * is in the project, and it lets a host that keeps every project in its own
   * database find the right one before it can check anything.
   *
   * `attempt` is what their phone calls this attempt to get in. If the answer
   * is lost on its way there, the phone tries again under the same name, and
   * gets a new token instead of becoming a second person.
   */
  addMember(spaceId: string, name: string, attempt: string | null = null): { user: Member; token: string } {
    const members = this.listMembers(spaceId);
    const token = `${spaceId}.${randomBytes(32).toString('base64url')}`;

    const again = attempt && this.memberByAttempt(attempt);
    const before = again && members.find((member) => member.id === again.id);
    if (before) {
      this.db.prepare('UPDATE users SET name = ?, token_hash = ? WHERE id = ?').run(name, hashToken(token), before.id);
      return { user: { ...before, name }, token };
    }

    const user: Member = {
      id: newId(),
      spaceId,
      name,
      color: MEMBER_COLORS[members.length % MEMBER_COLORS.length]!,
      createdAt: Date.now(),
    };
    this.db
      .prepare(
        `INSERT INTO users (id, space_id, name, color, token_hash, created_at, attempt_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(user.id, spaceId, name, user.color, hashToken(token), user.createdAt, attempt && hashToken(attempt));

    return { user, token };
  }

  /** Who got in with this attempt, as long as their phone has not shown up since. */
  memberByAttempt(attempt: string): { id: string; spaceId: string } | null {
    const row = this.db.prepare('SELECT id, space_id FROM users WHERE attempt_hash = ?').get(hashToken(attempt)) as
      | { id: string; space_id: string }
      | undefined;
    return row ? { id: row.id, spaceId: row.space_id } : null;
  }

  listMembers(spaceId: string): Member[] {
    const rows = this.db
      .prepare('SELECT id, space_id, name, color, created_at FROM users WHERE space_id = ? ORDER BY created_at')
      .all(spaceId) as {
      id: string;
      space_id: string;
      name: string;
      color: string;
      created_at: number;
    }[];
    return rows.map((r) => ({
      id: r.id,
      spaceId: r.space_id,
      name: r.name,
      color: r.color,
      createdAt: r.created_at,
    }));
  }

  renameMember(userId: string, name: string): void {
    this.db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, userId);
  }

  /** Forget a member. Their token stops working with the same stroke. */
  removeMember(userId: string): void {
    this.db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  }

  /**
   * Resolve a bearer token to its owner.
   *
   * The lookup is by hash, and the final comparison is constant-time so the
   * endpoint does not leak token bytes through response timing.
   */
  authenticate(token: string | undefined): AuthenticatedUser | null {
    if (!token) return null;
    const hash = hashToken(token);
    const row = this.db
      .prepare('SELECT id, space_id, name, color, token_hash, attempt_hash FROM users WHERE token_hash = ?')
      .get(hash) as
      | { id: string; space_id: string; name: string; color: string; token_hash: string; attempt_hash: string | null }
      | undefined;
    if (!row) return null;

    const a = Buffer.from(hash, 'hex');
    const b = Buffer.from(row.token_hash, 'hex');
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

    // Their phone has its token, so nobody has a reason to ask for another one.
    if (row.attempt_hash) this.db.prepare('UPDATE users SET attempt_hash = NULL WHERE id = ?').run(row.id);

    return { id: row.id, spaceId: row.space_id, name: row.name, color: row.color };
  }
}
