# VantorCo Outcomes marketplace

Live page: `/outcomes/` on the Pages frontend. Outcomes is a first-class React
surface inside the main Vantor app, using the same app bar, design tokens and
Worker API as the rest of the product. All outcomes API and MCP calls go to
the existing desk Worker, never to a separate deployment. One marketplace,
five outcome pilots plus the school bundle.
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

- `GET /api/outcomes/health` public ok check; database, checkout, operator and MCP detail only with operator auth or an admin session.
- `GET /api/outcomes/locale` country currency pricing.
- `GET /api/outcomes/offers` offers with localised prices.
- `POST /api/outcomes/checkout` intake plus deposit checkout.
- `POST /api/outcomes/checkout/resume` new checkout for an unpaid order.
- `GET /api/outcomes/status?id=&token=` buyer dashboard data.
- `POST /api/outcomes/approve` buyer approve or reject.
- `GET /api/outcomes/operator/queue` operator queue, per-agent credential.
- `POST /api/outcomes/operator/update` operator update, per-agent credential.
- `GET /api/outcomes/catalog` and `POST /api/outcomes/catalog` authenticated catalog management for adding products and changing prices.
- `POST /mcp` operator MCP, per-agent credential Bearer or .

Approval gate is enforced in `worker/outcomes.js` shared by dashboard and
MCP: no delivery or proof before buyer approval, no work before verified
deposit, and batches never overlap. Each `prepare_batch` records an
`outcome_batches` row with the next sequence number; the buyer approves or
rejects that batch, proof closes it, and only then can the next batch be
prepared. Operator updates cannot set buyer decisions or payment states.

## Unified Control Room

Desk and Outcomes share one authenticated workspace at `/desk`. The sidebar
contains invoices, the Outcomes queue, connected MCP agents, and settings.
MCP agents heartbeat on every authenticated MCP call and appear in the
Agents view with presence (connected within 5 minutes, idle to 30, then
offline, computed on read so stale agents expire), current order and batch,
and batches/proofs counters. The registry is stored in D1 by
`migrations/0006_control_room_agents.sql`, extended with presence columns,
batch history and login throttling by
`migrations/0008_agent_presence_batches_login_throttle.sql`. The Worker
lazy-creates the batch table and heartbeats into the older agent columns
until 0008 runs, so deploying the Worker before the migration degrades
presence detail instead of breaking work. Agents should pass the same `agent_id` on every call
for a durable named presence.

## MCP tools

`list_outcomes`, `queue_list`, `queue_get`, `claim_next`, `claim_order`,
`release_order`, `prepare_batch`, `upload_proof`, `set_status`,
`agent_heartbeat`, `agents_list` (11 tools). Connect the operator agent from Desk, Agents, Copy connection pack. That
copies the endpoint, config JSON and a working prompt in one pack. The agent
heartbeats first, then appears in the Desk, which refreshes every 15 seconds. MCP runs the queue, batch
preparation and proof. It never creates invoices or checkout sessions.

Multi-agent claiming (`migrations/0009_outcome_order_claiming.sql`):
`claim_next` atomically claims the oldest unclaimed paid order with work
to do, `claim_order` claims a specific order (409 naming the holder when
another agent has it, idempotent for the holder), and `release_order`
returns it to the pool. While an order is claimed, only the claiming
agent may `prepare_batch` or `upload_proof` for it, so agents must pass
the same stable `agent_id` on every call. Queue entries expose
`assignment` / `assignedAgentId` / `assignedAgentName` / `claimedAt`, and
`agents_list` shows each agent's claimed order ids beside its presence.
Deploying the Worker before 0009 is safe: claiming answers a clear 503
and queue, prepare and proof keep working unclaimed.

## Secrets

- per-agent credential: set in the existing desk Worker production secrets (the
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
pricing from Nigeria, MCP `tools/list` answers with the per-agent credential.
A 200 HTML response from vantorco.pages.dev/api/... is the Pages SPA
fallback, not the API. Do not report that as API proof.
