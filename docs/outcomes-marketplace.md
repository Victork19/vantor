# VantorCo Outcomes marketplace

Live page: `/outcomes/` on the Pages frontend. The page is a Vite entry
(`outcomes/index.html`) so the build injects `VITE_API_BASE_URL`, the same
existing desk Worker host on workers.dev that the desk uses and that holds
the Bachs secrets. All outcomes API and MCP calls go to that Worker, never
to a separate deployment. `public/outcomes.html` is only a same-origin
fallback copy for when the Worker serves the page from its own assets. One marketplace, five outcome pilots plus the school bundle.
Prices approved 27 Dec 2026. Nigeria sees approved naira prices. Other
countries see indicative conversion from USD anchors; deposit checkout charges
the USD anchor and the buyer bank converts.

## Direct checkout, not invoice

Marketplace buyers never get a desk invoice. Flow:

1. Buyer picks an outcome, submits intake at `/api/outcomes/checkout`.
2. Order is stored in D1 `outcome_orders` as `awaiting_payment`.
3. A Bachs checkout session is created for the deposit (half the pilot),
   reusing the desk Bachs contract and `BACHS_API_KEY`.
4. Buyer pays on Bachs. The existing verified webhook
   `POST /api/webhooks/bachs` calls `outcomesPaymentEvent`, which matches
   amount and currency, then marks `payment_status` Successful and status
   `queued`. Redirect alone never counts as paid.
5. Unpaid buyers resume from their dashboard:
   `POST /api/outcomes/checkout/resume`.
6. Balance is due on proof pack delivery. Work starts only after verified
   payment, and nothing sends in the buyer name before batch approval.

## Routes

- `GET /api/outcomes/health` database, checkout, operator and MCP state.
- `GET /api/outcomes/locale` country currency pricing.
- `GET /api/outcomes/offers` offers with localised prices.
- `POST /api/outcomes/checkout` intake plus deposit checkout.
- `POST /api/outcomes/checkout/resume` new checkout for an unpaid order.
- `GET /api/outcomes/status?id=&token=` buyer dashboard data.
- `POST /api/outcomes/approve` buyer approve or reject.
- `GET /api/outcomes/operator/queue` operator queue, `OPERATOR_KEY`.
- `POST /api/outcomes/operator/update` operator update, `OPERATOR_KEY`.
- `POST /mcp` operator MCP, `OPERATOR_KEY` Bearer or `x-operator-key`.

Approval gate is enforced in `worker/outcomes.js` shared by dashboard and
MCP: no delivery or proof before buyer approval, no re-prepare after buyer
decision, no work before verified deposit.

## MCP tools

`list_outcomes`, `queue_list`, `queue_get`, `prepare_batch`, `upload_proof`,
`set_status`. Connect the operator agent to `<VITE_API_BASE_URL>/mcp` on the existing desk Worker
with `Authorization: Bearer <OPERATOR_KEY>`. MCP runs the queue, batch
preparation and proof. It never creates invoices or checkout sessions.

## Secrets

- `OPERATOR_KEY`: set in the existing desk Worker production secrets (the
  workers.dev Worker that already holds the Bachs secrets), not on Pages.
  Until set, operator dashboard and MCP honestly return not-configured.
- `BACHS_API_KEY`, `BACHS_WEBHOOK_SECRET`: already set on that desk Worker
  and reused as-is. If
  `BACHS_API_KEY` is missing, intake is still stored and checkout reports
  not-configured instead of faking payment.

## Deploy

Push to `main`. Cloudflare Workers Builds runs `npm run build` then
`npm run deploy:cloudflare`, which applies D1 migrations (including
`0005_outcomes.sql`) before `wrangler deploy`. Desk, invoices, admin auth
and existing Bachs invoice checkout are preserved; only an Outcomes nav
link, outcomes route dispatch and the webhook payment-event hook were added.

Verify after deploy: `/outcomes/` renders on Pages, and on the desk Worker
host `<VITE_API_BASE_URL>/api/outcomes/health` shows database connected and
checkout bachs-direct, `<VITE_API_BASE_URL>/api/outcomes/locale` shows naira
pricing from Nigeria, MCP `tools/list` answers with the operator key.
A 200 HTML response from vantorco.pages.dev/api/... is the Pages SPA
fallback, not the API. Do not report that as API proof.
