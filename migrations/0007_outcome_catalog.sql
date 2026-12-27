-- Editable marketplace catalog. The Worker seeds this table from its safe
-- defaults when it is first created, then the operator can manage it.
CREATE TABLE IF NOT EXISTS outcome_catalog (
  slug TEXT PRIMARY KEY,
  rank INTEGER NOT NULL DEFAULT 1,
  name TEXT NOT NULL,
  outcome TEXT NOT NULL,
  pain TEXT NOT NULL DEFAULT '',
  buyer TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT '',
  pilot_ngn INTEGER NOT NULL DEFAULT 0,
  deposit_ngn INTEGER NOT NULL DEFAULT 0,
  pilot_usd INTEGER NOT NULL DEFAULT 0,
  sub_ngn_low INTEGER NOT NULL DEFAULT 0,
  sub_ngn_high INTEGER NOT NULL DEFAULT 0,
  sub_usd_low INTEGER NOT NULL DEFAULT 0,
  sub_usd_high INTEGER NOT NULL DEFAULT 0,
  sub_note TEXT NOT NULL DEFAULT '',
  included_json TEXT NOT NULL DEFAULT '[]',
  not_included_json TEXT NOT NULL DEFAULT '[]',
  proof_json TEXT NOT NULL DEFAULT '[]',
  you_supply TEXT NOT NULL DEFAULT '',
  bundle INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS outcome_catalog_rank_idx ON outcome_catalog(active, rank);
