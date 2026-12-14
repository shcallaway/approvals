# Approvals API v1

This is the HTTP interface an approval backend implements for the app. All paths below are relative to `/approvals/api/v1`. The [Approvals Protocol](https://github.com/shcallaway/approvals-protocol) is the source for the core request, batch and decision contract and its TypeScript types. [The extension schema](approvals-api-v1.schema.json) and [its generated types](../src/gen/api.ts) cover the remaining app features. The app does not define how requests are created, evaluated or executed internally.

## Authentication and transport

The browser calls the same-origin BFF at `/api/v1/*`. It never receives an OAuth token: after authorization code + PKCE, the BFF keeps the access and refresh tokens in an encrypted, HTTP-only session cookie. The BFF forwards a resource-bound `Authorization: Bearer <access-token>` and `X-Approvals-Origin: <app-origin>` to the backend. Validate token issuer, signature (or introspection), expiry and audience; enforce authorization for the subject on every operation. Trust the origin header only as part of an authenticated request, check it against configured app origins, and verify it in WebAuthn client data. Browser mutations require the session CSRF header and matching origin at the BFF. No cross-origin browser API access is required.

Use JSON for input and output. Errors use `{ "error": "machine_code", "message": "optional explanation", "outcome": "optional existing decision" }`. Return `401` for an invalid/expired token (the BFF can refresh and retry once), `403` for forbidden operations, and `404` for missing resources. Use `already_decided` and `outcome` when a request was already resolved; do not execute it again. IDs in URL paths should match `[A-Za-z0-9_.:-]{1,100}`; policy/pin slugs match `[a-z0-9][a-z0-9-]{0,63}`.

## Endpoints

| Method | Path | Purpose / payload |
| --- | --- | --- |
| GET | `/schema` | Published v1 JSON Schema for tooling; not proxied by the BFF. |
| GET | `/requests?status=pending\|recent&limit=N` | `ApprovalList`: requests and batches for the given view. |
| GET | `/requests/:id` | `ApprovalRequest` including status, preview and `passkey_required`. |
| POST | `/requests/:id/options` | `{}` → WebAuthn authentication options for the request. |
| POST | `/requests/:id/decision` | `RequestDecision` → `DecisionResult`. |
| GET | `/batches/:id` | `ApprovalBatch`: ordered items, gated count, passkey and AI review status. |
| POST | `/batches/:id/options` | `Selection` → WebAuthn authentication options for the selected gated items. |
| POST | `/batches/:id/decision` | `BatchDecision` → `DecisionResult`. |
| POST | `/decisions/options` | `BulkOptions` → one set of WebAuthn authentication options for the selection. |
| POST | `/decisions` | `BulkDecision` → `BulkDecisionResult` with counts and per-entry outcomes. |
| POST | `/step-up/options` | `StepUpOptions` → `{ required: false }` or `{ required: true, options }`. |
| GET | `/passkeys` | `PasskeyList`: credentials, RP ID and effective/configured modes (`off`, `shadow`, `enforce`). |
| POST | `/passkeys/options` | `{ assertion? }` → WebAuthn registration options. |
| POST | `/passkeys` | `PasskeyRegister`: registration response and optional name. |
| POST | `/passkeys/:id/delete` | `{ assertion? }`; remove this credential. |
| GET | `/policies` | `PolicyList`, whose `policies` array contains `{ slug, policy }` entries. |
| POST | `/policies/:slug` | `PolicySet`: replace `policy`, or send `null` to remove it; include step-up assertion when required. |
| GET | `/pins` | `PinsList`: servers, pinned counts and matching patterns. |
| GET | `/pins/:slug` | `PinsServerDetail`: tool list/status and matching pin rules. |
| POST | `/pins` | `PinSet` → `PinSetResult`. An unpin that is covered by a glob can return `PinCoveredByGlob`; the UI asks before resubmitting with `remove_patterns`. |
| GET | `/auto-approve` | `AutoApproveState`: active window, available servers/tools, recent calls/batches, duration caps and AI availability. |
| POST | `/auto-approve` | `AutoApproveCreate` → updated `AutoApproveState`. |
| POST | `/auto-approve/:id/revoke` | `{}` → `AutoApproveRevokeResult`; end the window. |
| GET | `/push/vapid-key` | `PushVapidKey` with `enabled` and `public_key`. |
| GET | `/push/subscriptions` | `PushDevices`: the subject’s devices. |
| POST | `/push/subscriptions` | `PushSubscribe`: endpoint, `p256dh`/`auth` keys and optional label → `PushResult`. |
| POST | `/push/subscriptions/delete` | `PushUnsubscribe`: endpoint → `PushResult`. |
| POST | `/push/test` | `PushTest`: optional endpoint → `PushResult`. |

## Decisions and WebAuthn

- For approval that needs a passkey, request options, complete `navigator.credentials.get()` on the app's origin, then submit the assertion with `decision: "approved"`. Denial uses `decision: "denied"` without a passkey. Never trust the client to decide if a passkey was required; enforce the policy on the backend.
- Batch approval sends `itemIds` for the selected gated requests (`selected` is the legacy schema alias). The exact same selection must be used for options and decision. A batch denial applies to the batch. Preserve ordering and expose skipped/failed items instead of implying they ran.
- Bulk sends 1–100 `{ kind: "request" | "batch", id }` entries. For strong approval, obtain one assertion from `/decisions/options` using `decision: "approved"` and the exact entries later submitted to `/decisions`. Report partial outcomes without retrying already executed actions.
- Step-up purposes are `passkey-add`, `passkey-delete`, `policy`, `pins` and `auto-approve`. For registration, use the `passkey-add` assertion to request creation options, then send `navigator.credentials.create()`'s JSON response and name to `/passkeys`. Registration and assertions should be handled by a WebAuthn library on the backend. Bind challenges to the subject, app origin/RP ID, action and selection, expire them, and consume them once. Gate credential changes even if a credential was registered for a different origin/RP ID.

## Policies, modes and push

Policies use the `ApprovalPolicy` shape: per-server defaults (`none`, `writes`, `all`), tool rules, approval methods/strength and optional pinned patterns/grant lifetime. A pin means always ask for that tool; keep it effective during an auto-approve window. Auto-approve uses `kind: "all"` or `"ai"`, selected servers and optional per-server tools, duration in seconds, optional reason, and step-up if required. Do not grant approval past the backend's expiration/caps; an AI-held item must stay reviewable, including as part of a held batch.

Push subscription endpoints and keys belong to the signed-in subject. A push message may provide `title`, `body`, `tag` and a `url` to `/r/:id`, `/b/:id` or `/`. The service worker shows a notification and only navigates within the app origin. Do not put private arguments or tokens in a notification.

## Refresh the contract

`bun run check:types` checks extension types against the committed snapshot without using the network. To refresh intentionally, run `APPROVALS_SCHEMA_URL=<backend-schema-url> bun run gen:types` and review both generated files. Use `APPROVALS_SCHEMA_URL=<backend-schema-url> bun run check:types` to compare extension types against a remote schema without writing files. Review the refreshed payload definitions for hostnames or private examples before committing.
