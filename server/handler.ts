/**
 * The approvals app's server side (one Vercel edge function behind /api/*).
 *
 * - /api/auth/*: OIDC sign-in (code + PKCE, confidential client).
 * - /api/session: who is signed in, plus the CSRF token for POSTs.
 * - /api/v1/*: an allowlisted proxy to the gateway Frontend API
 *   (/approvals/api/v1/*) with the session's resource-bound access token.
 *
 * Tokens stay in the encrypted session cookie; browser JS never sees them.
 */
import {
  CALLBACK_PATH,
  type Config,
  config,
  LEGACY_CALLBACK_PATH,
  signInLabel,
} from "./config";
import {
  clearCookie,
  LOGIN_COOKIE,
  LOGIN_MAX_AGE,
  readCookie,
  setCookie,
} from "./cookies";
import {
  authorizeUrl,
  exchangeCode,
  revoke,
  TokenError,
  verifyIdToken,
} from "./oidc";
import { randomToken, safeEqual, seal, sha256b64url, unseal } from "./seal";
import {
  clearSessionCookie,
  ensureFresh,
  readSession,
  type Session,
  sessionCookie,
  UnavailableError,
  withTokens,
} from "./session";

interface LoginTx {
  state: string;
  nonce: string;
  verifier: string;
  ret: string;
}

const NO_STORE = { "cache-control": "no-store" };
const MAX_BODY = 64 * 1024;

function json(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...NO_STORE, ...headers },
  });
}

function redirect(location: string, cookies: string[] = []): Response {
  const headers = new Headers({ location, ...NO_STORE });
  for (const c of cookies) headers.append("set-cookie", c);
  return new Response(null, { status: 302, headers });
}

/** Only same-app paths, never protocol-relative or API URLs. */
function safeReturn(raw: string | null): string {
  if (!raw?.startsWith("/") || raw.startsWith("//")) return "/";
  if (raw.startsWith("/api") || raw.includes("\\")) return "/";
  return raw.slice(0, 512);
}

/** POSTs must come from our own pages: exact Origin plus Fetch Metadata. */
function sameOriginPost(req: Request): boolean {
  const c = config();
  if (req.headers.get("origin") !== c.appOrigin) return false;
  const site = req.headers.get("sec-fetch-site");
  return site === null || site === "same-origin";
}

function sameOriginRead(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  return site === null || site === "same-origin" || site === "none";
}

// ---- auth -----------------------------------------------------------------------

async function login(url: URL): Promise<Response> {
  const c = config();
  const tx: LoginTx = {
    state: randomToken(),
    nonce: randomToken(),
    verifier: randomToken(48),
    ret: safeReturn(url.searchParams.get("return")),
  };
  const location = await authorizeUrl(c, {
    state: tx.state,
    nonce: tx.nonce,
    challenge: await sha256b64url(tx.verifier),
  });
  // Lax, not Strict: the callback can arrive at the end of a redirect chain
  // that started in the mail client (magic link).
  return redirect(location, [
    setCookie(LOGIN_COOKIE, await seal(c.cookieKey, LOGIN_COOKIE, tx), {
      maxAge: LOGIN_MAX_AGE,
      sameSite: "Lax",
    }),
  ]);
}

async function callback(
  req: Request,
  url: URL,
  callbackPath: Config["callbackPath"],
): Promise<Response> {
  const c = config();
  const clearLogin = clearCookie(LOGIN_COOKIE, "Lax");
  const fail = (reason: string) =>
    redirect(`/?auth_error=${encodeURIComponent(reason)}`, [clearLogin]);
  const tx = await unseal<LoginTx>(
    c.cookieKey,
    LOGIN_COOKIE,
    readCookie(req, LOGIN_COOKIE),
  );
  const state = url.searchParams.get("state") ?? "";
  if (!tx || !safeEqual(state, tx.state)) return fail("state");
  const error = url.searchParams.get("error");
  if (error) return fail(error === "access_denied" ? "denied" : "provider");
  const code = url.searchParams.get("code");
  if (!code) return fail("provider");
  try {
    const tokens = await exchangeCode(c, code, tx.verifier, callbackPath);
    if (!tokens.id_token) return fail("provider");
    const claims = await verifyIdToken(c, tokens.id_token, tx.nonce);
    const session = withTokens(
      {
        v: 1,
        sub: claims.sub,
        email: claims.email ?? null,
        name: claims.name ?? null,
        at: "",
        atExp: 0,
        rt: null,
        csrf: randomToken(),
        iat: Math.floor(Date.now() / 1000),
      },
      tokens,
    );
    return redirect(tx.ret, [clearLogin, await sessionCookie(session)]);
  } catch (err) {
    console.warn(
      "[bff] sign-in failed",
      err instanceof TokenError ? err.message : (err as Error).message,
    );
    return fail("exchange");
  }
}

async function sessionInfo(req: Request): Promise<Response> {
  const label = signInLabel();
  const s = await readSession(req);
  if (!s) return json({ error: "unauthenticated", signInLabel: label }, 401);
  // Renew early here so the data calls that follow rarely need to.
  const fresh = await ensureFresh(s, 300);
  if (!fresh)
    return json({ error: "unauthenticated", signInLabel: label }, 401, {
      "set-cookie": clearSessionCookie(),
    });
  const headers: Record<string, string> = {};
  if (fresh.updated) headers["set-cookie"] = await sessionCookie(fresh.session);
  return json(
    {
      user: { email: fresh.session.email, name: fresh.session.name },
      csrf: fresh.session.csrf,
      signInLabel: label,
    },
    200,
    headers,
  );
}

