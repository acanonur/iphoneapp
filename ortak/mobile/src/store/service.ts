/**
 * Where shared projects are kept.
 *
 * Decided when the app is built (see app.config.js) and never asked for: no one
 * using Mandalina should have to know that there is such a thing as a server. A
 * build without an address is a complete app for one person; it just cannot
 * invite anybody.
 */

import Constants from 'expo-constants';
import { normaliseServerUrl } from '../../../shared/src/invite.js';

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, unknown>;
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export const serviceUrl: string | null = normaliseServerUrl(text(extra.defaultServerUrl));

/** The privacy policy is served by the same service. */
export const privacyUrl: string | null = serviceUrl && `${serviceUrl}/privacy`;

/**
 * What a private server may ask new projects for. Only ever sent to the server
 * it belongs to, never to one that came with somebody's invite.
 */
export function signupSecretFor(serverUrl: string): string | undefined {
  return serverUrl === serviceUrl ? text(extra.signupSecret) || undefined : undefined;
}
