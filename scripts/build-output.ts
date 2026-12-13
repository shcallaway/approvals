/**
 * Assembles a Vercel Build Output API v3 tree in .vercel/output:
 * static/ = the Vite build, functions/api.func = the BFF as one edge
 * function, config.json = routes + security headers (CSP etc.).
 * Deployed with `vercel deploy --prebuilt` (see .github/workflows/ci.yml).
 */
import { cp, mkdir, rm } from "node:fs/promises";
import {
  securityHeaders as security,
  staticFileHeaders,
} from "../server/security";

const OUT = ".vercel/output";
await rm(OUT, { recursive: true, force: true });
await mkdir(`${OUT}/functions/api.func`, { recursive: true });
await cp("dist", `${OUT}/static`, { recursive: true });

const built = await Bun.build({
  entrypoints: ["server/handler.ts"],
  target: "browser",
  format: "esm",
  minify: true,
  conditions: ["worker", "browser"],
});
if (!built.success) {
  for (const log of built.logs) console.error(log);
  process.exit(1);
}
const [artifact] = built.outputs;
if (!artifact) throw new Error("no function bundle");
await Bun.write(`${OUT}/functions/api.func/index.js`, artifact);
await Bun.write(
  `${OUT}/functions/api.func/.vc-config.json`,
  JSON.stringify({ runtime: "edge", entrypoint: "index.js" }, null, 2),
);

const config = {
  version: 3,
  routes: [
    { src: "/(.*)", headers: security, continue: true },
    {
      src: "^/assets/(.*)$",
      headers: { "cache-control": "public, max-age=31536000, immutable" },
      continue: true,
    },
    {
      src: "^/(?!assets/|api(?:/|$)|healthz$).*",
      headers: { "cache-control": "no-cache" },
      continue: true,
    },
    // PWA files (service worker, manifest): exact content types, sw.js never cached.
    ...Object.entries(staticFileHeaders).map(([path, headers]) => ({
      src: `^${path.replaceAll(".", "\\.")}$`,
      headers,
      continue: true,
    })),
    { src: "^/healthz$", dest: "/api?__path=health" },
    { src: "^/api(?:/(.*))?$", dest: "/api?__path=$1" },
    { handle: "filesystem" },
    // Missing hashed assets are real 404s, not the SPA shell.
    { src: "^/assets/.*$", status: 404 },
    { src: "^/.*$", dest: "/index.html" },
  ],
};
await Bun.write(`${OUT}/config.json`, JSON.stringify(config, null, 2));
console.log(`build output ready (${(artifact.size / 1024).toFixed(1)} KB fn)`);
