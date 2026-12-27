// VantorCo Outcomes marketplace API + operator MCP.
// Mounted from worker/index.js: /api/outcomes/* and /mcp.
// Direct checkout: buyers pay the pilot deposit through the existing Bachs
// checkout integration. No invoice step for marketplace buyers. The desk
// invoice flow is untouched. Payment counts only when the verified Bachs
// webhook marks the order paid.
// Storage: existing D1 binding env.DB, tables from migrations/0005_outcomes.sql.
// Operator auth: OPERATOR_KEY secret (Bearer or x-operator-key).
// Prices approved by Victor 27 Dec 2026. NGN is the approved home price;
// other countries see an indicative conversion and checkout charges the
// USD anchor deposit. Balance is due on proof pack delivery.

const OFFERS = [
  { slug: "admissions", rank: 1, name: "Admissions Push Pilot", outcome: "Every parent enquiry answered, followed up, and pushed to a school tour.", scope: "14 days, up to 100 parent enquiries", pilotNgn: 75000, depositNgn: 37500, pilotUsd: 50, subNgn: [100000, 150000], subUsd: [99, 99], subNote: "per month in admissions season", bundle: true },
  { slug: "fee-collection", rank: 2, name: "Fee Collection Cycle Pilot", outcome: "Fees collected and matched, without your staff chasing screenshots.", scope: "21 days, up to 200 debtors", pilotNgn: 75000, depositNgn: 37500, pilotUsd: 50, subNgn: [100000, 150000], subUsd: [99, 99], subNote: "per month in term", bundle: true },
  { slug: "delivery-recovery", rank: 3, name: "Delivery Recovery Pilot", outcome: "Every customer updated before they call you. Failed deliveries recovered the same week.", scope: "14 days, up to 100 parcels a day", pilotNgn: 100000, depositNgn: 50000, pilotUsd: 67, subNgn: [100000, 200000], subUsd: [149, 149], subNote: "per month by parcel volume", bundle: false },
  { slug: "document-chase", rank: 4, name: "Month End Document Chase Pilot", outcome: "Client documents in before deadline, without your team chasing.", scope: "One month end cycle, up to 30 clients", pilotNgn: 125000, depositNgn: 62500, pilotUsd: 83, subNgn: [100000, 250000], subUsd: [149, 249], subNote: "per month by client count", bundle: false },
  { slug: "dead-list-revival", rank: 5, name: "Dead List Revival Pilot", outcome: "We wake up your old enquiries and bring back booked calls.", scope: "14 days, up to 200 old enquiries", pilotNgn: 50000, depositNgn: 25000, pilotUsd: 33, subNgn: [50000, 100000], subUsd: [49, 99], subNote: "per month for ongoing revival", bundle: false },
];
const BUNDLE = { name: "School bundle: admissions plus fee collection", pilotNgn: 125000, depositNgn: 62500, pilotUsd: 83, subNgn: [150000, 200000], subUsd: [149, 199], subNote: "per month across the year" };

