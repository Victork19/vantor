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
    // Pre-0013 databases have no credential table; legacy key is the
    // break-glass path there. Full-schema envs must reject it.
    ...(throughMigration < "0013" ? { ALLOW_LEGACY_OPERATOR_KEY: "true" } : {}),
    ASSETS: { fetch: async () => new Response("asset", { status: 404 }) },
  };
  return { env, db };
}

async function call(env, path, { method = "GET", body, headers = {} } = {}) {
  const response = await worker.fetch(new Request(`https://worker.test${path}`, {
    method,
    headers: { "Content-Type": "application/json", Origin: "https://example.test", "x-vantor-desk": "1", ...headers },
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

const adminCookies = new WeakMap();
async function adminCookie(env) {
  if (!adminCookies.has(env)) {
    const login = await call(env, "/api/auth/login", {
      method: "POST", body: { email: "admin@example.com", password: "correct-horse-battery" },
    });
    assert.equal(login.status, 200);
    adminCookies.set(env, login.headers.get("set-cookie").split(";")[0]);
  }
  return adminCookies.get(env);
}
const credentialCache = new WeakMap();
async function issueCredential(env, agentId, role = "top", name = agentId) {
  if (!credentialCache.has(env)) credentialCache.set(env, new Map());
  const cache = credentialCache.get(env);
  const key = `${agentId}:${role}`;
  if (!cache.has(key)) {
    const res = await call(env, "/api/agents/credentials", {
      method: "POST", headers: { Cookie: await adminCookie(env) },
      body: { agent_id: agentId, name, role },
    });
    if (res.status !== 200) return null; // pre-0013: legacy break-glass
    cache.set(key, res.json.token);
  }
  return cache.get(key);
}
async function agentHeaders(env, agentId = "test-agent", role = "top", name) {
  const token = await issueCredential(env, agentId, role, name || agentId);
  return { Authorization: `Bearer ${token || "test-operator-key"}` };
}
async function issueApproval(env, kind, payload, agentId) {
  const res = await call(env, "/api/approvals", {
    method: "POST", headers: { Cookie: await adminCookie(env) },
    body: { kind, payload, agent_id: agentId },
  });
  assert.equal(res.status, 200, res.text);
  return res.json.approval_token;
}
async function mcp(env, method, params, headers = {}) {
  const agentId = params?.arguments?.agent_id || "test-agent";
  const auth = headers.Authorization ? {} : await agentHeaders(env, agentId, "top", params?.arguments?.agent_name);
  return call(env, "/mcp", {
    method: "POST",
    headers: { ...auth, "user-agent": "test-agent/1.0", ...headers },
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
test("login accepts plaintext when a stale hash is also configured (27 Dec lockout)", async () => {
  const { env } = makeEnv();
  // Hash of a different (stale) password beside the live plaintext.
  const salt = Buffer.from("0123456789abcdef");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("stale-old-password"), "PBKDF2", false, ["deriveBits"]);
  const derived = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 10000, hash: "SHA-256" }, key, 256);
  env.ADMIN_PASSWORD_HASH = `pbkdf2$10000$${salt.toString("base64url")}$${Buffer.from(derived).toString("base64url")}`;
  const ok = await call(env, "/api/auth/login", { method: "POST", body: { email: "admin@example.com", password: "correct-horse-battery" } });
  assert.equal(ok.status, 200);
  const stale = await call(env, "/api/auth/login", { method: "POST", body: { email: "admin@example.com", password: "stale-old-password" } });
  assert.equal(stale.status, 200);
  const wrong = await call(env, "/api/auth/login", { method: "POST", body: { email: "admin@example.com", password: "neither-password" } });
  assert.equal(wrong.status, 401);
});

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
  const operatorHealth = await call(env, "/api/outcomes/health", { headers: await agentHeaders(env) });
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
  for (const expected of ["list_outcomes", "queue_list", "queue_get", "claim_next", "claim_order", "release_order", "prepare_batch", "upload_proof", "set_status", "agent_heartbeat", "agents_list"]) {
    assert.ok(names.includes(expected), `missing MCP tool ${expected}`);
  }
  assert.ok(names.length >= 10, `expected 10+ MCP tools, got ${names.length}`);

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
    method: "POST", headers: await agentHeaders(env),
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
    const res = await call(env, "/api/agents", { headers: await agentHeaders(env) });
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
  const res = await call(env, "/api/agents", { headers: await agentHeaders(env) });
  const legacyAgent = res.json.agents.find((a) => a.id === "legacy-agent");
  assert.equal(legacyAgent.presence, "connected");
  assert.ok(legacyAgent.lastSeenAt.endsWith("Z"));
  assert.equal(res.json.connectedAgents, 1);
});

test("multi-agent claiming: claim_next splits work, conflicts 409, non-owner blocked, release frees", async () => {
  const { env, db } = makeEnv();
  const ids = ["vo_order0000000001", "vo_order0000000002", "vo_order0000000003"];
  for (const [index, id] of ids.entries()) {
    await seedOrder(db, {
      id, email: `buyer${index + 1}@example.com`,
      payment_reference: `vo_payref_claim_${index + 1}`, provider_reference: `chk_claim_${index + 1}`,
    });
  }
  await seedOrder(db, {
    id: "vo_order0000000009", status: "awaiting_payment", payment_status: "Pending",
    payment_reference: "vo_payref_claim_9", provider_reference: "chk_claim_9",
  });
  const tool = (name, args) => mcp(env, "tools/call", { name, arguments: args });
  const agentA = { agent_id: "agent-a", agent_name: "Agent A" };
  const agentB = { agent_id: "agent-b", agent_name: "Agent B" };
  const agentC = { agent_id: "agent-c", agent_name: "Agent C" };

  // Two agents claim_next and land on different orders.
  const claimA = await tool("claim_next", { ...agentA });
  assert.equal(toolResult(claimA).ok, true);
  assert.equal(toolResult(claimA).claimed, true);
  assert.equal(toolResult(claimA).entry.id, ids[0]);
  assert.deepEqual(
    [toolResult(claimA).assignment.agentId, toolResult(claimA).assignment.agentName],
    ["agent-a", "Agent A"],
  );
  assert.ok(toolResult(claimA).assignment.claimedAt);
  const claimB = await tool("claim_next", { ...agentB });
  assert.equal(toolResult(claimB).entry.id, ids[1]);
  assert.notEqual(toolResult(claimA).entry.id, toolResult(claimB).entry.id);

  // Same order, third agent: 409 naming the holder. Holder re-claim is idempotent.
  const conflict = await tool("claim_order", { id: ids[0], ...agentC });
  assert.equal(conflict.json.result.isError, true);
  assert.equal(toolResult(conflict).httpStatus, 409);
  assert.equal(toolResult(conflict).assignment.agentId, "agent-a");
  const reclaim = await tool("claim_order", { id: ids[0], ...agentA });
  assert.equal(toolResult(reclaim).ok, true);
  assert.equal(toolResult(reclaim).alreadyClaimed, true);
  assert.equal(toolResult(reclaim).assignment.claimedAt, toolResult(claimA).assignment.claimedAt);

  // Unpaid orders cannot be claimed.
  const unpaid = await tool("claim_order", { id: "vo_order0000000009", ...agentC });
  assert.equal(toolResult(unpaid).httpStatus, 409);
  assert.match(toolResult(unpaid).error, /Deposit is not verified/);

  // Non-owner prepare_batch is blocked; the owner prepares fine.
  const blockedPrepare = await tool("prepare_batch", {
    id: ids[0], title: "Hijack batch", summary: "Not my order", ...agentB,
  });
  assert.equal(blockedPrepare.json.result.isError, true);
  assert.equal(toolResult(blockedPrepare).httpStatus, 409);
  assert.match(toolResult(blockedPrepare).error, /claimed by Agent A/);
  const prepared = await tool("prepare_batch", {
    id: ids[0], title: "Batch one", summary: "Owner batch", count: 5, ...agentA,
  });
  assert.equal(toolResult(prepared).ok, true);
  assert.equal(toolResult(prepared).entry.assignedAgentId, "agent-a");

  // Buyer approves, then non-owner upload_proof is blocked and owner proof lands.
  const approved = await call(env, "/api/outcomes/approve", {
    method: "POST", body: { id: ids[0], token: "buyer-token", decision: "approve" },
  });
  assert.equal(approved.status, 200);
  assert.equal(approved.json.entry.assignment, undefined, "buyer shape carries no assignment");
  const blockedProof = await tool("upload_proof", {
    id: ids[0], title: "Hijack proof", detail: "Not my order", ...agentB,
  });
  assert.equal(blockedProof.json.result.isError, true);
  assert.equal(toolResult(blockedProof).httpStatus, 409);
  const proof = await tool("upload_proof", {
    id: ids[0], title: "Proof pack", detail: "Delivered by owner", ...agentA,
  });
  assert.equal(toolResult(proof).ok, true);
  assert.equal(toolResult(proof).entry.status, "proof_ready");

  // Queue entries expose assignment; the third order is still unclaimed.
  const queue = await tool("queue_list", { ...agentC });
  const byId = new Map(toolResult(queue).entries.map((entry) => [entry.id, entry]));
  assert.equal(byId.get(ids[0]).assignedAgentId, "agent-a");
  assert.equal(byId.get(ids[0]).assignment.agentName, "Agent A");
  assert.ok(byId.get(ids[0]).claimedAt);
  assert.equal(byId.get(ids[1]).assignedAgentId, "agent-b");
  assert.equal(byId.get(ids[2]).assignment, null);
  assert.equal(byId.get(ids[2]).assignedAgentId, null);

  // agents_list presence carries claimed orders per agent.
  const agents = await tool("agents_list", { ...agentA });
  const listedA = toolResult(agents).agents.find((agent) => agent.id === "agent-a");
  assert.equal(listedA.presence, "connected");
  assert.deepEqual(listedA.claimedOrderIds, [ids[0]]);
  assert.equal(listedA.claimedCount, 1);

  // Non-owner cannot release; owner release frees the order for another agent.
  const blockedRelease = await tool("release_order", { id: ids[1], ...agentC });
  assert.equal(toolResult(blockedRelease).httpStatus, 409);
  const released = await tool("release_order", { id: ids[1], ...agentB });
  assert.equal(toolResult(released).ok, true);
  assert.equal(toolResult(released).released, true);
  assert.equal(toolResult(released).entry.assignment, null);
  const claimAfterRelease = await tool("claim_order", { id: ids[1], ...agentC });
  assert.equal(toolResult(claimAfterRelease).ok, true);
  assert.equal(toolResult(claimAfterRelease).assignment.agentId, "agent-c");
  // Releasing an unclaimed order is an idempotent no-op.
  const noopRelease = await tool("release_order", { id: ids[2], ...agentC });
  assert.equal(toolResult(noopRelease).ok, true);
  assert.equal(toolResult(noopRelease).alreadyUnclaimed, true);

  // Pool drains: last order claimed, then claim_next honestly reports empty
  // (the unpaid order is never handed out).
  const claimLast = await tool("claim_next", { agent_id: "agent-d", agent_name: "Agent D" });
  assert.equal(toolResult(claimLast).entry.id, ids[2]);
  const empty = await tool("claim_next", { agent_id: "agent-e", agent_name: "Agent E" });
  assert.equal(toolResult(empty).ok, true);
  assert.equal(toolResult(empty).claimed, false);
  assert.equal(toolResult(empty).entry, null);

  const row = db.prepare("SELECT assigned_agent_id, assigned_agent_name, claimed_at FROM outcome_orders WHERE id = ?").get(ids[0]);
  assert.equal(row.assigned_agent_id, "agent-a");
  assert.equal(row.assigned_agent_name, "Agent A");
  assert.ok(row.claimed_at);
});

test("claiming before migration 0009 degrades to 503 and work continues unclaimed", async () => {
  const { env, db } = makeEnv({ throughMigration: "0008" });
  await seedOrder(db);
  const claim = await mcp(env, "tools/call", {
    name: "claim_next", arguments: { agent_id: "early-agent", agent_name: "Early Agent" },
  });
  assert.equal(claim.json.result.isError, true);
  assert.equal(toolResult(claim).httpStatus, 503);
  assert.match(toolResult(claim).error, /migration 0009/);
  const release = await mcp(env, "tools/call", {
    name: "release_order", arguments: { id: "vo_abcdef0123456789", agent_id: "early-agent" },
  });
  assert.equal(toolResult(release).httpStatus, 503);
  // The Worker must not add the 0009 columns itself, or the migration
  // would fail later on duplicate columns.
  const columns = db.prepare("PRAGMA table_info(outcome_orders)").all().map((c) => c.name);
  assert.ok(!columns.includes("assigned_agent_id"));
  // Queue and prepare still work, with assignment honestly null.
  const queue = await mcp(env, "tools/call", { name: "queue_list", arguments: { agent_id: "early-agent" } });
  assert.equal(toolResult(queue).entries[0].assignment, null);
  const prepared = await mcp(env, "tools/call", {
    name: "prepare_batch",
    arguments: { id: "vo_abcdef0123456789", title: "Batch one", summary: "Pre-migration batch", agent_id: "early-agent" },
  });
  assert.equal(toolResult(prepared).ok, true);
});

test("MCP connection pack is admin-only and copy-ready", async () => {
  const { env } = makeEnv();
  const unauth = await call(env, "/api/mcp-connection");
  assert.equal(unauth.status, 401);
  assert.ok(!unauth.text.includes("test-operator-key"));

  const cookie = await adminCookie(env);
  const template = await call(env, "/api/mcp-connection", { headers: { Cookie: cookie } });
  assert.equal(template.status, 200);
  assert.equal(template.json.url, "https://worker.test/mcp");
  assert.ok(!template.text.includes("test-operator-key"), "template carries no secret");
  assert.ok(template.json.tools.includes("catalog_create"));
  assert.ok(template.json.tools.includes("create_invoice"));

  const issued = await call(env, "/api/agents/credentials", {
    method: "POST", headers: { Cookie: cookie },
    body: { agent_id: "pack-agent", name: "Pack Agent", role: "worker" },
  });
  assert.equal(issued.status, 200);
  assert.match(issued.json.token, /^vant_agent_/);
  assert.ok(issued.json.config.includes(issued.json.token));
  assert.ok(issued.json.prompt.includes("claim_next"));
  assert.ok(!issued.json.tools.includes("create_invoice"), "worker pack has no top tools");
  // The issued credential actually authenticates, bound to its identity.
  const beat = await call(env, "/mcp", {
    method: "POST", headers: { Authorization: `Bearer ${issued.json.token}` },
    body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "agent_heartbeat", arguments: {} } },
  });
  assert.equal(toolResult(beat).you, "pack-agent");
});

