// Worker tests against a real SQLite database (node:sqlite) behind a
// minimal D1 shim, with the actual migrations applied in order.
// Run: npm test   (Node 22.5+ for node:sqlite; developed on Node 24)
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../worker/index.js";

const MIGRATIONS = readdirSync(new URL("../migrations/", import.meta.url))
  .filter((name) => name.endsWith(".sql"))
  .sort();

function makeEnv({ throughMigration = "9999" } = {}) {
  const db = new DatabaseSync(":memory:");
  for (const name of MIGRATIONS) {
    if (name.slice(0, 4) > throughMigration) continue;
    db.exec(readFileSync(new URL(`../migrations/${name}`, import.meta.url), "utf8"));
  }
  class Statement {
    constructor(sql, args = []) { this.sql = sql; this.args = args; }
    bind(...args) { return new Statement(this.sql, args); }
    async first() { return db.prepare(this.sql).get(...this.args) ?? null; }
    async all() { return { results: db.prepare(this.sql).all(...this.args) }; }
    async run() {
      const info = db.prepare(this.sql).run(...this.args);
      return { meta: { changes: Number(info.changes) } };
    }
  }
  const env = {
    DB: {
      prepare: (sql) => new Statement(sql),
      batch: async (statements) => {
        const out = [];
        for (const statement of statements) out.push(await statement.run());
        return out;
      },
    },
    ADMIN_EMAIL: "admin@example.com",
    ADMIN_PASSWORD: "correct-horse-battery",
    SESSION_SECRET: "test-session-secret",
    OPERATOR_KEY: "test-operator-key",
    BACHS_API_KEY: "test-bachs-key",
    BACHS_WEBHOOK_SECRET: "test-webhook-secret",
    FRONTEND_ORIGIN: "https://example.test",
    ASSETS: { fetch: async () => new Response("asset", { status: 404 }) },
  };
  return { env, db };
}

