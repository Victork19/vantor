-- MCP agent registry for the unified Vantor Control Room.
CREATE TABLE IF NOT EXISTS mcp_agents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version TEXT,
  status TEXT NOT NULL DEFAULT 'connected',
  current_action TEXT,
  last_error TEXT,
  user_agent TEXT,
  last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  first_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS mcp_agents_last_seen_idx ON mcp_agents(last_seen_at DESC);
