/** Cookie helpers. Both cookies are __Host- (Secure, Path=/, no Domain). */

export const SESSION_COOKIE = "__Host-approvals-session";
/** Short-lived OIDC transaction (state, nonce, PKCE verifier, return path). */
export const LOGIN_COOKIE = "__Host-approvals-login";

/** Sliding: idle time after which the session ends (renewed with every token refresh). */
export const SESSION_MAX_AGE = 7 * 24 * 60 * 60;
/** Hard cap since sign-in, however active (matches the 30 d refresh token). */
export const SESSION_ABSOLUTE_MAX_AGE = 30 * 24 * 60 * 60;
export const LOGIN_MAX_AGE = 10 * 60;

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

export function setCookie(
  name: string,
  value: string,
  opts: { maxAge: number; sameSite: "Strict" | "Lax" },
): string {
  return `${name}=${value}; Path=/; Max-Age=${opts.maxAge}; HttpOnly; Secure; SameSite=${opts.sameSite}`;
}

export function clearCookie(name: string, sameSite: "Strict" | "Lax"): string {
  return `${name}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=${sameSite}`;
}