test("agent tokens reported per agent; disconnect revokes heartbeat and claim, reconnect restores", async () => {
  const { env, db } = makeEnv();
  await seedOrder(db);
  const beat = await mcp(env, "tools/call", {
    name: "agent_heartbeat",
    arguments: { agent_id: "token-agent", agent_name: "Token Agent", tokens_spent_total: 12500, input_tokens_total: 9000, output_tokens_total: 3500 },
  });
  assert.equal(toolResult(beat).ok, true);
  const listed = toolResult(beat).agents.find((a) => a.id === "token-agent");
  assert.equal(listed.tokensSpent, 12500);
  assert.equal(listed.inputTokens, 9000);
  assert.equal(listed.outputTokens, 3500);
  // A stale lower report never rewinds spend.
  const stale = await mcp(env, "tools/call", {
    name: "agent_heartbeat",
    arguments: { agent_id: "token-agent", agent_name: "Token Agent", tokens_spent_total: 10 },
  });
  assert.equal(toolResult(stale).agents.find((a) => a.id === "token-agent").tokensSpent, 12500);
  const claim = await mcp(env, "tools/call", { name: "claim_next", arguments: { agent_id: "token-agent", agent_name: "Token Agent" } });
  assert.equal(toolResult(claim).claimed, true);
  const disconnected = await call(env, "/api/agents/disconnect", {
    method: "POST", headers: { Cookie: await adminCookie(env) },
    body: { id: "token-agent", reason: "Operator test disconnect" },
  });
  assert.equal(disconnected.status, 200);
  assert.equal(disconnected.json.agent.presence, "disconnected");
  assert.equal(disconnected.json.releasedClaims, 1);
  const blockedBeat = await mcp(env, "tools/call", { name: "agent_heartbeat", arguments: { agent_id: "token-agent", agent_name: "Token Agent" } });
  assert.equal(blockedBeat.status, 401, "revoked credential dies at the door");
  const blockedClaim = await mcp(env, "tools/call", { name: "claim_next", arguments: { agent_id: "token-agent", agent_name: "Token Agent" } });
  assert.equal(blockedClaim.status, 401);
  const reconnected = await call(env, "/api/agents/reconnect", {
    method: "POST", headers: { Cookie: await adminCookie(env) }, body: { id: "token-agent" },
  });
  assert.equal(reconnected.status, 200);
  assert.equal(reconnected.json.agent.revokedAt, null);
  const beatAgain = await mcp(env, "tools/call", { name: "agent_heartbeat", arguments: { agent_id: "token-agent", agent_name: "Token Agent" } });
  assert.equal(toolResult(beatAgain).ok, true);
});

