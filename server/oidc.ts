/**
 * OIDC sign-in with a confidential client:
 * authorization code + PKCE (S256), client_secret_basic, and an access token
 * bound to the Approvals API resource (RFC 8707).
 */
import { createRemoteJWKSet, jwtVerify } from "jose";
import { type Config, redirectUri } from "./config";

interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  revocation_endpoint?: string;
}

export const SCOPES = "openid profile email offline_access";

let discovery: Promise<Discovery> | null = null;
let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

export function discover(c: Config): Promise<Discovery> {
  if (!discovery) {
    discovery = fetch(`${c.issuer}/.well-known/openid-configuration`)
      .then(async (res) => {
        if (!res.ok) throw new Error(`discovery failed: ${res.status}`);
        const d = (await res.json()) as Discovery;
        if (d.issuer !== c.issuer) throw new Error("issuer mismatch");
        return d;
      })
      .catch((err) => {
        discovery = null;
        throw err;
      });
  }
  return discovery;
}

export interface TokenSet {
  access_token: string;
  expires_in?: number;
  refresh_token?: string;
  id_token?: string;
  token_type?: string;
}

export class TokenError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`token endpoint ${status} ${code}`);
  }
}

async function tokenRequest(
  c: Config,
  params: Record<string, string>,
): Promise<TokenSet> {
  const d = await discover(c);
  const basic = btoa(
    `${encodeURIComponent(c.clientId)}:${encodeURIComponent(c.clientSecret)}`,
  );
  const res = await fetch(d.token_endpoint, {
    method: "POST",
    headers: {
      authorization: `Basic ${basic}`,
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    },
    body: new URLSearchParams(params),
  });
  const body = (await res.json().catch(() => ({}))) as TokenSet & {
    error?: string;
  };
  if (!res.ok || !body.access_token)
    throw new TokenError(res.status, body.error ?? "invalid_response");
  return body;
}

export async function authorizeUrl(
  c: Config,
  t: { state: string; nonce: string; challenge: string },
): Promise<string> {
  const d = await discover(c);
  const url = new URL(d.authorization_endpoint);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: c.clientId,
    redirect_uri: redirectUri(c),
    scope: SCOPES,
    state: t.state,
    nonce: t.nonce,
    code_challenge: t.challenge,
    code_challenge_method: "S256",
    [c.resourceParameter]: c.resource,
  }).toString();
  return url.toString();
}

export function exchangeCode(
  c: Config,
  code: string,
  verifier: string,
  callbackPath: Config["callbackPath"],
): Promise<TokenSet> {
  return tokenRequest(c, {
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri(c, callbackPath),
    code_verifier: verifier,
    ...(c.resourceParameter === "resource" ? { resource: c.resource } : {}),
  });
}

export function refresh(c: Config, refreshToken: string): Promise<TokenSet> {
  return tokenRequest(c, {
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    ...(c.resourceParameter === "resource" ? { resource: c.resource } : {}),
  });
}

export interface IdClaims {
  sub: string;
  email?: string;
  name?: string;
}

export async function verifyIdToken(
  c: Config,
  idToken: string,
  nonce: string,
): Promise<IdClaims> {
  const d = await discover(c);
  jwks ??= createRemoteJWKSet(new URL(d.jwks_uri));
  const { payload } = await jwtVerify(idToken, jwks, {
    issuer: c.issuer,
    audience: c.clientId,
  });
  if (payload.nonce !== nonce) throw new Error("nonce mismatch");
  if (!payload.sub) throw new Error("missing sub");
  return {
    sub: payload.sub,
    email: typeof payload.email === "string" ? payload.email : undefined,
    name: typeof payload.name === "string" ? payload.name : undefined,
  };
}

/** Best-effort refresh token revocation on sign-out. */
export async function revoke(c: Config, refreshToken: string): Promise<void> {
  const d = await discover(c).catch(() => null);
  if (!d?.revocation_endpoint) return;
  const basic = btoa(
    `${encodeURIComponent(c.clientId)}:${encodeURIComponent(c.clientSecret)}`,
  );
  await fetch(d.revocation_endpoint, {
    method: "POST",
    headers: {
      authorization: `Basic ${basic}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      token: refreshToken,
      token_type_hint: "refresh_token",
    }),
  }).catch(() => undefined);
}
