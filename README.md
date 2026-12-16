# Approvals App

Approvals App is a web inbox for people who review requests from agents.

[![CI](https://github.com/shcallaway/approvals-app/actions/workflows/ci.yml/badge.svg)](https://github.com/shcallaway/approvals-app/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

![Approvals inbox with example requests](docs/screenshots/inbox.png)

[Open the live sign-in page](https://approvals.sherwoodcallaway.com).

## Install

Clone the repository and install dependencies with Bun. You do not need a GitHub token.

```sh
git clone https://github.com/shcallaway/approvals-app.git
cd approvals-app
bun install --frozen-lockfile
```

To sign in locally, follow the [setup guide](docs/setup.md) to configure your backend and identity provider, then run `bun run build && bun run start` and open `http://localhost:8080`.

## Usage

- Sign in through your identity provider. See the [mobile sign-in screen](docs/screenshots/sign-in.png).
- Open a pending request to review what the agent asked to do, then approve or deny it.
- Open a batch and choose which actions to approve. When the server requires a passkey, one prompt covers the selection.
- Manage review policies, pin actions to always ask, turn on temporary auto-approval, or subscribe to push notifications.

## How it works

The React app talks to a backend on the same origin, which handles sign-in and calls your approvals server. The server implements the [Approvals Protocol](https://github.com/shcallaway/approvals-protocol) and the [app API extensions](docs/api.md).

## Limitations

- The app has no database and cannot store or execute agent actions. Full use requires a compatible approvals backend and OpenID Connect provider.
- The app does not work offline. Push needs a compatible backend and browser; on iOS, add the app to your Home Screen first.

## Configuration

| Variable | Purpose |
| --- | --- |
| `APP_ORIGIN`, `GATEWAY_ORIGIN` | Browser-facing app origin and approvals server identity origin |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | OpenID Connect registration |
| `SESSION_COOKIE_KEY` | Dedicated 32-byte cookie encryption key, encoded as hex |

See the [setup and hosting guide](docs/setup.md) for the full environment table, callback registration and deployment commands. Bundled fonts have separate [license notices](public/licenses/).

## Development

```sh
bun install --frozen-lockfile
bun run typecheck && bun run lint && bun run build
```

PRs welcome; open an issue first for big changes.

## Status

Experimental

---

Built by [Sherwood Callaway](https://sherwoodcallaway.com). [MIT licensed](LICENSE).