async function call(env, path, { method = "GET", body, headers = {} } = {}) {
  const response = await worker.fetch(new Request(`https://worker.test${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  }), env);
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* plain text response */ }
  return { status: response.status, headers: response.headers, json, text };
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function sha256B64Url(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Buffer.from(buf).toString("base64url");
}
async function hmacHex(text, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const buf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function mcp(env, method, params, headers = {}) {
  return call(env, "/mcp", {
    method: "POST",
    headers: { Authorization: "Bearer test-operator-key", "user-agent": "test-agent/1.0", ...headers },
    body: { jsonrpc: "2.0", id: 1, method, params },
  });
}
const toolResult = (res) => res.json.result.structuredContent;

async function seedOrder(db, overrides = {}) {
  const row = {
    id: "vo_abcdef0123456789", slug: "admissions", offer_name: "Admissions Push Pilot",
    name: "Buyer One", email: "buyer@example.com", business: "Buyer School",
    details: "We hold a list of parent enquiries and follow up by hand today.",
    deposit_minor: 3750000, checkout_currency: "NGN",
    status: "queued", payment_status: "Successful",
    payment_reference: "vo_payref1", provider_reference: "chk_1",
    token_hash: await sha256Hex("buyer-token"),
    ...overrides,
  };
  db.prepare(`INSERT INTO outcome_orders
    (id, slug, offer_name, name, email, business, details, deposit_minor, checkout_currency,
     status, payment_status, payment_reference, provider_reference, token_hash)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.id, row.slug, row.offer_name, row.name, row.email, row.business, row.details,
      row.deposit_minor, row.checkout_currency, row.status, row.payment_status,
      row.payment_reference, row.provider_reference, row.token_hash);
  return row;
}

// Declared first on purpose: exercises the lazy-create/extend path with a
// database that has only reached migration 0007, i.e. Worker deployed
// before 0008 runs. Later tests use the full migration set.
test("presence and batches work before migration 0008 (lazy tables)", async () => {
  const { env, db } = makeEnv({ throughMigration: "0007" });
  await seedOrder(db);
  const beat = await mcp(env, "tools/call", {
    name: "agent_heartbeat",
    arguments: { agent_id: "lazy-agent", agent_name: "Lazy Agent", current_order_id: "vo_abcdef0123456789" },
  });
  assert.equal(toolResult(beat).ok, true);
  assert.equal(toolResult(beat).agents[0].presence, "connected");
  const prepared = await mcp(env, "tools/call", {
    name: "prepare_batch",
    arguments: { id: "vo_abcdef0123456789", title: "Batch one", summary: "First batch", agent_id: "lazy-agent" },
  });
  assert.equal(toolResult(prepared).ok, true);
  assert.equal(toolResult(prepared).batch.seq, 1);
  // The Worker must not add the 0008 columns itself, or the migration
  // would fail later on duplicate columns.
  const columns = db.prepare("PRAGMA table_info(mcp_agents)").all().map((c) => c.name);
  assert.ok(!columns.includes("current_order_id"));
  assert.equal(toolResult(beat).agents[0].batchesPrepared, 0);
});

test("auth status and public health leak no admin email or config detail", async () => {
  const { env } = makeEnv();
  const status = await call(env, "/api/auth/status");
  assert.equal(status.status, 200);
  assert.deepEqual(Object.keys(status.json).sort(), ["configured", "ok"]);
  assert.equal(status.json.configured, true);
  assert.ok(!status.text.includes("admin@example.com"));

  const health = await call(env, "/api/health");
  assert.equal(health.json.ok, true);
  assert.equal(health.json.database, undefined);
  assert.equal(health.json.bachs, undefined);

  const outcomesHealth = await call(env, "/api/outcomes/health");
  assert.equal(outcomesHealth.json.ok, true);
  assert.equal(outcomesHealth.json.mcpTools, undefined);
  const operatorHealth = await call(env, "/api/outcomes/health", { headers: { Authorization: "Bearer test-operator-key" } });
  assert.ok(operatorHealth.json.mcpTools.includes("agents_list"));
});

test("login throttle locks after 10 failures per IP and email; settings persist for admin", async () => {
  const { env } = makeEnv();
  const ip = { "cf-connecting-ip": "203.0.113.10" };
  const login = (password, headers = ip) =>
    call(env, "/api/auth/login", { method: "POST", headers, body: { email: "admin@example.com", password } });

  const ok = await login("correct-horse-battery");
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get("set-cookie").split(";")[0];
  assert.ok(!Buffer.from(cookie.split("=")[1].split(".")[0], "base64url").toString().includes("admin@example.com"));

  const unauth = await call(env, "/api/settings");
  assert.equal(unauth.status, 401);
  const badSave = await call(env, "/api/settings", {
    method: "PUT", headers: { Cookie: cookie },
    body: { businessName: "VANTORCO", invoicePrefix: "VCO", defaultCurrency: "NAIRA" },
  });
  assert.equal(badSave.status, 400);
  const saved = await call(env, "/api/settings", {
    method: "PUT", headers: { Cookie: cookie },
    body: {
      businessName: "VANTORCO", businessEmail: "Desk@Example.com", businessAddress: "1 Test Street",
      invoicePrefix: "vco", defaultCurrency: "ngn", paymentTerms: "14 days", defaultNotes: "Thank you",
    },
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.settings.businessEmail, "desk@example.com");
  const loaded = await call(env, "/api/settings", { headers: { Cookie: cookie } });
  assert.equal(loaded.json.settings.invoicePrefix, "VCO");
  assert.equal(loaded.json.settings.defaultNotes, "Thank you");

  const adminHealth = await call(env, "/api/health", { headers: { Cookie: cookie } });
  assert.equal(adminHealth.json.database, "connected");
  assert.equal(adminHealth.json.bachs, "configured");

  for (let i = 0; i < 10; i += 1) {
    const failed = await login("wrong-password");
    assert.equal(failed.status, 401, `failure ${i + 1}`);
  }
  const locked = await login("correct-horse-battery");
  assert.equal(locked.status, 429);
  assert.ok(Number(locked.headers.get("retry-after")) > 0);
  // A different IP is not locked out by someone else's failures.
  const otherIp = await login("correct-horse-battery", { "cf-connecting-ip": "203.0.113.11" });
  assert.equal(otherIp.status, 200);
});

test("public invoice response is shaped and drafts stay private", async () => {
  const { env, db } = makeEnv();
  db.prepare("INSERT INTO clients (id, name, email) VALUES ('client-1', 'Client One', 'client@example.com')").run();
  const insertInvoice = async (id, number, status, token) => {
    db.prepare(`INSERT INTO invoices
      (id, invoice_number, client_id, public_token_hash, public_token, issue_date, due_date, currency,
       title, notes, subtotal_minor, total_minor, status)
      VALUES (?, ?, 'client-1', ?, ?, '2026-12-20', '2027-01-03', 'NGN', 'Pilot build', 'internal note', 100000, 100000, ?)`)
      .run(id, number, await sha256B64Url(token), token, status);
    db.prepare(`INSERT INTO invoice_items (id, invoice_id, position, name, quantity, unit_price_minor, line_total_minor)
      VALUES (?, ?, 0, 'Pilot', '1', 100000, 100000)`).run(`${id}-item`, id);
  };
  await insertInvoice("inv-1", "VCO-2026-0001", "Issued", "public-token-issued");
  await insertInvoice("inv-2", "VCO-2026-0002", "Draft", "public-token-draft");

  const res = await call(env, "/api/public/invoices/public-token-issued");
  assert.equal(res.status, 200);
  assert.equal(res.json.invoice_number, "VCO-2026-0001");
  assert.equal(res.json.items.length, 1);
  for (const leaked of ["id", "client_id", "public_token", "public_token_hash", "notes"]) {
    assert.equal(res.json[leaked], undefined, `${leaked} must not be public`);
  }
  const draft = await call(env, "/api/public/invoices/public-token-draft");
  assert.equal(draft.status, 404);
});

test("checkout order id and buyer token are crypto-random; status needs the token", async () => {
  const { env, db } = makeEnv();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ checkout_url: "https://pay.example.test/abc", checkout_id: "chk_new" });
  try {
    const res = await call(env, "/api/outcomes/checkout", {
      method: "POST",
      body: {
        slug: "admissions", name: "Buyer One", email: "buyer@example.com", business: "Buyer School",
        details: "We hold a list of parent enquiries and follow up by hand today.", consent: true,
      },
    });
    assert.equal(res.status, 200);
    assert.match(res.json.id, /^vo_[0-9a-f]{24}$/);
    assert.equal(res.json.statusToken.length, 43); // 32 random bytes, base64url
    assert.equal(res.json.checkout_url, "https://pay.example.test/abc");
    const row = db.prepare("SELECT token_hash FROM outcome_orders WHERE id = ?").get(res.json.id);
    assert.notEqual(row.token_hash, res.json.statusToken);
    assert.equal(row.token_hash, await sha256Hex(res.json.statusToken));

    const status = await call(env, `/api/outcomes/status?id=${res.json.id}&token=${res.json.statusToken}`);
    assert.equal(status.status, 200);
    assert.equal(status.json.entry.id, res.json.id);
    assert.deepEqual(status.json.entry.batches, []);
    const wrong = await call(env, `/api/outcomes/status?id=${res.json.id}&token=wrong-token`);
    assert.equal(wrong.status, 404);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("verified Bachs webhook marks deposit paid; wrong amount and bad signature do not", async () => {
  const { env, db } = makeEnv();
  await seedOrder(db, { status: "awaiting_payment", payment_status: "Pending" });
  await seedOrder(db, {
    id: "vo_0123456789abcdef", status: "awaiting_payment", payment_status: "Pending",
    payment_reference: "vo_payref2", provider_reference: "chk_2",
  });
  const sendWebhook = async (eventId, checkoutId, reference, amount, secret = "test-webhook-secret") => {
    const raw = JSON.stringify({
      id: eventId, type: "collection.succeeded",
      data: { checkout_id: checkoutId, reference, status: "SUCCEEDED", amount, currency: "NGN" },
    });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = await hmacHex(`${timestamp}.${raw}`, secret);
    return call(env, "/api/webhooks/bachs", {
      method: "POST", body: raw,
      headers: { "X-Bachs-Signature-V2": `t=${timestamp},v1=${signature}` },
    });
  };

  const badSignature = await sendWebhook("evt_bad", "chk_1", "vo_payref1", "37500.00", "wrong-secret");
  assert.equal(badSignature.status, 400);

  const wrongAmount = await sendWebhook("evt_wrong_amount", "chk_2", "vo_payref2", "100.00");
  assert.equal(wrongAmount.status, 200);
  let row = db.prepare("SELECT status, payment_status FROM outcome_orders WHERE id = 'vo_0123456789abcdef'").get();
  assert.equal(row.payment_status, "Pending");
  assert.equal(row.status, "awaiting_payment");

  const paid = await sendWebhook("evt_paid", "chk_1", "vo_payref1", "37500.00");
  assert.equal(paid.status, 200);
  row = db.prepare("SELECT status, payment_status, paid_at FROM outcome_orders WHERE id = 'vo_abcdef0123456789'").get();
  assert.equal(row.payment_status, "Successful");
  assert.equal(row.status, "queued");
  assert.ok(row.paid_at);

  // Replay of the same provider event is accepted and changes nothing.
  const replay = await sendWebhook("evt_paid", "chk_1", "vo_payref1", "37500.00");
  assert.equal(replay.status, 200);
});

test("approval gate and batch history: no overlap, buyer decides, proof closes, next batch opens", async () => {
  const { env, db } = makeEnv();
  await seedOrder(db);

  const unauth = await call(env, "/mcp", {
    method: "POST", body: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
  });
  assert.equal(unauth.status, 401);

  const list = await mcp(env, "tools/list", {});
  const names = list.json.result.tools.map((tool) => tool.name);
  for (const expected of ["list_outcomes", "queue_list", "queue_get", "prepare_batch", "upload_proof", "set_status", "agent_heartbeat", "agents_list"]) {
    assert.ok(names.includes(expected), `missing MCP tool ${expected}`);
  }

  const prepare = (title) => mcp(env, "tools/call", {
    name: "prepare_batch",
    arguments: { id: "vo_abcdef0123456789", title, summary: `${title} summary`, count: 10, agent_id: "batch-agent", agent_name: "Batch Agent" },
  });

  const first = await prepare("Batch one");
  assert.equal(toolResult(first).ok, true);
  assert.equal(toolResult(first).batch.seq, 1);
  assert.equal(toolResult(first).entry.status, "awaiting_approval");

  const overlap = await prepare("Batch two too soon");
  assert.equal(overlap.json.result.isError, true);
  assert.match(toolResult(overlap).error, /not closed yet/);

  const earlyProof = await mcp(env, "tools/call", {
    name: "upload_proof",
    arguments: { id: "vo_abcdef0123456789", title: "Proof", detail: "Too early", agent_id: "batch-agent" },
  });
  assert.equal(earlyProof.json.result.isError, true);
  assert.match(toolResult(earlyProof).error, /Approval gate/);

  // Operator cannot approve their own batch through the REST update.
  const selfApprove = await call(env, "/api/outcomes/operator/update", {
    method: "POST", headers: { Authorization: "Bearer test-operator-key" },
    body: { id: "vo_abcdef0123456789", status: "approved" },
  });
  assert.equal(selfApprove.status, 409);

  const wrongToken = await call(env, "/api/outcomes/approve", {
    method: "POST", body: { id: "vo_abcdef0123456789", token: "wrong-token", decision: "approve" },
  });
  assert.equal(wrongToken.status, 404);

  const approved = await call(env, "/api/outcomes/approve", {
    method: "POST", body: { id: "vo_abcdef0123456789", token: "buyer-token", decision: "approve" },
  });
  assert.equal(approved.status, 200);
  assert.equal(approved.json.entry.status, "approved");
  assert.equal(approved.json.entry.currentBatch.status, "approved");
  assert.ok(approved.json.entry.currentBatch.decidedAt);

  const stillOpen = await prepare("Batch two while delivering");
  assert.equal(stillOpen.json.result.isError, true);

  const proof = await mcp(env, "tools/call", {
    name: "upload_proof",
    arguments: { id: "vo_abcdef0123456789", title: "Proof pack", detail: "Delivered", agent_id: "batch-agent" },
  });
  assert.equal(toolResult(proof).ok, true);
  assert.equal(toolResult(proof).entry.status, "proof_ready");
  assert.equal(toolResult(proof).entry.currentBatch.status, "proof_ready");
  assert.ok(toolResult(proof).entry.currentBatch.proofAt);

  const second = await prepare("Batch two");
  assert.equal(toolResult(second).ok, true);
  assert.equal(toolResult(second).batch.seq, 2);

  const rejected = await call(env, "/api/outcomes/approve", {
    method: "POST", body: { id: "vo_abcdef0123456789", token: "buyer-token", decision: "reject" },
  });
  assert.equal(rejected.json.entry.status, "rejected_by_user");

  const third = await prepare("Batch two reworked");
  assert.equal(toolResult(third).ok, true);
  assert.equal(toolResult(third).batch.seq, 3);
  assert.deepEqual(toolResult(third).entry.batches.map((b) => [b.seq, b.status]), [
    [1, "proof_ready"], [2, "rejected_by_user"], [3, "awaiting_approval"],
  ]);

  const agents = await mcp(env, "tools/call", { name: "agents_list", arguments: { agent_id: "batch-agent" } });
  const batchAgent = toolResult(agents).agents.find((agent) => agent.id === "batch-agent");
  assert.equal(batchAgent.presence, "connected");
  assert.equal(batchAgent.batchesPrepared, 3);
  assert.equal(batchAgent.proofsUploaded, 1);
  assert.equal(batchAgent.currentOrderId, "vo_abcdef0123456789");
});

test("presence expires: connected to idle to offline, legacy timestamps read as UTC", async () => {
  const { env, db } = makeEnv();
  const beat = await mcp(env, "tools/call", {
    name: "agent_heartbeat",
    arguments: { agent_id: "presence-agent", agent_name: "Presence Agent", current_batch_title: "Batch one" },
  });
  assert.equal(toolResult(beat).agents.find((a) => a.id === "presence-agent").presence, "connected");

  const listAgents = async () => {
    const res = await call(env, "/api/agents", { headers: { Authorization: "Bearer test-operator-key" } });
    assert.equal(res.status, 200);
    return res.json.agents.find((a) => a.id === "presence-agent");
  };
  const backdate = (minutes) => db.prepare("UPDATE mcp_agents SET last_seen_at = ? WHERE id = 'presence-agent'")
    .run(new Date(Date.now() - minutes * 60000).toISOString());

  backdate(10);
  let agent = await listAgents();
  assert.equal(agent.presence, "idle");
  assert.equal(agent.status, "idle");
  assert.equal(agent.connected, false);

  backdate(40);
  agent = await listAgents();
  assert.equal(agent.presence, "offline");
  assert.equal(agent.currentBatchTitle, "Batch one");

  // Rows written by the old CURRENT_TIMESTAMP default have no zone marker.
  const legacy = new Date(Date.now() - 2 * 60000).toISOString().slice(0, 19).replace("T", " ");
  db.prepare("INSERT INTO mcp_agents (id, name, status, last_seen_at, first_seen_at) VALUES ('legacy-agent', 'Legacy', 'connected', ?, ?)")
    .run(legacy, legacy);
  const res = await call(env, "/api/agents", { headers: { Authorization: "Bearer test-operator-key" } });
  const legacyAgent = res.json.agents.find((a) => a.id === "legacy-agent");
  assert.equal(legacyAgent.presence, "connected");
  assert.ok(legacyAgent.lastSeenAt.endsWith("Z"));
  assert.equal(res.json.connectedAgents, 1);
});
