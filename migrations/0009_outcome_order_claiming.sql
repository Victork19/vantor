-- Multi-agent work claiming on outcome orders.
-- One MCP agent claims a paid order (claim_next / claim_order) and only
-- that agent may prepare batches or upload proof for it until it
-- releases the order (release_order). Assignment is stored on the order
-- itself so queue entries can expose who holds the work.
-- Lazy-safe: worker/outcomes.js detects these columns with PRAGMA and
-- never ALTERs them in itself, so deploying the Worker before this
-- migration runs degrades claiming to a clear 503 tool error while
-- queue reads, prepare_batch and upload_proof keep working unclaimed,
-- and this migration cannot fail on duplicate columns.

ALTER TABLE outcome_orders ADD COLUMN assigned_agent_id TEXT;
ALTER TABLE outcome_orders ADD COLUMN assigned_agent_name TEXT;
ALTER TABLE outcome_orders ADD COLUMN claimed_at TEXT;

CREATE INDEX IF NOT EXISTS outcome_orders_claim_idx
  ON outcome_orders(assigned_agent_id, status, created_at);