test("mcp create_invoice approval gate, exact amount, link and whatsapp return", async () => {
  const { env, db } = makeEnv();
  const base = {
    agent_id: "invoice-agent", client_name: "Naseem International Academy",
    client_whatsapp: "+2348067314904", currency: "NGN",
    title: "School bundle deposit",
    items: [{ name: "School bundle pilot deposit", description: "Admissions plus fee collection, deposit half", quantity: 1, unit_price_minor: 6250000 }],
    expected_total_minor: 6250000,
    terms: "NGN 62,500 deposit to start the school bundle pilot, balance NGN 62,500 on proof pack delivery.",
    agreement_evidence: "WhatsApp reply 16:40 WAT: yes proceed with the deposit, send the invoice.",
    idempotency_key: "naseem-school-bundle-deposit-2026-12-27",
  };
  const count = () => db.prepare("SELECT COUNT(*) AS c FROM invoices").get().c;

  const noAgreement = toolResult(await mcp(env, "tools/call", { name: "create_invoice", arguments: { ...base, buyer_agreed_exact_amount_and_terms: false } }));
  assert.equal(noAgreement.ok, false);
  assert.equal(noAgreement.created, false);
  assert.match(noAgreement.error, /Approval gate/);
  assert.equal(count(), 0);

  const mismatch = toolResult(await mcp(env, "tools/call", { name: "create_invoice", arguments: { ...base, buyer_agreed_exact_amount_and_terms: true, expected_total_minor: 6000000 } }));
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.error, /Exact amount gate/);
  assert.equal(count(), 0);

  const noApproval = toolResult(await mcp(env, "tools/call", { name: "create_invoice", arguments: { ...base, buyer_agreed_exact_amount_and_terms: true } }));
  assert.equal(noApproval.ok, false);
  assert.match(noApproval.error, /approval_token is required/);
  assert.equal(count(), 0);

  const approvalToken = await issueApproval(env, "invoice",
    { client_name: base.client_name, currency: "NGN", expected_total_minor: 6250000, terms: base.terms }, "invoice-agent");
  const made = toolResult(await mcp(env, "tools/call", { name: "create_invoice", arguments: { ...base, buyer_agreed_exact_amount_and_terms: true, approval_token: approvalToken } }));
  assert.equal(made.ok, true);
  assert.equal(made.created, true);
  assert.equal(made.status, "Issued");
  assert.equal(made.total_minor, 6250000);
  assert.equal(made.amount_display, "NGN 62,500.00");
  assert.match(made.public_url, /^https:\/\/example\.test\/invoice\/.+/);
  assert.match(made.whatsapp_url, /^https:\/\/wa\.me\/2348067314904\?text=/);
  assert.ok(decodeURIComponent(made.whatsapp_url).includes(made.public_url));
  assert.equal(count(), 1);

  const token = made.public_url.split("/invoice/")[1];
  const pub = await call(env, `/api/public/invoices/${token}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.json.invoice_number, made.invoice_number);
  assert.equal(pub.json.total_minor, 6250000);
  assert.equal(pub.json.client_name, "Naseem International Academy");

  // Approval token is single-use: a second distinct invoice with it refuses.
  const reuse = toolResult(await mcp(env, "tools/call", { name: "create_invoice", arguments: { ...base, buyer_agreed_exact_amount_and_terms: true, approval_token: approvalToken, idempotency_key: "different-key" } }));
  assert.equal(reuse.ok, false);
  assert.match(reuse.error, /already used/);
  assert.equal(count(), 1);
  // Hash-only storage: no plaintext token in the row.
  assert.equal(db.prepare("SELECT public_token FROM invoices").get().public_token, null);

  const replay = toolResult(await mcp(env, "tools/call", { name: "create_invoice", arguments: { ...base, buyer_agreed_exact_amount_and_terms: true } }));
  assert.equal(replay.ok, true);
  assert.equal(replay.created, false);
  assert.equal(replay.idempotent_replay, true);
  assert.equal(replay.invoice_id, made.invoice_id);
  assert.equal(count(), 1);

  const list = await mcp(env, "tools/list", {});
  assert.ok(list.json.result.tools.some((t) => t.name === "create_invoice"));
});

test("promo guardrails: operator-only create, 50 percent cap, generic invalid, discounted checkout, per-email and cap limits", async () => {
  const { env, db } = makeEnv();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ checkout_url: "https://pay.example.test/promo", checkout_id: "chk_promo" });
  try { await promoGuardrails(env, db); } finally { globalThis.fetch = originalFetch; }
});
async function promoGuardrails(env, db) {
  const ng = { "cf-ipcountry": "NG" };
  // No auth: cannot create.
  let r = await call(env, "/api/outcomes/promo", { method: "POST", body: { code: "TEST20", percentOffDeposit: 20 } });
  assert.equal(r.status, 401);
  // Over the 50 percent cap: refused even for the operator.
  r = await call(env, "/api/outcomes/promo", { method: "POST", headers: { Cookie: await adminCookie(env) }, body: { code: "TEST90", percentOffDeposit: 90 } });
  assert.equal(r.status, 400);
  // Valid code, max 1 redemption.
  r = await call(env, "/api/outcomes/promo", { method: "POST", headers: { Cookie: await adminCookie(env) }, body: { code: "TEST20", percentOffDeposit: 20, maxRedemptions: 1 } });
  assert.equal(r.json.ok, true);
  // Validate: 20 percent off the ₦37,500 admissions deposit = ₦7,500 off.
  r = await call(env, "/api/outcomes/promo/validate", { method: "POST", headers: ng, body: { slug: "admissions", promoCode: "test20" } });
  assert.equal(r.json.ok, true);
  assert.equal(r.json.discountMinor, 750000);
  assert.equal(r.json.depositDisplay, "₦30,000");
  // Unknown code and slug-scoped mismatch give the same generic answer.
  const bad = await call(env, "/api/outcomes/promo/validate", { method: "POST", headers: ng, body: { slug: "admissions", promoCode: "NOPE99" } });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error, "That promo code is not valid for this pilot.");
  // Checkout stores the discounted deposit and reserves the code.
  const checkout = (email) => call(env, "/api/outcomes/checkout", { method: "POST", headers: ng, body: {
    slug: "admissions", name: "Buyer One", email, business: "Buyer School", consent: true,
    details: "We hold about 80 parent enquiries and follow up by hand today.", promoCode: "TEST20" } });
  r = await checkout("buyer@example.com");
  assert.equal(r.json.ok, true);
  assert.equal(r.json.promoDiscountMinor, 750000);
  const order = db.prepare("SELECT deposit_minor, deposit_before_promo_minor, promo_code FROM outcome_orders WHERE id = ?").get(r.json.id);
  assert.equal(order.deposit_minor, 3000000);
  assert.equal(order.deposit_before_promo_minor, 3750000);
  assert.equal(order.promo_code, "TEST20");
  // Cap reached: a second buyer cannot redeem the same code.
  r = await checkout("other@example.com");
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "That promo code is not valid for this pilot.");
}

test("mcp catalog gate: no evidence refuses, snapshot mismatch refuses, create update archive delete audit-logged", async () => {
  const { env, db } = makeEnv();
  const tool = async (name, args) => toolResult(await mcp(env, "tools/call", { name, arguments: { agent_id: "jacky-main", ...args } }));
  const evidence = "Victor 27 Dec voice: based on my approvals Jacky should delete current outcomes and add new ones through MCP.";
  const offer = { name: "Test Outcome Pilot", outcome: "A test outcome.", pilotNgn: 10000, depositNgn: 5000, pilotUsd: 7, rank: 9 };
  const approve = (payload) => issueApproval(env, "catalog", payload, "jacky-main");
  // Seeded catalog lists with the provider-cost comparison.
  let r = await tool("catalog_list", {});
  assert.equal(r.ok, true);
  assert.equal(r.count, 5);
  assert.match(r.offers.find((o) => o.slug === "fee-collection").alternative, /10 to 25 percent/);
  // Self-asserted approval is dead: no signed token, nothing created.
  r = await tool("catalog_create", { slug: "test-outcome", offer, approval_evidence: evidence });
  assert.equal(r.ok, false);
  assert.match(r.error, /approval_token is required/);
  // Signed approval for the exact payload creates and is audit-logged.
  r = await tool("catalog_create", { slug: "test-outcome", offer, approval_evidence: evidence,
    approval_token: await approve({ action: "catalog_create", slug: "test-outcome", offer }) });
  assert.equal(r.ok, true);
  assert.equal(r.action, "created");
  // Duplicate slug refused even with a fresh approval.
  const again = { name: "Again", outcome: "Again.", pilotNgn: 10000, depositNgn: 5000, pilotUsd: 7 };
  r = await tool("catalog_create", { slug: "test-outcome", offer: again, approval_evidence: evidence,
    approval_token: await approve({ action: "catalog_create", slug: "test-outcome", offer: again }) });
  assert.equal(r.ok, false);
  // Approval bound to a different payload refuses and changes nothing.
  r = await tool("catalog_update", { slug: "test-outcome", expected_name: "Test Outcome Pilot", expected_pilot_ngn: 10000,
    patch: { pilotNgn: 99999 }, approval_evidence: evidence,
    approval_token: await approve({ action: "catalog_update", slug: "test-outcome", expected_name: "Test Outcome Pilot", expected_pilot_ngn: 10000, patch: { pilotNgn: 12000 } }) });
  assert.equal(r.ok, false);
  assert.match(r.error, /does not match this exact payload/);
  assert.equal(db.prepare("SELECT pilot_ngn FROM outcome_catalog WHERE slug = 'test-outcome'").get().pilot_ngn, 10000);
  // Snapshot mismatch refuses and changes nothing.
  r = await tool("catalog_update", { slug: "test-outcome", expected_name: "Wrong Name", expected_pilot_ngn: 10000,
    patch: { pilotNgn: 12000 }, approval_evidence: evidence,
    approval_token: await approve({ action: "catalog_update", slug: "test-outcome", expected_name: "Wrong Name", expected_pilot_ngn: 10000, patch: { pilotNgn: 12000 } }) });
  assert.equal(r.ok, false);
  assert.match(r.error, /does not match/);
  assert.equal(db.prepare("SELECT pilot_ngn FROM outcome_catalog WHERE slug = 'test-outcome'").get().pilot_ngn, 10000);
  // Exact snapshot updates.
  r = await tool("catalog_update", { slug: "test-outcome", expected_name: "Test Outcome Pilot", expected_pilot_ngn: 10000,
    patch: { pilotNgn: 12000, depositNgn: 6000 }, approval_evidence: evidence,
    approval_token: await approve({ action: "catalog_update", slug: "test-outcome", expected_name: "Test Outcome Pilot", expected_pilot_ngn: 10000, patch: { pilotNgn: 12000, depositNgn: 6000 } }) });
  assert.equal(r.ok, true);
  assert.equal(r.offer.pilotNgn, 12000);
  // Archive hides it from the public offers endpoint.
  r = await tool("catalog_archive", { slug: "test-outcome", expected_name: "Test Outcome Pilot", expected_pilot_ngn: 12000,
    approval_evidence: evidence,
    approval_token: await approve({ action: "catalog_archive", slug: "test-outcome", expected_name: "Test Outcome Pilot", expected_pilot_ngn: 12000 }) });
  assert.equal(r.ok, true);
  const pub = await call(env, "/api/outcomes/offers", { headers: { "cf-ipcountry": "NG" } });
  assert.equal(pub.json.offers.some((o) => o.slug === "test-outcome"), false);
  assert.match(pub.json.offers.find((o) => o.slug === "admissions").alternative, /virtual assistant/i);
  // Delete refused while an order references the slug.
  await seedOrder(db, { id: "vo_catalogorder00001", slug: "test-outcome" });
  r = await tool("catalog_delete", { slug: "test-outcome", expected_name: "Test Outcome Pilot", expected_pilot_ngn: 12000,
    approval_evidence: evidence,
    approval_token: await approve({ action: "catalog_delete", slug: "test-outcome", expected_name: "Test Outcome Pilot", expected_pilot_ngn: 12000 }) });
  assert.equal(r.ok, false);
  assert.match(r.error, /catalog_archive/);
  db.prepare("DELETE FROM outcome_orders WHERE slug = 'test-outcome'").run();
  r = await tool("catalog_delete", { slug: "test-outcome", expected_name: "Test Outcome Pilot", expected_pilot_ngn: 12000,
    approval_evidence: evidence,
    approval_token: await approve({ action: "catalog_delete", slug: "test-outcome", expected_name: "Test Outcome Pilot", expected_pilot_ngn: 12000 }) });
  assert.equal(r.ok, true);
  assert.equal(r.action, "deleted");
  const audit = db.prepare("SELECT action, agent_id FROM catalog_audit ORDER BY created_at, rowid").all();
  assert.deepEqual(audit.map((a) => a.action), ["create", "update", "archive", "delete"]);
  assert.equal(audit.every((a) => a.agent_id === "jacky-main"), true);
});

test("adversarial: legacy key dead, worker scoped, impersonation refused", async () => {
  const { env, db } = makeEnv();
  await seedOrder(db);
  const legacy = await call(env, "/mcp", {
    method: "POST", headers: { Authorization: "Bearer test-operator-key" },
    body: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
  });
  assert.equal(legacy.status, 401, "shared operator key must be dead by default");

  const workerToken = await issueCredential(env, "worker-1", "worker");
  const asWorker = (name, args = {}) => call(env, "/mcp", {
    method: "POST", headers: { Authorization: `Bearer ${workerToken}` },
    body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
  });
  for (const tool of ["create_invoice", "catalog_create", "catalog_update", "catalog_archive", "catalog_delete"]) {
    const r = toolResult(await asWorker(tool, { slug: "admissions" }));
    assert.equal(r.ok, false, `${tool} must refuse workers`);
    assert.match(r.error, /top-agent only/);
  }
  const list = await call(env, "/mcp", {
    method: "POST", headers: { Authorization: `Bearer ${workerToken}` },
    body: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
  });
  const names = list.json.result.tools.map((t) => t.name);
  assert.ok(!names.includes("create_invoice") && !names.includes("catalog_delete"));

  const impersonate = await asWorker("agent_heartbeat", { agent_id: "jacky-main" });
  assert.match(impersonate.json.error.message, /does not match your credential/);

  const disconnect = await call(env, "/api/agents/disconnect", {
    method: "POST", headers: { Authorization: `Bearer ${workerToken}` }, body: { id: "worker-1" },
  });
  assert.equal(disconnect.status, 403, "worker cannot disconnect anyone");
  const promo = await call(env, "/api/outcomes/promo", {
    method: "POST", headers: { Authorization: `Bearer ${workerToken}` }, body: { code: "EVIL20", percentOffDeposit: 20 },
  });
  assert.equal(promo.status, 403);
  const catalog = await call(env, "/api/outcomes/catalog", {
    method: "POST", headers: { Authorization: `Bearer ${workerToken}` },
    body: { slug: "evil", name: "Evil", outcome: "Evil", pilotNgn: 1000, depositNgn: 500, pilotUsd: 1 },
  });
  assert.equal(catalog.status, 403);
  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM outcome_catalog WHERE slug = 'evil'").get().c, 0);
});

test("adversarial: CSRF, CORS allowlist and security headers", async () => {
  const { env } = makeEnv();
  const cookie = await adminCookie(env);
  const evilOrigin = await call(env, "/api/settings", {
    method: "PUT", headers: { Cookie: cookie, Origin: "https://evil.example" },
    body: { businessName: "HACKED", invoicePrefix: "VCO", defaultCurrency: "NGN" },
  });
  assert.equal(evilOrigin.status, 403);
  const noHeader = await call(env, "/api/settings", {
    method: "PUT", headers: { Cookie: cookie, "x-vantor-desk": "" },
    body: { businessName: "HACKED", invoicePrefix: "VCO", defaultCurrency: "NGN" },
  });
  assert.equal(noHeader.status, 403);
  const legit = await call(env, "/api/settings", {
    method: "PUT", headers: { Cookie: cookie },
    body: { businessName: "VANTORCO", invoicePrefix: "VCO", defaultCurrency: "NGN" },
  });
  assert.equal(legit.status, 200);

  const corsEvil = await call(env, "/api/outcomes/offers", { headers: { Origin: "https://evil.example" } });
  assert.notEqual(corsEvil.headers.get("access-control-allow-origin"), "https://evil.example");
  assert.notEqual(corsEvil.headers.get("access-control-allow-origin"), "*");
  const corsGood = await call(env, "/api/outcomes/offers", { headers: { Origin: "https://example.test" } });
  assert.equal(corsGood.headers.get("access-control-allow-origin"), "https://example.test");
  assert.match(corsGood.headers.get("content-security-policy") || "", /frame-ancestors 'none'/);
  assert.equal(corsGood.headers.get("x-frame-options"), "DENY");
  assert.match(corsGood.headers.get("strict-transport-security") || "", /max-age=/);
});

test("adversarial: paying the first checkout session after resume still queues the order", async () => {
  const { env, db } = makeEnv();
  const originalFetch = globalThis.fetch;
  let n = 0;
  globalThis.fetch = async () => Response.json({ checkout_url: `https://pay.example.test/${++n}`, checkout_id: `chk_s${n}` });
  try {
    const created = await call(env, "/api/outcomes/checkout", {
      method: "POST", headers: { "cf-ipcountry": "NG" },
      body: { slug: "admissions", name: "Buyer One", email: "buyer@example.com", business: "Buyer School", consent: true,
        details: "We hold a list of parent enquiries and follow up by hand today." },
    });
    assert.equal(created.json.ok, true);
    const resumed = await call(env, "/api/outcomes/checkout/resume", {
      method: "POST", body: { id: created.json.id, token: created.json.statusToken },
    });
    assert.equal(resumed.json.ok, true);
    const sessions = db.prepare("SELECT payment_reference, provider_reference FROM outcome_checkout_sessions WHERE order_id = ? ORDER BY created_at, rowid").all(created.json.id);
    assert.equal(sessions.length, 2);
    const first = sessions[0];
    const raw = JSON.stringify({ id: "evt_first_session", type: "collection.succeeded",
      data: { checkout_id: first.provider_reference, reference: first.payment_reference, status: "SUCCEEDED", amount: "37500.00", currency: "NGN" } });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = await hmacHex(`${timestamp}.${raw}`, "test-webhook-secret");
    const hook = await call(env, "/api/webhooks/bachs", {
      method: "POST", body: raw, headers: { "X-Bachs-Signature-V2": `t=${timestamp},v1=${signature}` },
    });
    assert.equal(hook.status, 200);
    const order = db.prepare("SELECT status, payment_status FROM outcome_orders WHERE id = ?").get(created.json.id);
    assert.equal(order.payment_status, "Successful");
    assert.equal(order.status, "queued");
  } finally { globalThis.fetch = originalFetch; }
});