let catalogReady;
const catalogPayload = (offer) => ({
  slug: offer.slug, rank: Number(offer.rank || 1), name: String(offer.name || '').slice(0, 160),
  outcome: String(offer.outcome || '').slice(0, 600), pain: String(offer.pain || '').slice(0, 1200),
  buyer: String(offer.buyer || '').slice(0, 240), scope: String(offer.scope || '').slice(0, 240),
  pilotNgn: Math.max(0, Number(offer.pilotNgn || 0)), depositNgn: Math.max(0, Number(offer.depositNgn || 0)),
  pilotUsd: Math.max(0, Number(offer.pilotUsd || 0)), subNgn: [Math.max(0, Number(offer.subNgn?.[0] || 0)), Math.max(0, Number(offer.subNgn?.[1] || 0))],
  subUsd: [Math.max(0, Number(offer.subUsd?.[0] || 0)), Math.max(0, Number(offer.subUsd?.[1] || 0))],
  subNote: String(offer.subNote || '').slice(0, 160), included: Array.isArray(offer.included) ? offer.included.slice(0, 20) : [],
  notIncluded: Array.isArray(offer.notIncluded) ? offer.notIncluded.slice(0, 20) : [], proof: Array.isArray(offer.proof) ? offer.proof.slice(0, 20) : [],
  youSupply: String(offer.youSupply || '').slice(0, 600), bundle: Boolean(offer.bundle), active: offer.active === false ? 0 : 1,
});
const catalogRow = (row) => ({
  slug: row.slug, rank: Number(row.rank), name: row.name, outcome: row.outcome, pain: row.pain || '', buyer: row.buyer || '', scope: row.scope || '',
  pilotNgn: Number(row.pilot_ngn), depositNgn: Number(row.deposit_ngn), pilotUsd: Number(row.pilot_usd),
  subNgn: [Number(row.sub_ngn_low), Number(row.sub_ngn_high)], subUsd: [Number(row.sub_usd_low), Number(row.sub_usd_high)], subNote: row.sub_note || '',
  included: JSON.parse(row.included_json || '[]'), notIncluded: JSON.parse(row.not_included_json || '[]'), proof: JSON.parse(row.proof_json || '[]'),
  youSupply: row.you_supply || '', bundle: Boolean(row.bundle), active: Boolean(row.active),
});
async function ensureCatalog(env) {
  if (!env.DB) return;
  if (!catalogReady) {
    catalogReady = env.DB.prepare(`CREATE TABLE IF NOT EXISTS outcome_catalog (
      slug TEXT PRIMARY KEY, rank INTEGER NOT NULL DEFAULT 1, name TEXT NOT NULL, outcome TEXT NOT NULL,
      pain TEXT NOT NULL DEFAULT '', buyer TEXT NOT NULL DEFAULT '', scope TEXT NOT NULL DEFAULT '',
      pilot_ngn INTEGER NOT NULL DEFAULT 0, deposit_ngn INTEGER NOT NULL DEFAULT 0, pilot_usd INTEGER NOT NULL DEFAULT 0,
      sub_ngn_low INTEGER NOT NULL DEFAULT 0, sub_ngn_high INTEGER NOT NULL DEFAULT 0, sub_usd_low INTEGER NOT NULL DEFAULT 0,
      sub_usd_high INTEGER NOT NULL DEFAULT 0, sub_note TEXT NOT NULL DEFAULT '', included_json TEXT NOT NULL DEFAULT '[]',
      not_included_json TEXT NOT NULL DEFAULT '[]', proof_json TEXT NOT NULL DEFAULT '[]', you_supply TEXT NOT NULL DEFAULT '',
      bundle INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`).run().then(async () => {
      const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM outcome_catalog').first();
      if (Number(count?.count || 0)) return;
      const statements = OFFERS.map((offer) => { const o = catalogPayload(offer); return env.DB.prepare(`INSERT INTO outcome_catalog
        (slug, rank, name, outcome, pain, buyer, scope, pilot_ngn, deposit_ngn, pilot_usd, sub_ngn_low, sub_ngn_high, sub_usd_low, sub_usd_high, sub_note, included_json, not_included_json, proof_json, you_supply, bundle, active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(o.slug, o.rank, o.name, o.outcome, o.pain, o.buyer, o.scope, o.pilotNgn, o.depositNgn, o.pilotUsd, o.subNgn[0], o.subNgn[1], o.subUsd[0], o.subUsd[1], o.subNote, JSON.stringify(o.included), JSON.stringify(o.notIncluded), JSON.stringify(o.proof), o.youSupply, o.bundle ? 1 : 0, o.active); });
      if (statements.length) await env.DB.batch(statements);
    }).catch((error) => { catalogReady = undefined; throw error; });
  }
  await catalogReady;
}
async function catalogOffers(env, includeInactive = false) {
  if (!env.DB) return OFFERS;
  try {
    await ensureCatalog(env);
    const rows = await env.DB.prepare(`SELECT * FROM outcome_catalog ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY rank ASC, name ASC`).all();
    return rows.results?.length ? rows.results.map(catalogRow) : OFFERS;
  } catch { return OFFERS; }
}

// country: [currency, symbol, units per USD, locale, round to nearest]
// Rates table checked Dec 2026, rounded. Indicative display only.
const CURRENCIES = {
  US:["USD","$",1,"en-US",1], NG:["NGN","₦",1500,"en-NG",100], GH:["GHS","GH₵",12.5,"en-GH",10],
  KE:["KES","KSh ",129,"en-KE",10], ZA:["ZAR","R ",17.5,"en-ZA",10], EG:["EGP","E£ ",48,"en-EG",10],
  MA:["MAD","MAD ",9.9,"en-MA",5], TZ:["TZS","TSh ",2500,"en-TZ",500], UG:["UGX","USh ",3650,"en-UG",500],
  GB:["GBP","£",0.79,"en-GB",0.5], IE:["EUR","€",0.92,"en-IE",0.5], DE:["EUR","€",0.92,"de-DE",0.5],
  FR:["EUR","€",0.92,"fr-FR",0.5], ES:["EUR","€",0.92,"es-ES",0.5], IT:["EUR","€",0.92,"it-IT",0.5],
  NL:["EUR","€",0.92,"nl-NL",0.5], BE:["EUR","€",0.92,"nl-BE",0.5], AT:["EUR","€",0.92,"de-AT",0.5],
  PT:["EUR","€",0.92,"pt-PT",0.5], FI:["EUR","€",0.92,"fi-FI",0.5], GR:["EUR","€",0.92,"el-GR",0.5],
  CH:["CHF","CHF ",0.88,"de-CH",0.5], SE:["SEK","kr ",10.4,"sv-SE",5], NO:["NOK","kr ",10.8,"nb-NO",5],
  DK:["DKK","kr ",6.85,"da-DK",5], PL:["PLN","zł ",3.95,"pl-PL",1], CZ:["CZK","Kč ",23,"cs-CZ",10],
  HU:["HUF","Ft ",365,"hu-HU",100], RO:["RON","lei ",4.6,"ro-RO",1], TR:["TRY","₺",42,"tr-TR",10],
  UA:["UAH","₴",42,"uk-UA",10], RU:["RUB","₽",82,"ru-RU",50],
  IN:["INR","₹",89,"en-IN",10], PK:["PKR","Rs ",280,"en-PK",50], BD:["BDT","৳",122,"bn-BD",10],
  LK:["LKR","Rs ",300,"en-LK",100], NP:["NPR","Rs ",133,"ne-NP",50],
  PH:["PHP","₱",59,"en-PH",10], ID:["IDR","Rp ",16500,"id-ID",1000], VN:["VND","₫",26000,"vi-VN",1000],
  TH:["THB","฿",33,"th-TH",10], MY:["MYR","RM ",4.2,"en-MY",1], SG:["SGD","S$",1.29,"en-SG",0.5],
  JP:["JPY","¥",155,"ja-JP",10], KR:["KRW","₩",1380,"ko-KR",100], CN:["CNY","¥",7.2,"zh-CN",1],
  HK:["HKD","HK$",7.8,"en-HK",1], TW:["TWD","NT$",31,"zh-TW",10],
  AU:["AUD","A$",1.52,"en-AU",0.5], NZ:["NZD","NZ$",1.68,"en-NZ",0.5], CA:["CAD","C$",1.4,"en-CA",0.5],
  MX:["MXN","Mex$",18.5,"es-MX",5], BR:["BRL","R$",5.4,"pt-BR",1], CO:["COP","COL$",4100,"es-CO",1000],
  CL:["CLP","CLP$",950,"es-CL",100], PE:["PEN","S/ ",3.4,"es-PE",1],
  AE:["AED","AED ",3.67,"en-AE",1], SA:["SAR","SAR ",3.75,"en-SA",1], QA:["QAR","QAR ",3.64,"en-QA",1],
  IL:["ILS","₪",3.3,"he-IL",1],
};

async function pricing(request, env) {
  const offers = await catalogOffers(env);
  const cfCountry = request.cf && typeof request.cf.country === "string" ? request.cf.country.toUpperCase() : "";
  const headerCountry = (request.headers.get("cf-ipcountry") || "").toUpperCase();
  const country = CURRENCIES[cfCountry] ? cfCountry : CURRENCIES[headerCountry] ? headerCountry : "US";
  const [currency, symbol, rate, locale, roundTo] = CURRENCIES[country];
  const decimals = roundTo < 1 ? 2 : 0;
  const fmtLocal = (local) => {
    try {
      return new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(local);
    } catch { return symbol + local.toLocaleString("en-US"); }
  };
  const fromUsd = (usd) => fmtLocal(Math.round((usd * rate) / roundTo) * roundTo);
  const ngn = (v) => "₦" + v.toLocaleString("en-NG");
  const isNg = country === "NG";
  const priceSet = (o) => {
    const pilot = isNg ? ngn(o.pilotNgn) : fromUsd(o.pilotUsd);
    const deposit = isNg ? ngn(o.depositNgn) : fromUsd(o.pilotUsd / 2);
    const subLo = isNg ? ngn(o.subNgn[0]) : fromUsd(o.subUsd[0]);
    const subHi = isNg ? ngn(o.subNgn[1]) : fromUsd(o.subUsd[1]);
    const sub = (isNg ? o.subNgn[0] === o.subNgn[1] : o.subUsd[0] === o.subUsd[1]) ? subLo : subLo + " to " + subHi;
    return { pilotDisplay: pilot, depositDisplay: deposit, subDisplay: sub, subNote: o.subNote };
  };
  return {
    ok: true, country, detectedCountry: cfCountry || headerCountry || null, currency, symbol, locale,
    note: isNg
      ? "Prices in naira, as approved. Deposit is paid by direct checkout. Balance is due when your proof pack is delivered."
      : "Shown in your currency at an indicative rate. Deposit checkout charges the USD anchor; your bank converts. Balance is due when your proof pack is delivered.",
    offers: offers.map((o) => ({ slug: o.slug, ...priceSet(o) })),
    bundle: priceSet(BUNDLE),
  };
}

const json = (data, status = 200, extra = {}) => Response.json(data, { status, headers: { "Cache-Control": "no-store", ...extra } });
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e || "");
const safeProofLink = (value) => {
  try {
    const url = new URL(String(value || ""));
    return ["http:", "https:"].includes(url.protocol) ? url.toString().slice(0, 500) : "";
  } catch { return ""; }
};
const STATUSES = ["awaiting_payment", "payment_failed", "queued", "agent_working", "awaiting_approval", "approved", "in_delivery", "proof_ready", "needs_info", "rejected_by_user"];
const STATUS_LABELS = {
  awaiting_payment: "Deposit not paid yet", payment_failed: "Deposit payment failed",
  queued: "In queue, deposit verified", agent_working: "Agent working",
  awaiting_approval: "Your approval needed", approved: "Approved, delivery running",
  in_delivery: "Delivery running", proof_ready: "Proof uploaded",
  needs_info: "We need one thing from you", rejected_by_user: "You rejected this batch",
};

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function timingSafeEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function operatorAuth(request, env, controlRoomAdmin = false) {
  if (controlRoomAdmin) return true;
  if (!env.OPERATOR_KEY) return "unconfigured";
  const given = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "") || request.headers.get("x-operator-key") || "";
  return timingSafeEqual(given, env.OPERATOR_KEY) ? true : false;
}

let agentRegistryReady;
async function ensureAgentRegistry(env) {
  if (!env.DB) return;
  if (!agentRegistryReady) {
    agentRegistryReady = env.DB.batch([
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS mcp_agents (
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
      )`),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS mcp_agents_last_seen_idx ON mcp_agents(last_seen_at DESC)')
    ]).catch((error) => { agentRegistryReady = undefined; throw error; });
  }
  await agentRegistryReady;
}

async function recordMcpAgent(env, request, message) {
  if (!env.DB || !message) return;
  await ensureAgentRegistry(env);
  const client = message.params && message.params.clientInfo;
  const name = String(client?.name || request.headers.get('x-agent-name') || 'MCP agent').slice(0, 120);
  const version = String(client?.version || request.headers.get('x-agent-version') || '').slice(0, 80);
  const fingerprint = await sha256Hex(`${name}|${version}|${request.headers.get('user-agent') || ''}`);
  const id = `agent_${fingerprint.slice(0, 20)}`;
  const action = message.method === 'tools/call' ? String(message.params?.name || 'tools/call').slice(0, 120) : message.method;
  await env.DB.prepare(`INSERT INTO mcp_agents (id, name, version, status, current_action, user_agent)
    VALUES (?, ?, ?, 'connected', ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, version = excluded.version,
    status = 'connected', current_action = excluded.current_action, user_agent = excluded.user_agent,
    last_seen_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP`).bind(id, name, version || null, action, request.headers.get('user-agent') || null).run();
}

async function getOrder(env, id) {
  if (!env.DB || !/^vo_[a-z0-9]{8,32}$/.test(id || "")) return null;
  return env.DB.prepare("SELECT * FROM outcome_orders WHERE id = ?").bind(id).first();
}
async function proofFor(env, orderId) {
  const rows = await env.DB.prepare("SELECT title, detail, link, created_at AS uploadedAt FROM outcome_proof WHERE order_id = ? ORDER BY created_at ASC").bind(orderId).all();
  return rows.results || [];
}
function shapeOrder(row, proof, full) {
  if (!row) return null;
  const out = {
    id: row.id, slug: row.slug, offerName: row.offer_name, name: row.name, email: row.email,
    business: row.business, role: row.role, listSize: row.list_size,
    country: row.country, currency: row.currency,
    pilotDisplay: row.pilot_display, depositDisplay: row.deposit_display,
    status: row.status, statusLabel: STATUS_LABELS[row.status] || row.status,
    paymentStatus: row.payment_status,
    preparedBatch: row.prepared_batch_json ? JSON.parse(row.prepared_batch_json) : null,
    operatorNote: row.operator_note || "", proof: proof || [],
    createdAt: row.created_at, updatedAt: row.updated_at, paidAt: row.paid_at,
  };
  if (full) out.details = row.details;
  else out.detailsPreview = String(row.details || "").slice(0, 240);
  return out;
}

// Direct Bachs checkout for the deposit. Same provider contract the desk
// already uses: POST /v1/checkout-sessions with pricing, customer,
// reference, metadata, success and cancel urls.
async function createCheckout(env, order, origin, statusToken) {
  if (!env.BACHS_API_KEY) return { error: "Payment provider is not configured yet. Your place is saved; we will open checkout for you.", status: 503 };
  const reference = "vo_" + crypto.randomUUID().replaceAll("-", "");
  const amount = (order.deposit_minor / 100).toFixed(2);
  const success = `${origin}/outcomes/#/status?id=${encodeURIComponent(order.id)}&token=${encodeURIComponent(statusToken)}&checkout_id={CHECKOUT_ID}`;
  const response = await fetch("https://api.bachs.io/v1/checkout-sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.BACHS_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      pricing: { currency: order.checkout_currency, amount },
      customer: { email: order.email, name: order.name },
      reference,
      metadata: { outcome_order_id: order.id, slug: order.slug },
      success_url: success,
      cancel_url: `${origin}/outcomes/#/status?id=${encodeURIComponent(order.id)}&token=${encodeURIComponent(statusToken)}`,
    }),
  });
  const result = await response.json().catch(() => ({}));
  const checkoutUrl = result.checkout_url || result.checkoutUrl;
  const checkoutId = result.checkout_id || result.checkoutId;
  if (!response.ok || !checkoutUrl) {
    const providerMessage = (result.error && result.error.message) || result.message || result.detail || `Provider returned HTTP ${response.status}`;
    return { error: `Checkout could not be created: ${providerMessage}. Your place is saved; try again from your dashboard.`, status: 502 };
  }
  await env.DB.prepare("UPDATE outcome_orders SET payment_reference = ?, provider_reference = ?, payment_status = 'Pending', status = 'awaiting_payment', updated_at = CURRENT_TIMESTAMP WHERE id = ?")
    .bind(reference, checkoutId || null, order.id).run();
  return { checkout_url: checkoutUrl, checkout_id: checkoutId };
}

