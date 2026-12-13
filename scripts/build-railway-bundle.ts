/**
 * Assembles the Railway deploy bundle for the tailnet node `approvals` in
 * railway-bundle: server.js (server/serve.ts with the BFF and its
 * dependencies bundled, so the image needs no install and no registry token),
 * dist/ (the Vite build), a Dockerfile and railway.toml. Run after
 * `vite build`; CI commits the result to the `railway-bundle` branch that the
 * Railway service deploys from.
 */
import { cp, mkdir, rm } from "node:fs/promises";

const OUT = "railway-bundle";
await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
await cp("dist", `${OUT}/dist`, { recursive: true });

const built = await Bun.build({
  entrypoints: ["server/serve.ts"],
  target: "bun",
  format: "esm",
  minify: true,
});
if (!built.success) {
  for (const log of built.logs) console.error(log);
  process.exit(1);
}
const [artifact] = built.outputs;
if (!artifact) throw new Error("no server bundle");
await Bun.write(`${OUT}/server.js`, artifact);

await Bun.write(
  `${OUT}/Dockerfile`,
  `FROM oven/bun:1.4.5-slim@sha256:b780593f3e10918cbdaec3d5a08d52224b9198069a65eb47812085c2ec007643
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY --chown=bun:bun server.js ./
COPY --chown=bun:bun dist ./dist
USER bun
EXPOSE 8080
CMD ["bun", "server.js"]
`,
);
await Bun.write(
  `${OUT}/railway.toml`,
  `[build]
builder = "dockerfile"

[deploy]
startCommand = "bun server.js"
healthcheckPath = "/healthz"
healthcheckTimeout = 60
restartPolicyType = "always"
`,
);
console.log(
  `railway bundle ready (${(artifact.size / 1024).toFixed(1)} KB server)`,
);