test("adversarial: promo alias emails share one redemption; validate rate limited", async () => {
  const { env, db } = makeEnv();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ checkout_url: "https://pay.example.test/p", checkout_id: "chk_alias" });
  try {
    const cookie = await adminCookie(env);
    let r = await call(env, "/api/outcomes/promo", { method: "POST", headers: { Cookie: cookie },
      body: { code: "ALIAS20", percentOffDeposit: 20, maxRedemptions: 10 } });
    assert.equal(r.json.ok, true);
    const checkout = (email) => call(env, "/api/outcomes/checkout", { method: "POST", headers: { "cf-ipcountry": "NG" },
      body: { slug: "admissions", name: "Buyer One", email, business: "Buyer School", consent: true,
        details: "We hold a list of parent enquiries and follow up by hand today.", promoCode: "ALIAS20" } });
    r = await checkout("a.b+school@gmail.com");
    assert.equal(r.json.ok, true);
    r = await checkout("ab@googlemail.com");
    assert.equal(r.status, 400, "gmail alias must not redeem twice");
    const redemption = db.prepare("SELECT reserved_until AS expires_at, status FROM promo_redemptions WHERE code = 'ALIAS20'").get();
    assert.equal(redemption.status, "reserved");
    const holdMinutes = (Date.parse(redemption.expires_at) - Date.now()) / 60000;
    assert.ok(holdMinutes <= 31, `reservation hold ${holdMinutes} minutes must be short`);
    // Validate endpoint rate limit: 20 per 10 minutes per IP.
    let limited = null;
    for (let i = 0; i < 25; i += 1) {
      const v = await call(env, "/api/outcomes/promo/validate", { method: "POST",
        headers: { "cf-ipcountry": "NG", "cf-connecting-ip": "203.0.113.99" },
        body: { slug: "admissions", promoCode: "NOPE99" } });
      if (v.status === 429) { limited = v; break; }
    }
    assert.ok(limited, "promo validate must rate limit");
  } finally { globalThis.fetch = originalFetch; }
});

