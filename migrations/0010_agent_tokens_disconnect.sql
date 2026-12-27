-- Agent token spend reporting and operator disconnect control.
-- Tokens are reported by the agent itself on heartbeat/tool calls
-- (tokens_spent_total, input_tokens_total, output_tokens_total as
-- cumulative totals); the Worker stores the maximum reported so a
-- stale heartbeat can never rewind spend. It never invents usage.
-- revoked_at: operator disconnect. A revoked agent_id is blocked at
-- the MCP door (heartbeat, claim and every tool) and its claims are
-- released, until the operator allows reconnect from the Desk.
-- Lazy-safe: worker/outcomes.js detects these columns with PRAGMA and
-- never ALTERs them in itself.

ALTER TABLE mcp_agents ADD COLUMN tokens_spent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE mcp_agents ADD COLUMN input_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE mcp_agents ADD COLUMN output_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE mcp_agents ADD COLUMN tokens_reported_at TEXT;
ALTER TABLE mcp_agents ADD COLUMN revoked_at TEXT;
ALTER TABLE mcp_agents ADD COLUMN revoke_reason TEXT;
