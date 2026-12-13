/**
 * Railway entrypoint (tailnet node `approvals`, behind a `ts-approvals`
 * sidecar): the same BFF handler the Vercel edge function runs, plus the SPA
 * build and the same security headers. Bundled with its dependencies into
 * one file by scripts/build-railway-bundle.ts.
 *
 * Env: PORT (8080), LISTEN_HOST (optional, e.g. :: for Railway private
 * networking), DIST_DIR (default app or bundle dist/), and the BFF's own
 * env (server/config.ts).
 */
import { join, normalize, resolve, sep } from "node:path";
import handler from "./handler";
import { securityHeaders, staticFileHeaders } from "./security";

const root = resolve(
  process.env.DIST_DIR ??
    join(import.meta.dir, import.meta.file === "serve.ts" ? "../dist" : "dist"),
);
const port = Number(process.env.PORT ?? 8080);
const hostname = process.env.LISTEN_HOST?.trim() || undefined;

const IMMUTABLE = "public, max-age=31536000, immutable";

function withSecurity(
  res: Response,
  cache?: string,
  extra: Record<string, string> = {},
): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(securityHeaders)) headers.set(k, v);
  if (cache) headers.set("cache-control", cache);
  for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
}

/** The file under root for a URL path, or null when it escapes root or is absent. */
async function fileFor(pathname: string): Promise<Bun.BunFile | null> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const target = normalize(join(root, decoded));
  if (target !== root && !target.startsWith(root + sep)) return null;
  const file = Bun.file(target);
  return (await file.exists()) && !target.endsWith(sep) ? file : null;
}

Bun.serve({
  port,
  hostname,
  async fetch(req) {
    const { pathname } = new URL(req.url);
    if (pathname === "/healthz")
      return withSecurity(Response.json({ ok: true }), "no-store");
    if (pathname === "/api" || pathname.startsWith("/api/"))
      return withSecurity(await handler(req));
    if (req.method !== "GET" && req.method !== "HEAD")
      return withSecurity(new Response("method not allowed", { status: 405 }));
    const file = pathname === "/" ? null : await fileFor(pathname);
    if (file)
      return withSecurity(
        new Response(file),
        pathname.startsWith("/assets/") ? IMMUTABLE : "no-cache",
        staticFileHeaders[pathname],
      );
    // Missing hashed assets are real 404s, not the SPA shell.
    if (pathname.startsWith("/assets/"))
      return withSecurity(new Response("not found", { status: 404 }));
    return withSecurity(
      new Response(Bun.file(join(root, "index.html"))),
      "no-cache",
    );
  },
});

console.log(`[approvals] serving ${root} on :${port}`);