test("adversarial: deleted catalog never resurrects; desk save keeps alternative", async () => {
  const { env, db } = makeEnv();
  const cookie = await adminCookie(env);
  let r = await call(env, "/api/outcomes/offers", { headers: { "cf-ipcountry": "NG" } });
  assert.equal(r.json.offers.length, 5);
  db.prepare("UPDATE outcome_catalog SET active = 0").run();
  r = await call(env, "/api/outcomes/offers", { headers: { "cf-ipcountry": "NG" } });
  assert.equal(r.json.offers.length, 0, "archived catalog must stay empty, no hardcoded resurrection");
  r = await call(env, "/api/outcomes/catalog", { method: "POST", headers: { Cookie: cookie },
    body: { slug: "desk-save", name: "Desk Save Pilot", outcome: "Saved from desk.", pilotNgn: 10000, depositNgn: 5000,
      pilotUsd: 7, alternative: "Hiring a contractor costs more.", bundle: true, active: true } });
  assert.equal(r.status, 200, r.text);
  const row = db.prepare("SELECT alternative, bundle, active FROM outcome_catalog WHERE slug = 'desk-save'").get();
  assert.equal(row.alternative, "Hiring a contractor costs more.");
  assert.equal(row.bundle, 1);
  assert.equal(row.active, 1);
  // Zero and float prices refused.
  r = await call(env, "/api/outcomes/catalog", { method: "POST", headers: { Cookie: cookie },
    body: { slug: "free-lunch", name: "Free", outcome: "Free.", pilotNgn: 10000, depositNgn: 0, pilotUsd: 0 } });
  assert.equal(r.status, 400);
});

