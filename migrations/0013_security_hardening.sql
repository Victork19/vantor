-- Security hardening (27 Dec 2026): per-agent scoped credentials, signed
-- single-use approval tokens, checkout session rows, rate limiting,
-- revocable admin sessions, hash-only invoice tokens, catalog seed marker.
-- Fixes C1 C2 H2 H3 H4 M1 M2 M4 from the security scrutiny. No patch was
-- applied during that review; this migration is the fix landing.

-- C1: one credential per agent, bound identity, scoped role. Only the
-- SHA-256 hash of the token is stored. Revoking the credential kills the
-- agent everywhere (MCP and REST), not just its display name.
CREATE TABLE IF NOT EXISTS agent_credentials (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'worker' CHECK (role IN ('worker', 'top')),
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at TEXT,
  last_used_at TEXT
);
ALTER TABLE mcp_agents ADD COLUMN role TEXT;

-- C2: approvals issued by Victor in the Desk as single-use tokens bound to
-- the exact payload hash. An agent assertion is no longer proof of consent.
CREATE TABLE IF NOT EXISTS approval_tokens (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('catalog', 'invoice')),
  token_hash TEXT NOT NULL UNIQUE,
  payload_hash TEXT NOT NULL,
  agent_id TEXT,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS approval_tokens_expiry_idx ON approval_tokens(expires_at);

-- H2: every Bachs checkout session for an outcome order is its own row, so
-- paying an earlier session after resuming still matches the webhook.
CREATE TABLE IF NOT EXISTS outcome_checkout_sessions (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES outcome_orders(id),
  payment_reference TEXT NOT NULL UNIQUE,
  provider_reference TEXT,
  amount_minor INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS outcome_checkout_sessions_order_idx ON outcome_checkout_sessions(order_id);
CREATE INDEX IF NOT EXISTS outcome_checkout_sessions_provider_idx ON outcome_checkout_sessions(provider_reference);
INSERT OR IGNORE INTO outcome_checkout_sessions
  (id, order_id, payment_reference, provider_reference, amount_minor, currency, status)
SELECT 'ocs_' || id, id, payment_reference, provider_reference, deposit_minor, checkout_currency,
       CASE WHEN payment_status = 'Successful' THEN 'Successful' ELSE 'Pending' END
FROM outcome_orders WHERE payment_reference IS NOT NULL AND payment_reference != '';

-- H4: fixed-window rate limit counters. key_hash is SHA-256 of bucket and
-- client identity; no raw IP or email is stored.
CREATE TABLE IF NOT EXISTS rate_limits (
  key_hash TEXT PRIMARY KEY,
  window_started_at TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- M4: server-side admin sessions so logout and revocation actually kill a
-- stolen cookie. The cookie carries only an opaque jti plus expiry, signed.
CREATE TABLE IF NOT EXISTS admin_sessions (
  jti TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);

-- M1: invoice public tokens are hash-only from now on. Existing links keep
-- working through public_token_hash; the plaintext copy is destroyed. The
-- Desk reissues (rotates) a link when Victor copies one.
UPDATE invoices SET public_token = NULL WHERE public_token IS NOT NULL;
ALTER TABLE invoices ADD COLUMN idempotency_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS invoices_idempotency_idx
  ON invoices(idempotency_key) WHERE idempotency_key IS NOT NULL;

-- M2: catalog seed marker. Once seeded, an empty or erroring catalog table
-- must never resurrect the hardcoded offers. Fresh installs (no rows yet)
-- get no marker here, so the Worker seeds exactly once and writes it.
CREATE TABLE IF NOT EXISTS catalog_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  seeded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT OR IGNORE INTO catalog_meta (id)
SELECT 1 WHERE EXISTS (SELECT 1 FROM outcome_catalog);
