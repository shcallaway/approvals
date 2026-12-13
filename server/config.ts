/**
 * BFF configuration from the server environment. Secrets (client secret,
 * cookie key) exist only here and never reach the browser.
 */

export interface Config {
  /** Public origin of this app, e.g. https://approvals.example.com */
  appOrigin: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  callbackPath: CallbackPath;
  /** 32-byte AES-GCM key for the session cookie, hex encoded. */
  cookieKey: string;
  /** Gateway API origin (identity); the Frontend API lives under /approvals/api/v1. */
  gatewayOrigin: string;
  /**
   * Where the BFF actually sends requests: gatewayOrigin, or a private URL
   * (Railway private networking) when the app runs next to the gateway and the
   * public/tailnet name isn't reachable from the container.
   */
  gatewayBase: string;
  /** RFC 8707 resource the access token is bound to. */
  resource: string;
  resourceParameter: "resource" | "audience";
}

export const CALLBACK_PATH = "/api/auth/callback";
export const LEGACY_CALLBACK_PATH = "/api/auth/callback/sherwood";
type CallbackPath = typeof CALLBACK_PATH | typeof LEGACY_CALLBACK_PATH;

export function signInLabel(): string | undefined {
  return process.env.OIDC_LABEL?.trim() || undefined;
}

function env(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) throw new Error(`missing env ${name}`);
  return value;
}

let cached: Config | null = null;

export function config(): Config {
  if (cached) return cached;
  // TS_TAILNET_SUFFIX (`<tailnet>.ts.net`): on the tailnet node the app and the
  // gateway API are `approvals.<suffix>` and `gateway-api.<suffix>`; a tailnet
  // rename is this one value. Explicit APP_ORIGIN / GATEWAY_ORIGIN still win.
  const suffix = process.env.TS_TAILNET_SUFFIX?.trim().replace(
    /^\.+|\.+$/g,
    "",
  );
  const gatewayOrigin = env(
    "GATEWAY_ORIGIN",
    suffix ? `https://gateway-api.${suffix}` : "http://localhost:8081",
  );
  const resourceParameter = env("OIDC_RESOURCE_PARAMETER", "resource");
  if (resourceParameter !== "resource" && resourceParameter !== "audience")
    throw new Error("OIDC_RESOURCE_PARAMETER must be resource or audience");
  cached = {
    appOrigin: env(
      "APP_ORIGIN",
      suffix ? `https://approvals.${suffix}` : "http://localhost:8080",
    ),
    issuer: env("OIDC_ISSUER", process.env.SHERWOOD_AUTH_ISSUER),
    clientId: env(
      "OIDC_CLIENT_ID",
      process.env.SHERWOOD_AUTH_CLIENT_ID ?? "approvals",
    ),
    clientSecret: env(
      "OIDC_CLIENT_SECRET",
      process.env.SHERWOOD_AUTH_CLIENT_SECRET,
    ),
    callbackPath:
      process.env.OIDC_CLIENT_SECRET === undefined
        ? LEGACY_CALLBACK_PATH
        : CALLBACK_PATH,
    cookieKey: env("SESSION_COOKIE_KEY"),
    gatewayOrigin,
    gatewayBase: env("GATEWAY_INTERNAL_URL", gatewayOrigin).replace(/\/+$/, ""),
    resourceParameter,
    resource: env("APPROVALS_RESOURCE", `${gatewayOrigin}/approvals`),
  };
  if (!/^[0-9a-f]{64}$/i.test(cached.cookieKey)) {
    cached = null;
    throw new Error("SESSION_COOKIE_KEY must be 32 bytes hex");
  }
  return cached;
}

export const redirectUri = (c: Config, path = c.callbackPath) =>
  `${c.appOrigin}${path}`;