// Called from the existing verified Bachs webhook in worker/index.js.
export async function outcomesPaymentEvent(env, body, event) {
  try {
    if (!env.DB || !event) return;
    const order = await env.DB.prepare("SELECT * FROM outcome_orders WHERE provider_reference = ? OR payment_reference = ?")
      .bind(event.checkout_id || "", event.reference || "").first();
    if (!order) return;
    if (body.type === "collection.succeeded" && event.status === "SUCCEEDED"
      && Math.round(Number(event.amount) * 100) === Number(order.deposit_minor)
      && event.currency === order.checkout_currency) {
      await env.DB.prepare("UPDATE outcome_orders SET payment_status = 'Successful', status = 'queued', paid_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND payment_status != 'Successful'")
        .bind(order.id).run();
    }
    if (body.type === "collection.failed") {
      await env.DB.prepare("UPDATE outcome_orders SET payment_status = 'Failed', status = 'payment_failed', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND payment_status = 'Pending'")
        .bind(order.id).run();
    }
  } catch { /* webhook must still be accepted; reconciliation reads order state */ }
}

// Shared operator update. Dashboard REST and MCP run through here so the
// approval gate can never diverge between surfaces.
async function applyOperatorUpdate(env, id, update) {
  const row = await getOrder(env, id);
  if (!row) return { httpStatus: 404, payload: { ok: false, error: "Order not found." } };
  const next = update.status;
  if (next && !STATUSES.includes(next)) return { httpStatus: 400, payload: { ok: false, error: "Unknown status. Valid: " + STATUSES.join(", ") } };
  if (row.payment_status !== "Successful" && next && !["awaiting_payment", "payment_failed", "needs_info"].includes(next)) {
    return { httpStatus: 409, payload: { ok: false, error: "Deposit is not verified yet. Work starts after the verified webhook marks it paid." } };
  }
  const decided = ["approved", "in_delivery", "proof_ready", "rejected_by_user"].includes(row.status);
  if (next === "awaiting_approval" && decided) {
    return { httpStatus: 409, payload: { ok: false, error: "Buyer already decided on this batch. Approval or rejection cannot be undone by preparing again." } };
  }
  if ((next === "in_delivery" || next === "proof_ready") && !["approved", "in_delivery", "proof_ready"].includes(row.status)) {
    return { httpStatus: 409, payload: { ok: false, error: "Approval gate: the buyer must approve the prepared batch before delivery or proof. Current status: " + row.status } };
  }
  let preparedJson = row.prepared_batch_json;
  if (update.preparedBatch && typeof update.preparedBatch === "object") {
    preparedJson = JSON.stringify({
      title: String(update.preparedBatch.title || "").slice(0, 200),
      summary: String(update.preparedBatch.summary || "").slice(0, 2000),
      count: Number(update.preparedBatch.count) || null,
      preparedAt: new Date().toISOString(),
    });
  }
  if (update.proof && typeof update.proof === "object") {
    if (!["approved", "in_delivery", "proof_ready"].includes(row.status)) {
      return { httpStatus: 409, payload: { ok: false, error: "Approval gate: proof uploads only after buyer approval." } };
    }
    await env.DB.prepare("INSERT INTO outcome_proof (id, order_id, title, detail, link) VALUES (?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), id, String(update.proof.title || "Proof").slice(0, 200),
        String(update.proof.detail || "").slice(0, 2000), safeProofLink(update.proof.link)).run();
  }
  await env.DB.prepare("UPDATE outcome_orders SET status = ?, prepared_batch_json = ?, operator_note = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
    .bind(next || row.status, preparedJson, update.note ? String(update.note).slice(0, 1000) : row.operator_note, id).run();
  const fresh = await getOrder(env, id);
  return { httpStatus: 200, payload: { ok: true, entry: shapeOrder(fresh, await proofFor(env, id), true) } };
}

// ---- MCP (remote HTTP JSON-RPC) ----
const MCP_TOOLS = [
  { name: "list_outcomes", description: "List the five outcome pilots with approved prices.", inputSchema: { type: "object", properties: {} } },
  { name: "queue_list", description: "List outcome orders, optionally filtered by status. Full buyer details for the operator. Token hashes never returned.", inputSchema: { type: "object", properties: { status: { type: "string", enum: STATUSES }, limit: { type: "number" } } } },
  { name: "queue_get", description: "Get one outcome order by id, with proof.", inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "prepare_batch", description: "Prepare a work batch for buyer approval. Sets awaiting_approval. Blocked before deposit is verified and after buyer decision.", inputSchema: { type: "object", properties: { id: { type: "string" }, title: { type: "string" }, summary: { type: "string" }, count: { type: "number" } }, required: ["id", "title", "summary"] } },
  { name: "upload_proof", description: "Upload proof to the buyer dashboard. Approval gate blocks this before buyer approval.", inputSchema: { type: "object", properties: { id: { type: "string" }, title: { type: "string" }, detail: { type: "string" }, link: { type: "string" }, status: { type: "string", enum: ["in_delivery", "proof_ready"] } }, required: ["id", "title", "detail"] } },
  { name: "set_status", description: "Move an order to agent_working or needs_info, with a note the buyer can see.", inputSchema: { type: "object", properties: { id: { type: "string" }, status: { type: "string", enum: ["agent_working", "needs_info"] }, note: { type: "string" } }, required: ["id", "status"] } },
];
const rpcError = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
const mcpResult = (payload, isError = false) => ({ content: [{ type: "text", text: JSON.stringify(payload) }], structuredContent: payload, isError });

async function mcpCallTool(env, name, args) {
  if (name === "list_outcomes") {
    const offers = await catalogOffers(env);
    return mcpResult({ ok: true, offers: offers.map((o) => ({ slug: o.slug, name: o.name, outcome: o.outcome, pilotNgn: o.pilotNgn, depositNgn: o.depositNgn, pilotUsd: o.pilotUsd })), bundle: BUNDLE });
  }
  if (!env.DB) return mcpResult({ ok: false, error: "Database binding is missing. Nothing was read or stored." }, true);
  if (name === "queue_list") {
    if (args.status && !STATUSES.includes(args.status)) return mcpResult({ ok: false, error: "Unknown status filter." }, true);
    const limit = Math.min(Number(args.limit) || 50, 200);
    const rows = args.status
      ? await env.DB.prepare("SELECT * FROM outcome_orders WHERE status = ? ORDER BY created_at DESC LIMIT ?").bind(args.status, limit).all()
      : await env.DB.prepare("SELECT * FROM outcome_orders ORDER BY created_at DESC LIMIT ?").bind(limit).all();
    const entries = [];
    for (const row of rows.results || []) entries.push(shapeOrder(row, await proofFor(env, row.id), true));
    return mcpResult({ ok: true, count: entries.length, entries });
  }
  if (name === "queue_get") {
    const row = await getOrder(env, args.id);
    if (!row) return mcpResult({ ok: false, error: "Order not found." }, true);
    return mcpResult({ ok: true, entry: shapeOrder(row, await proofFor(env, row.id), true) });
  }
  if (name === "prepare_batch") {
    const r = await applyOperatorUpdate(env, args.id, { status: "awaiting_approval", preparedBatch: { title: args.title, summary: args.summary, count: args.count } });
    return mcpResult(r.payload, r.httpStatus !== 200);
  }
  if (name === "upload_proof") {
    const r = await applyOperatorUpdate(env, args.id, { status: args.status || "proof_ready", proof: { title: args.title, detail: args.detail, link: args.link } });
    return mcpResult(r.payload, r.httpStatus !== 200);
  }
  if (name === "set_status") {
    const r = await applyOperatorUpdate(env, args.id, { status: args.status, note: args.note });
    return mcpResult(r.payload, r.httpStatus !== 200);
  }
  return null;
}

async function handleMcp(request, env, cors) {
  if (request.method === "GET") return json({ ok: false, error: "MCP endpoint is POST only. No SSE stream is offered." }, 405, cors);
  const auth = operatorAuth(request, env);
  if (auth === "unconfigured") return json(rpcError(null, -32001, "Operator MCP is not configured yet. Set the OPERATOR_KEY secret, then connect with Authorization: Bearer <OPERATOR_KEY>."), 503, cors);
  if (!auth) return json(rpcError(null, -32001, "Unauthorized: send Authorization: Bearer <OPERATOR_KEY> or x-operator-key."), 401, cors);
  let body;
  try { body = await request.json(); } catch { return json(rpcError(null, -32700, "Parse error."), 400, cors); }
  const handleOne = async (msg) => {
    if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return rpcError(msg && msg.id, -32600, "Invalid request.");
    await recordMcpAgent(env, request, msg).catch(() => undefined);
    if (msg.method.startsWith("notifications/")) return null;
    const id = msg.id ?? null;
    if (msg.method === "initialize") {
      const asked = msg.params && msg.params.protocolVersion;
      const version = ["2025-06-18", "2025-03-26", "2024-11-05"].includes(asked) ? asked : "2025-03-26";
      return { jsonrpc: "2.0", id, result: { protocolVersion: version, capabilities: { tools: {} }, serverInfo: { name: "vantorco-outcomes-operator", version: "1.0.0" } } };
    }
    if (msg.method === "ping") return { jsonrpc: "2.0", id, result: {} };
    if (msg.method === "tools/list") return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };
    if (msg.method === "tools/call") {
      const name = msg.params && msg.params.name;
      const args = (msg.params && msg.params.arguments) || {};
      if (!MCP_TOOLS.some((t) => t.name === name)) return rpcError(id, -32602, "Unknown tool: " + name);
      return { jsonrpc: "2.0", id, result: await mcpCallTool(env, name, args) };
    }
    return rpcError(id, -32601, "Method not found: " + msg.method);
  };
  if (Array.isArray(body)) {
    const out = [];
    for (const msg of body) { const r = await handleOne(msg); if (r) out.push(r); }
    return out.length ? json(out, 200, cors) : new Response(null, { status: 202, headers: cors });
  }
  const single = await handleOne(body);
  return single ? json(single, 200, cors) : new Response(null, { status: 202, headers: cors });
}

