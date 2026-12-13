/** The session lives entirely in an encrypted, httpOnly cookie (no DB). */
import { type Config, config } from "./config";
import {
  clearCookie,
  readCookie,
  SESSION_ABSOLUTE_MAX_AGE,
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  setCookie,
} from "./cookies";
import { refresh, TokenError, type TokenSet } from "./oidc";
import { seal, unseal } from "./seal";

export interface Session {
  v: 1;
  sub: string;
  email: string | null;
  name: string | null;
  /** Resource-bound access token for the gateway (JWT, ~15 min). */
  at: string;
  /** Access token expiry, epoch seconds. */
  atExp: number;
  rt: string | null;
  /** CSRF token the SPA echoes in x-csrf-token on every POST. */
  csrf: string;
  /** Sign-in time, epoch seconds; sessions end after SESSION_ABSOLUTE_MAX_AGE. */
  iat: number;
  /**
   * Last token renewal, epoch seconds (sliding window: an idle session ends
   * after SESSION_MAX_AGE). Cookies from before this field fall back to iat.
   */
  seen?: number;
}

const now = () => Math.floor(Date.now() / 1000);

export async function readSession(req: Request): Promise<Session | null> {
  const c = config();
  const s = await unseal<Session>(
    c.cookieKey,
    SESSION_COOKIE,
    readCookie(req, SESSION_COOKIE),
  );
  if (s?.v !== 1 || now() > expiresAt(s)) return null;
  return s;
}

/** Idle for SESSION_MAX_AGE ends the session; so does SESSION_ABSOLUTE_MAX_AGE since sign-in. */
function expiresAt(s: Session): number {
  return Math.min(
    (s.seen ?? s.iat) + SESSION_MAX_AGE,
    s.iat + SESSION_ABSOLUTE_MAX_AGE,
  );
}

export async function sessionCookie(s: Session): Promise<string> {
  const c = config();
  const remaining = Math.max(0, expiresAt(s) - now());
  return setCookie(SESSION_COOKIE, await seal(c.cookieKey, SESSION_COOKIE, s), {
    maxAge: remaining,
    sameSite: "Strict",
  });
}

export const clearSessionCookie = () => clearCookie(SESSION_COOKIE, "Strict");

export function withTokens(s: Session, t: TokenSet): Session {
  return {
    ...s,
    at: t.access_token,
    atExp: now() + (t.expires_in ?? 900),
    rt: t.refresh_token ?? s.rt,
    seen: now(),
  };
}

/**
 * Returns the session with an access token valid for at least `minTtl`
 * seconds, refreshing it when needed (or always with `force`). `updated` is
 * true when the cookie must be rewritten.
 *
 * null means the session is really over (no refresh token, or the auth
 * service rejected it with a 4xx such as invalid_grant): clear the cookie and
 * sign in again. A transient failure (network, 5xx, 429) throws instead, so
 * the caller answers 503 and keeps the cookie: the next request retries.
 */
export async function ensureFresh(
  s: Session,
  minTtl: number,
  c: Config = config(),
  force = false,
): Promise<{ session: Session; updated: boolean } | null> {
  if (!force && s.atExp - now() > minTtl) return { session: s, updated: false };
  if (!s.rt) {
    console.warn("[bff] session ended: no refresh token");
    return null;
  }
  try {
    return { session: withTokens(s, await refresh(c, s.rt)), updated: true };
  } catch (err) {
    if (
      err instanceof TokenError &&
      err.status >= 400 &&
      err.status < 500 &&
      err.status !== 429
    ) {
      console.warn("[bff] session ended: refresh rejected", err.message);
      return null;
    }
    console.warn("[bff] refresh unavailable", (err as Error).message);
    throw new UnavailableError();
  }
}

export class UnavailableError extends Error {
  constructor() {
    super("auth service unavailable");
  }
}
