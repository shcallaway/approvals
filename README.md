# Approvals App

Approvals is a web inbox for human review of actions requested by agents. Review individual requests or batches, approve a selection with one passkey prompt, and manage policies, always-ask pins, temporary auto-approve modes and push notifications.

![Approvals inbox with example requests](docs/screenshots/inbox.png)
![Approvals sign-in on mobile](docs/screenshots/sign-in.png)

This repository is the React app and its same-origin backend-for-frontend (BFF). It is **not** an approval engine. It has no database and cannot execute or store agent actions. Bring a backend implementing the [Approvals Protocol](https://github.com/shcallaway/approvals-protocol) and the [app API extensions](docs/api.md) and an OpenID Connect provider that can issue access tokens accepted by that backend.

## Setup

1. Run a compatible backend. Configure it to trust your OIDC issuer and approvals token audience, and register the actual app origin and WebAuthn relying-party ID on the backend. The RP ID must match the app host or an eligible parent domain.
2. Register a confidential OIDC web client with Authorization Code, PKCE S256, `client_secret_basic`, discovery and JWKS. Enable `openid profile email offline_access` and refresh tokens. Use RFC 8707 `resource` or configure the authorization request to use `audience` for providers that bind the audience at authorization. Confirm the access token has the expected API audience.
3. Register the exact redirect URI, e.g. `http://localhost:8080/api/auth/callback` for development. Use HTTPS in production. Do not set a trailing slash on an origin or issuer.
4. Use Bun (CI uses 1.4.4). Copy `.env.example` to `.env.local`, fill in the registration and set a dedicated cookie key (`openssl rand -hex 32`). Run:

   ```sh
   bun install --frozen-lockfile
   bun run build
   bun run start
   ```

Open `http://localhost:8080` (use the literal `localhost` for secure-cookie/secure-context handling on loopback). `bun run dev` runs the Vite frontend only; the full sign-in, API and PWA flow needs the same-origin Bun server and a current build. Rebuild after changing the frontend. No GitHub token is needed to install.

| Variable | Purpose / default |
| --- | --- |
| `APP_ORIGIN` | Browser-visible app origin, including port if applicable. Default `http://localhost:8080`. |
| `GATEWAY_ORIGIN` | Backend identity origin. Default `http://localhost:8081`. |
| `GATEWAY_INTERNAL_URL` | Backend transport URL if different from its identity, e.g. private networking. Defaults to `GATEWAY_ORIGIN`; does not change the token audience. |
| `OIDC_RESOURCE_PARAMETER` | Default `resource` (RFC 8707, sent at authorization and token exchange/refresh); set to `audience` to send an authorization-only audience parameter. |
| `APPROVALS_RESOURCE` | Resource or audience identifier sent to the provider. Defaults to `<GATEWAY_ORIGIN>/approvals`. |
| `OIDC_ISSUER` | Required issuer URL, as advertised by discovery. Legacy alias: `SHERWOOD_AUTH_ISSUER`. |
| `OIDC_CLIENT_ID` | Default `approvals`; legacy alias `SHERWOOD_AUTH_CLIENT_ID`. |
| `OIDC_CLIENT_SECRET` | Required client secret. Legacy alias: `SHERWOOD_AUTH_CLIENT_SECRET`. Set the latter alone to keep the registered `/api/auth/callback/sherwood` URI; new clients use `/api/auth/callback`. |
| `OIDC_LABEL` | Public button text, default `Continue with SSO`. |
| `SESSION_COOKIE_KEY` | Required 32-byte AES key encoded as 64 hex digits. Keep it stable across deploys; changing it signs users out. |
| `PORT`, `LISTEN_HOST`, `DIST_DIR` | Bun server only. Defaults: `8080`, all interfaces, and the app build directory. Set `LISTEN_HOST=127.0.0.1` to bind just to loopback. |
| `TS_TAILNET_SUFFIX` | Optional private-network shorthand (`<network>.ts.net`): derives `https://approvals.<suffix>` and `https://gateway-api.<suffix>` when the explicit origins are unset. Register that app origin, RP ID and callback separately. |
| `APPROVALS_SCHEMA_URL` | Optional input for explicit contract refresh or a remote type check; normal CI reads the committed extension snapshot offline. |

Secrets stay on the server, not in `VITE_*` variables. Set `APP_ORIGIN` to the externally visible origin even behind a proxy. Push needs a VAPID-enabled backend and a supporting browser; on iOS install the app to the Home Screen before enabling notifications. The service worker handles Web Push but does not cache the app for offline use.

## Checks and hosting

```sh
bun run lint
bun run typecheck
bun run check:types
bun run build
bunx gui-check --ratchet
```

`bun run build` produces the static frontend and `.vercel/output` (static assets plus an Edge BFF). To make a self-contained Bun image, run `bun scripts/build-railway-bundle.ts` after building and use `railway-bundle/` as the Docker build context. CI validates both builds. Production publishing on a main-branch push is opt-in: Vercel uses Actions variables `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` and secret `VERCEL_TOKEN`; Railway bundle publication uses `PUBLISH_RAILWAY_BUNDLE=true`. Leave them unset if hosting elsewhere.

## License

[MIT](LICENSE). Bundled fonts carry their own [license notices](public/licenses/).