export async function handleOutcomes(request, env, url, cors, controlRoomAdmin = false) {
  const path = url.pathname;
  const origin = env.FRONTEND_ORIGIN || url.origin;
  try {
    if (path === "/mcp") return handleMcp(request, env, cors);

    if (path === "/api/outcomes/health" && request.method === "GET") {
      let database = "missing";
      if (env.DB) {
        try {
          const r = await env.DB.prepare("SELECT count(*) AS count FROM sqlite_master WHERE type = 'table' AND name IN ('outcome_orders','outcome_proof')").first();
          database = Number(r && r.count) === 2 ? "connected" : "migration-pending";
        } catch { database = "error"; }
      }
      return json({
        ok: database === "connected", service: "vantorco-outcomes", database,
        outcomes: (await catalogOffers(env)).length,
        checkout: env.BACHS_API_KEY ? "bachs-direct" : "not-configured",
        operatorDashboard: env.OPERATOR_KEY ? "key-protected" : "not-configured",
        mcp: env.OPERATOR_KEY ? "key-protected" : "not-configured",
        mcpPath: "/mcp", mcpTools: MCP_TOOLS.map((t) => t.name),
        time: new Date().toISOString(),
      }, database === "connected" ? 200 : 503, cors);
    }
    if (path === "/api/outcomes/locale" && request.method === "GET") return json(await pricing(request, env), 200, cors);
    if (path === "/api/outcomes/offers" && request.method === "GET") {
      const offers = await catalogOffers(env);
      const p = await pricing(request, env);
      return json({ ok: true, currency: p.currency, note: p.note, bundle: { ...BUNDLE, ...p.bundle }, offers: offers.map((o, i) => ({ ...o, ...p.offers[i] })) }, 200, cors);
    }

    if (path === "/api/outcomes/checkout" && request.method === "POST") {
      if (!env.DB) return json({ ok: false, error: "Database binding is missing. Nothing was stored." }, 503, cors);
      const body = await request.json().catch(() => ({}));
      const offers = await catalogOffers(env);
      const offer = offers.find((o) => o.slug === body.slug);
      const bundle = body.slug === "school-bundle";
      if (!offer && !bundle) return json({ ok: false, error: "Pick one of the five outcomes first." }, 400, cors);
      const chosen = bundle ? BUNDLE : offer;
      const name = String(body.name || "").trim().slice(0, 120);
      const email = String(body.email || "").trim().toLowerCase().slice(0, 200);
      const business = String(body.business || "").trim().slice(0, 160);
      const details = String(body.details || "").trim().slice(0, 4000);
      if (name.length < 2) return json({ ok: false, error: "Your name is needed so we know who approves the work." }, 400, cors);
      if (!emailOk(email)) return json({ ok: false, error: "A working email is needed for checkout and your proof pack." }, 400, cors);
      if (business.length < 2) return json({ ok: false, error: "Your school or business name is needed." }, 400, cors);
      if (details.length < 40) return json({ ok: false, error: "Tell us a little more: what list you hold, roughly how many names, and how you handle it today. 40 characters minimum." }, 400, cors);
      if (body.consent !== true) return json({ ok: false, error: "Approval gate consent is required: nothing sends in your name until you approve it." }, 400, cors);
      const p = await pricing(request, env);
      const priced = bundle ? p.bundle : p.offers[offers.indexOf(offer)];
      const isNg = p.country === "NG";
      const checkoutCurrency = isNg ? "NGN" : "USD";
      const depositMinor = isNg ? chosen.depositNgn * 100 : Math.round((chosen.pilotUsd / 2) * 100);
      const id = "vo_" + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
      const statusToken = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
      await env.DB.prepare(`INSERT INTO outcome_orders
        (id, slug, offer_name, name, email, business, role, list_size, details, country, currency,
         pilot_display, deposit_display, deposit_minor, checkout_currency, status, payment_status, token_hash)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'awaiting_payment', 'Unpaid', ?)`)
        .bind(id, body.slug, chosen.name, name, email, business,
          String(body.role || "").slice(0, 120), String(body.listSize || "").slice(0, 80), details,
          p.country, p.currency, priced.pilotDisplay, priced.depositDisplay,
          depositMinor, checkoutCurrency, await sha256Hex(statusToken)).run();
      const order = await getOrder(env, id);
      const checkout = await createCheckout(env, order, origin, statusToken);
      return json({
        ok: true, stored: true, id, statusToken,
        status: "awaiting_payment", statusLabel: STATUS_LABELS.awaiting_payment,
        pilotDisplay: priced.pilotDisplay, depositDisplay: priced.depositDisplay,
        checkout_url: checkout.checkout_url || null,
        checkout_error: checkout.error || null,
        next: checkout.checkout_url
          ? "Pay the deposit by direct checkout. Your pilot enters the queue the moment payment is verified by webhook. Nothing sends in your name until you approve the first batch."
          : "Your place is saved. Open your dashboard to pay the deposit when checkout is ready.",
      }, checkout.checkout_url ? 200 : 202, cors);
    }

    if (path === "/api/outcomes/checkout/resume" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const row = await getOrder(env, body.id);
      if (!row || !timingSafeEqual(await sha256Hex(String(body.token || "")), row.token_hash)) {
        return json({ ok: false, error: "Order not found. Check your status link." }, 404, cors);
      }
      if (row.payment_status === "Successful") return json({ ok: false, error: "Deposit already verified. Your pilot is in the queue." }, 409, cors);
      const checkout = await createCheckout(env, row, origin, String(body.token));
      if (!checkout.checkout_url) return json({ ok: false, error: checkout.error }, checkout.status || 502, cors);
      return json({ ok: true, checkout_url: checkout.checkout_url }, 200, cors);
    }

    if (path === "/api/outcomes/status" && request.method === "GET") {
      const row = await getOrder(env, url.searchParams.get("id"));
      const token = url.searchParams.get("token") || "";
      if (!row || !timingSafeEqual(await sha256Hex(token), row.token_hash)) {
        return json({ ok: false, error: "Order not found. Check your status link." }, 404, cors);
      }
      return json({ ok: true, entry: shapeOrder(row, await proofFor(env, row.id), false) }, 200, cors);
    }

    if (path === "/api/outcomes/approve" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const row = await getOrder(env, body.id);
      if (!row || !timingSafeEqual(await sha256Hex(String(body.token || "")), row.token_hash)) {
        return json({ ok: false, error: "Order not found. Check your status link." }, 404, cors);
      }
      if (row.status !== "awaiting_approval") {
        return json({ ok: false, error: "Nothing is waiting for your approval right now. Current status: " + (STATUS_LABELS[row.status] || row.status) }, 409, cors);
      }
      const next = body.decision === "reject" ? "rejected_by_user" : "approved";
      await env.DB.prepare("UPDATE outcome_orders SET status = ?, decided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(next, row.id).run();
      const fresh = await getOrder(env, row.id);
      return json({ ok: true, entry: shapeOrder(fresh, await proofFor(env, row.id), false) }, 200, cors);
    }

    if (path === "/api/outcomes/catalog" && (request.method === "GET" || request.method === "POST")) {
      const auth = operatorAuth(request, env, controlRoomAdmin);
      if (auth === "unconfigured") return json({ ok: false, error: "Operator dashboard is not configured yet." }, 503, cors);
      if (!auth) return json({ ok: false, error: "Unauthorized." }, 401, cors);
      if (!env.DB) return json({ ok: false, error: "Database binding is missing." }, 503, cors);
      await ensureCatalog(env);
      if (request.method === "GET") return json({ ok: true, offers: await catalogOffers(env, true) }, 200, cors);
      const body = await request.json().catch(() => ({}));
      const slug = String(body.slug || "").trim().toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
      if (!slug) return json({ ok: false, error: "A product slug is required." }, 400, cors);
      const current = await env.DB.prepare("SELECT * FROM outcome_catalog WHERE slug = ?").bind(slug).first();
      const base = current ? catalogRow(current) : { slug, rank: 1, name: "New outcome", outcome: "", pain: "", buyer: "", scope: "", pilotNgn: 0, depositNgn: 0, pilotUsd: 0, subNgn: [0, 0], subUsd: [0, 0], subNote: "", included: [], notIncluded: [], proof: [], youSupply: "", bundle: false, active: true };
      const o = catalogPayload({ ...base, ...body, slug, subNgn: body.subNgn || base.subNgn, subUsd: body.subUsd || base.subUsd, active: body.active !== false });
      if (!o.name || !o.outcome || !o.pilotNgn || !o.depositNgn) return json({ ok: false, error: "Name, outcome, pilot price, and deposit are required." }, 400, cors);
      await env.DB.prepare(`INSERT INTO outcome_catalog
        (slug, rank, name, outcome, pain, buyer, scope, pilot_ngn, deposit_ngn, pilot_usd, sub_ngn_low, sub_ngn_high, sub_usd_low, sub_usd_high, sub_note, included_json, not_included_json, proof_json, you_supply, bundle, active, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(slug) DO UPDATE SET rank=excluded.rank, name=excluded.name, outcome=excluded.outcome, pain=excluded.pain, buyer=excluded.buyer, scope=excluded.scope, pilot_ngn=excluded.pilot_ngn, deposit_ngn=excluded.deposit_ngn, pilot_usd=excluded.pilot_usd, sub_ngn_low=excluded.sub_ngn_low, sub_ngn_high=excluded.sub_ngn_high, sub_usd_low=excluded.sub_usd_low, sub_usd_high=excluded.sub_usd_high, sub_note=excluded.sub_note, included_json=excluded.included_json, not_included_json=excluded.not_included_json, proof_json=excluded.proof_json, you_supply=excluded.you_supply, bundle=excluded.bundle, active=excluded.active, updated_at=CURRENT_TIMESTAMP`)
        .bind(o.slug, o.rank, o.name, o.outcome, o.pain, o.buyer, o.scope, o.pilotNgn, o.depositNgn, o.pilotUsd, o.subNgn[0], o.subNgn[1], o.subUsd[0], o.subUsd[1], o.subNote, JSON.stringify(o.included), JSON.stringify(o.notIncluded), JSON.stringify(o.proof), o.youSupply, o.bundle ? 1 : 0, o.active).run();
      return json({ ok: true, offer: o }, 200, cors);
    }

    if (path === "/api/agents" && request.method === "GET") {
      const auth = operatorAuth(request, env, controlRoomAdmin);
      if (auth === "unconfigured") return json({ ok: false, error: "Operator access is not configured yet." }, 503, cors);
      if (!auth) return json({ ok: false, error: "Unauthorized." }, 401, cors);
      if (!env.DB) return json({ ok: false, error: "Database binding is missing." }, 503, cors);
      await ensureAgentRegistry(env);
      const rows = await env.DB.prepare("SELECT id, name, version, status, current_action AS currentAction, last_error AS lastError, last_seen_at AS lastSeenAt, first_seen_at AS firstSeenAt FROM mcp_agents ORDER BY last_seen_at DESC").all();
      return json({ ok: true, agents: rows.results || [] }, 200, cors);
    }

    if (path === "/api/outcomes/operator/queue" && request.method === "GET") {
      const auth = operatorAuth(request, env, controlRoomAdmin);
      if (auth === "unconfigured") return json({ ok: false, error: "Operator dashboard is not configured yet. Set the OPERATOR_KEY secret." }, 503, cors);
      if (!auth) return json({ ok: false, error: "Wrong operator key." }, 401, cors);
      const status = url.searchParams.get("status") || "";
      const rows = status
        ? await env.DB.prepare("SELECT * FROM outcome_orders WHERE status = ? ORDER BY created_at DESC LIMIT 200").bind(status).all()
        : await env.DB.prepare("SELECT * FROM outcome_orders ORDER BY created_at DESC LIMIT 200").all();
      const entries = [];
      for (const row of rows.results || []) entries.push(shapeOrder(row, await proofFor(env, row.id), true));
      return json({ ok: true, count: entries.length, entries }, 200, cors);
    }

    if (path === "/api/outcomes/operator/update" && request.method === "POST") {
      const auth = operatorAuth(request, env, controlRoomAdmin);
      if (auth === "unconfigured") return json({ ok: false, error: "Operator dashboard is not configured yet. Set the OPERATOR_KEY secret first." }, 503, cors);
      if (!auth) return json({ ok: false, error: "Wrong operator key." }, 401, cors);
      const body = await request.json().catch(() => ({}));
      const r = await applyOperatorUpdate(env, body.id, body);
      return json(r.payload, r.httpStatus, cors);
    }

    return json({ ok: false, error: "Unknown outcomes route." }, 404, cors);
  } catch (err) {
    return json({ ok: false, error: "Something failed on our side. If you paid, payment is verified by webhook before work starts. Email bigvik.dev@gmail.com with your order id." }, 500, cors);
  }
}
