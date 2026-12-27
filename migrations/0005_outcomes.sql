-- VantorCo Outcomes marketplace: direct-checkout pilot orders, operator
-- queue, buyer approval gate and proof. Desk invoices and payments tables
-- are untouched. A deposit counts only when the verified Bachs webhook
-- marks payment_status Successful.

CREATE TABLE IF NOT EXISTS outcome_orders (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  offer_name TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  business TEXT NOT NULL,
  role TEXT,
  list_size TEXT,
  details TEXT NOT NULL,
  country TEXT,
  currency TEXT,
  pilot_display TEXT,
  deposit_display TEXT,
  deposit_minor INTEGER NOT NULL,
  checkout_currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'awaiting_payment',
  payment_status TEXT NOT NULL DEFAULT 'Unpaid',
  payment_reference TEXT,
  provider_reference TEXT,
  prepared_batch_json TEXT,
  operator_note TEXT,
  token_hash TEXT NOT NULL,
  paid_at TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS outcome_proof (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES outcome_orders(id),
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  link TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS outcome_orders_status_idx ON outcome_orders(status, created_at DESC);
CREATE INDEX IF NOT EXISTS outcome_orders_provider_ref_idx ON outcome_orders(provider_reference);
CREATE INDEX IF NOT EXISTS outcome_orders_payment_ref_idx ON outcome_orders(payment_reference);
CREATE INDEX IF NOT EXISTS outcome_proof_order_idx ON outcome_proof(order_id, created_at);
