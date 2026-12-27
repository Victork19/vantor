-- Promo codes for ad and WhatsApp landing traffic (Victor, 27 Dec 2026).
-- Guardrails are enforced in worker/outcomes.js, not trusted to the client:
-- percent capped at 50, discounted deposit never below half the original
-- or the currency floor, optional expiry and redemption cap, one active
-- redemption per email, single code per order (no stacking), operator-only
-- creation. No code is seeded here: a live discount is a pricing decision
-- that needs Victor's exact approval on code, percent, cap and expiry.
CREATE TABLE IF NOT EXISTS promo_codes (
  code TEXT PRIMARY KEY,
  percent_off_deposit INTEGER NOT NULL,
  max_discount_minor INTEGER,
  applies_slug TEXT,
  starts_at TEXT,
  expires_at TEXT,
  max_redemptions INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS promo_redemptions (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL REFERENCES promo_codes(code),
  order_id TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  discount_minor INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'reserved',
  reserved_until TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  redeemed_at TEXT
);
CREATE INDEX IF NOT EXISTS promo_redemptions_code_idx ON promo_redemptions(code, status);
CREATE INDEX IF NOT EXISTS promo_redemptions_email_idx ON promo_redemptions(code, email, status);
ALTER TABLE outcome_orders ADD COLUMN promo_code TEXT;
ALTER TABLE outcome_orders ADD COLUMN promo_discount_minor INTEGER NOT NULL DEFAULT 0;
ALTER TABLE outcome_orders ADD COLUMN deposit_before_promo_minor INTEGER;