async function logout(req: Request): Promise<Response> {
  const s = await readSession(req);
  if (!sameOriginPost(req)) return json({ error: "forbidden origin" }, 403);
  if (s && !csrfOk(req, s)) return json({ error: "invalid csrf token" }, 403);
  if (s?.rt) await revoke(config(), s.rt);
  return json({ ok: true }, 200, { "set-cookie": clearSessionCookie() });
}

function csrfOk(req: Request, s: Session): boolean {
  const token = req.headers.get("x-csrf-token") ?? "";
  return safeEqual(token, s.csrf);
}

// ---- gateway proxy --------------------------------------------------------------

const ID = "[A-Za-z0-9_.:-]{1,100}";
const SLUG = "[a-z0-9][a-z0-9-]{0,63}";
const GET_ROUTES = [
  "/requests",
  `/requests/${ID}`,
  `/batches/${ID}`,
  "/passkeys",
  "/policies",
  "/push/vapid-key",
  "/push/subscriptions",
  "/auto-approve",
  "/pins",
  `/pins/${SLUG}`,
].map((p) => new RegExp(`^${p}$`));
const POST_ROUTES = [
  "/step-up/options",
  "/passkeys/options",
  "/passkeys",
  `/passkeys/${ID}/delete`,
  `/requests/${ID}/(options|decision)`,
  `/batches/${ID}/(options|decision)`,
  "/decisions(/options)?",
  `/policies/${SLUG}`,
  "/push/subscriptions",
  "/push/subscriptions/delete",
  "/push/test",
  "/auto-approve",
  `/auto-approve/${ID}/revoke`,
  "/pins",
].map((p) => new RegExp(`^${p}$`));
const QUERY_KEYS = ["status", "limit"];

async function proxy(req: Request, url: URL, path: string): Promise<Response> {
  const c = config();
  const method = req.method;
  const routes = method === "GET" ? GET_ROUTES : POST_ROUTES;
  if (
    (method !== "GET" && method !== "POST") ||
    !routes.some((r) => r.test(path))
  )
    return json({ error: "not found" }, 404);
  if (method === "GET" && !sameOriginRead(req))
    return json({ error: "forbidden" }, 403);

  const s = await readSession(req);
  if (!s) return json({ error: "unauthenticated" }, 401);
  if (method === "POST") {
    if (!sameOriginPost(req)) return json({ error: "forbidden origin" }, 403);
    if (!csrfOk(req, s)) return json({ error: "invalid csrf token" }, 403);
  }
  const fresh = await ensureFresh(s, 30);
  if (!fresh)
    return json({ error: "unauthenticated" }, 401, {
      "set-cookie": clearSessionCookie(),
    });

  let body: string | undefined;
  if (method === "POST") {
    body = await req.text();
    if (body.length > MAX_BODY) return json({ error: "body too large" }, 413);
    if (body === "") body = "{}";
  }
  const target = new URL(`${c.gatewayBase}/approvals/api/v1${path}`);
  for (const k of QUERY_KEYS) {
    const v = url.searchParams.get(k);
    if (v !== null) target.searchParams.set(k, v);
  }
  const call = (session: Session) =>
    fetch(target, {
      method,
      body,
      headers: {
        authorization: `Bearer ${session.at}`,
        accept: "application/json",
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        // The page origin the WebAuthn ceremony runs on (gateway allowlist).
        "x-approvals-origin": c.appOrigin,
      },
      redirect: "manual",
    });
  let current = fresh;
  let upstream = await call(current.session);
  if (upstream.status === 401) {
    // The gateway rejected a token we thought was valid (clock skew, key
    // rotation, revoked access token). Renew once and retry before giving up.
    console.warn("[bff] upstream 401, forcing refresh", path);
    const forced = await ensureFresh(current.session, 0, c, true);
    if (forced) {
      current = forced;
      upstream = await call(current.session);
    }
  }
  const headers = new Headers({
    "content-type": upstream.headers.get("content-type") ?? "application/json",
    ...NO_STORE,
  });
  if (upstream.status === 401) {
    headers.append("set-cookie", clearSessionCookie());
    return new Response(JSON.stringify({ error: "unauthenticated" }), {
      status: 401,
      headers,
    });
  }
  if (current.updated)
    headers.append("set-cookie", await sessionCookie(current.session));
  return new Response(await upstream.arrayBuffer(), {
    status: upstream.status,
    headers,
  });
}

// ---- entry ----------------------------------------------------------------------

/** Path below /api. The route passes it as ?__path= (Build Output API rewrite). */
function apiPath(url: URL): string {
  const raw = url.searchParams.get("__path");
  if (raw !== null) return `/${raw}`;
  return url.pathname.replace(/^\/api(?=\/|$)/, "") || "/";
}

export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const path = apiPath(url);
  try {
    if (path === "/health") return json({ ok: true });
    if (req.method === "GET" && path === "/auth/login") return await login(url);
    const fullPath = `/api${path}`;
    if (
      req.method === "GET" &&
      (fullPath === CALLBACK_PATH || fullPath === LEGACY_CALLBACK_PATH)
    )
      return await callback(req, url, fullPath);
    if (req.method === "POST" && path === "/auth/logout")
      return await logout(req);
    if (req.method === "GET" && path === "/session")
      return await sessionInfo(req);
    if (path.startsWith("/v1/")) return await proxy(req, url, path.slice(3));
    return json({ error: "not found" }, 404);
  } catch (err) {
    if (err instanceof UnavailableError)
      return json({ error: "unavailable" }, 503);
    console.error("[bff] error", (err as Error).message);
    return json({ error: "server error" }, 500);
  }
}