test("adversarial: logout revokes session; buyer decision must be exact; invoice tokens hash-only and rotate", async () => {
  const { env, db } = makeEnv();
  const cookie = await adminCookie(env);
  const created = await call(env, "/api/invoices", { method: "POST", headers: { Cookie: cookie },
    body: { client: "Client One", email: "client@example.com", currency: "NGN", title: "Pilot", status: "Issued",
      items: [{ name: "Pilot", quantity: 1, unitPrice: 1000 }] } });
  assert.equal(created.status, 200, created.text);
  const list = await call(env, "/api/invoices", { headers: { Cookie: cookie } });
  assert.ok(!list.text.includes("public_token"), "admin list carries no token material");
  const row = db.prepare("SELECT id, public_token FROM invoices").get();
  assert.equal(row.public_token, null);
  const link1 = await call(env, `/api/invoices/${row.id}/public-link`, { method: "POST", headers: { Cookie: cookie }, body: {} });
  const token1 = link1.json.token;
  const pub1 = await call(env, `/api/public/invoices/${token1}`);
  assert.equal(pub1.status, 200);
  assert.equal(pub1.json.client_email, undefined);
  const link2 = await call(env, `/api/invoices/${row.id}/public-link`, { method: "POST", headers: { Cookie: cookie }, body: {} });
  const token2 = link2.json.token;
  assert.notEqual(token1, token2);
  const oldDead = await call(env, `/api/public/invoices/${token1}`);
  assert.equal(oldDead.status, 404, "rotated link kills the previous one");

  await seedOrder(db, { status: "awaiting_approval" });
  const badDecision = await call(env, "/api/outcomes/approve", { method: "POST",
    body: { id: "vo_abcdef0123456789", token: "buyer-token", decision: "approved" } });
  assert.equal(badDecision.status, 400);
  assert.equal(db.prepare("SELECT status FROM outcome_orders WHERE id = 'vo_abcdef0123456789'").get().status, "awaiting_approval");

  const logout = await call(env, "/api/auth/logout", { method: "POST", headers: { Cookie: cookie }, body: {} });
  assert.equal(logout.status, 200);
  const reuse = await call(env, "/api/settings", { headers: { Cookie: cookie } });
  assert.equal(reuse.status, 401, "logged-out cookie must be revoked server-side");
});

