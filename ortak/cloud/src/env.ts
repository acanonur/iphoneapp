import type { Invite } from './invite.js';
import type { Project } from './project.js';

/** What the service is given to work with. See wrangler.jsonc. */
export interface Env {
  /** One database for each shared project. */
  PROJECTS: DurableObjectNamespace<Project>;
  /** Which project an invite code leads to. */
  INVITES: DurableObjectNamespace<Invite>;
  /** Slows down whoever keeps starting and joining projects. */
  NEWCOMERS: RateLimit;

  /** Part of the world that new projects are kept in, or empty for wherever is nearest. */
  REGION?: '' | 'eu' | 'us';
  /** Where to get the app, once it is in a store. */
  STORE_URL?: string;
  CONTACT_NAME?: string;
  CONTACT_EMAIL?: string;
  /** When set, only an app built with the same secret can start or join projects. */
  SIGNUP_SECRET?: string;
}
