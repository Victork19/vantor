# VantorCo Desk production handoff

The `/desk` and `/invoice/{token}` surfaces are implemented in the Vite app and use the same design language as the existing Vantor site. The repository now includes a minimal Workers Static Assets deployment configuration, but it does not yet contain the server-side Desk API, D1 binding, authentication system, or Bachs API documentation.

## GitHub → Cloudflare Workers deployment

The repository now includes `wrangler.toml` and a Worker entrypoint for Cloudflare Workers Builds. In Cloudflare:

1. Push this repository to GitHub with the production branch named `main`.
2. Open **Workers & Pages → Create application → Workers → Connect to Git** and authorize GitHub.
3. Select the repository and set the Worker name to `vantor`. The name must match `name` in `wrangler.toml`.
4. Set the root directory to `/`, the build command to `npm run build`, and the deploy command to `npm run deploy:cloudflare`. This applies the versioned D1 migrations to the remote `vantorco` database before deploying the Worker.
5. Save and deploy. Future pushes to the connected branch will build and deploy automatically.

The `assets` configuration deploys the Vite `dist` output as Worker Static Assets and enables SPA fallback for direct visits to `/desk` and `/invoice/...`. Cloudflare's current Git integration supports connecting a Worker through **Settings → Builds → Connect** and redeploying on pushes. [Workers Git integration](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/) and [SPA static assets](https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/).

For the public website only, Cloudflare Pages is also valid: use `npm run build` and `dist` in the Pages Git setup. Do not create both a Pages project and a Worker for the same hostname unless you intentionally configure routing between them.

## Required before live use

1. Add a Cloudflare Pages Functions or Worker entrypoint and bind a D1 database. Apply the versioned SQL files in `migrations/` without dropping existing data. The deployment command applies `0001` first and then `0002`; do not run the repair migration by itself.
2. Move invoice reads/writes, token generation, totals calculation, authentication and payment state into server-side functions. Public tokens should be stored as hashes; the raw token is only returned when issuing a link.
3. Add the administrator session flow with a password hash, HttpOnly/Secure/SameSite cookie, CSRF protection and rate limiting.
4. Obtain the actual Bachs API documentation and sandbox credentials. The integration must be implemented only from that contract: initiation URL, auth, verification endpoint, webhook event/signature format and supported currencies are currently unknown.
5. Configure production secrets through Cloudflare, not the client bundle. The exact variable names should follow the Bachs contract once supplied.

## Current UI behavior

The Desk UI is functional as a local workspace: it creates drafts, issues invoices, calculates totals, creates non-sequential public tokens, filters the register and renders print-ready public invoice pages. It deliberately does not claim a payment succeeded; the payment action currently reports that provider configuration is required.

## Verification

`npm run build` passes and `npm test` runs Worker tests (approval gate, batch sequence and overlap, webhook amount match, buyer token, MCP tools and presence expiry, login throttle, shaped public invoice, settings) against SQLite with the real migrations applied. Live payment, multi-user authorization, D1 persistence, webhook verification, reconciliation, and mobile browser rendering still require the server integration and Bachs contract above.

After binding D1 and adding `BACHS_API_KEY`, verify the deployment at `/api/health`. Public callers get only `{ ok, version }` (HTTP 503 when a required binding is missing); the signed-in admin also gets `database: "connected"` and `bachs: "configured"` detail, which the Desk Settings view shows. `/api/auth/status` likewise returns only whether admin auth is configured, never the admin email or which secrets are set.