test("adversarial: MCP batch cap and approval bound to another agent", async () => {
  const { env } = makeEnv();
  const topToken = await issueCredential(env, "jacky-main", "top");
  const batch = Array.from({ length: 21 }, (_, i) => ({ jsonrpc: "2.0", id: i, method: "tools/list", params: {} }));
  const r = await call(env, "/mcp", { method: "POST", headers: { Authorization: `Bearer ${topToken}` }, body: batch });
  assert.equal(r.status, 400);
  const approval = await issueApproval(env, "invoice",
    { client_name: "Client One", currency: "NGN", expected_total_minor: 100000, terms: "Pay deposit." }, "someone-else");
  const made = toolResult(await mcp(env, "tools/call", { name: "create_invoice", arguments: {
    agent_id: "jacky-main", client_name: "Client One", currency: "NGN", title: "Pilot",
    items: [{ name: "Pilot", quantity: 1, unit_price_minor: 100000 }],
    expected_total_minor: 100000, terms: "Pay deposit.",
    agreement_evidence: "Buyer said yes proceed send invoice today.",
    buyer_agreed_exact_amount_and_terms: true, approval_token: approval,
    idempotency_key: "wrong-agent-approval-test",
  } }));
  assert.equal(made.ok, false);
  assert.match(made.error, /different agent/);
});
