// VantorCo Outcomes marketplace API + operator MCP.
// Mounted from worker/index.js: /api/outcomes/* and /mcp.
// Direct checkout: buyers pay the pilot deposit through the existing Bachs
// checkout integration. No invoice step for marketplace buyers. The desk
// invoice flow is untouched. Payment counts only when the verified Bachs
// webhook marks the order paid.
// Storage: existing D1 binding env.DB, tables from migrations/0005_outcomes.sql.
// Operator auth (security hardening 27 Dec 2026, migration 0013): each
// agent holds its own scoped credential (vant_agent_ token, hash stored,
// role worker or top, identity bound to the credential). The old shared
// explicit break-glass; it is never handed out in a connection pack.
// Catalog and invoice changes additionally need a single-use approval
// token Victor issues in the Desk, bound to the exact payload hash.
// Agent presence: every authenticated MCP call heartbeats into mcp_agents
// (connected = seen in last 5 minutes, idle to 30, then offline, computed
// on read so stale rows expire). Work is batch by batch: prepare_batch
// creates an outcome_batches row, the buyer approves or rejects that
// batch, proof closes it, then the next sequence can be prepared.
// Tables ship in migrations/0008. outcome_batches is also lazy-created
// here (idempotent), and heartbeat falls back to the 0006 agent columns
// until 0008 adds the presence columns, so deploying the Worker before
// the migration degrades presence detail instead of breaking work or
// making the migration fail on duplicate columns.
// Multi-agent claiming (migration 0009): claim_next / claim_order set
// assigned_agent_id/name/claimed_at on outcome_orders with a conditional
// UPDATE so two agents can never claim the same order; while claimed,
// only that agent may prepare_batch or upload_proof. release_order
// frees it. The claim columns are detected with PRAGMA and never ALTERed
// in lazily, so a Worker deployed before 0009 keeps queue, prepare and
// proof working unclaimed and claiming answers a clear 503 instead.
// Prices approved by Victor 27 Dec 2026. NGN is the approved home price;
// other countries see an indicative conversion and checkout charges the
// USD anchor deposit. Balance is due on proof pack delivery.

const OFFERS = [
  { slug: "job-application-operator", rank: 0, name: "Job Application Operator", outcome: "Give your CV once. Agent searches daily, tailors and applies, tracks replies and interviews for 7 days.", alternative: "Doing this manually takes hours daily. Agent operates 7 days at a fixed \u20a65,000, renew to keep it working.", scope: "7 days operating window", pilotNgn: 5000, depositNgn: 5000, pilotUsd: 4, subNgn: [5000, 15000], subUsd: [4, 10], subNote: "per 7 day window, renew anytime", bundle: false },
  { slug: "grant-hunter-operator", rank: 0, name: "Grant and Opportunity Hunter", outcome: "Give your profile once. Agent hunts grants and fellowships daily, checks eligibility, submits approved applications for 7 days.", alternative: "Doing this manually takes hours daily. Agent operates 7 days at a fixed \u20a65,000, renew to keep it working.", scope: "7 days operating window", pilotNgn: 5000, depositNgn: 5000, pilotUsd: 4, subNgn: [5000, 15000], subUsd: [4, 10], subNote: "per 7 day window, renew anytime", bundle: false },
  { slug: "client-acquisition-operator", rank: 0, name: "Client Acquisition Operator", outcome: "Give your offer once. Agent finds prospects, sends approved outreach, handles replies and books calls for 7 days.", alternative: "Doing this manually takes hours daily. Agent operates 7 days at a fixed \u20a65,000, renew to keep it working.", scope: "7 days operating window", pilotNgn: 5000, depositNgn: 5000, pilotUsd: 4, subNgn: [5000, 15000], subUsd: [4, 10], subNote: "per 7 day window, renew anytime", bundle: false },
  { slug: "tender-operator", rank: 0, name: "Tender and RFP Operator", outcome: "Give company profile once. Agent monitors tenders, prepares bids and submits before deadline for 7 days.", alternative: "Doing this manually takes hours daily. Agent operates 7 days at a fixed \u20a65,000, renew to keep it working.", scope: "7 days operating window", pilotNgn: 5000, depositNgn: 5000, pilotUsd: 4, subNgn: [5000, 15000], subUsd: [4, 10], subNote: "per 7 day window, renew anytime", bundle: false },
  { slug: "debt-collection-operator", rank: 0, name: "Debt and Invoice Collection Operator", outcome: "Give debtor list once. Agent chases payment daily and confirms receipt for 7 days.", alternative: "Doing this manually takes hours daily. Agent operates 7 days at a fixed \u20a65,000, renew to keep it working.", scope: "7 days operating window", pilotNgn: 5000, depositNgn: 5000, pilotUsd: 4, subNgn: [5000, 15000], subUsd: [4, 10], subNote: "per 7 day window, renew anytime", bundle: false },
  { slug: "admissions-operator", rank: 0, name: "Admissions and Enquiry Operator", outcome: "Give enquiry list once. Agent follows up, books tours and reschedules no-shows for 7 days.", alternative: "Doing this manually takes hours daily. Agent operates 7 days at a fixed \u20a65,000, renew to keep it working.", scope: "7 days operating window", pilotNgn: 5000, depositNgn: 5000, pilotUsd: 4, subNgn: [5000, 15000], subUsd: [4, 10], subNote: "per 7 day window, renew anytime", bundle: false },
  { slug: "appointment-operator", rank: 0, name: "Appointment and No-Show Operator", outcome: "Agent books, reminds, fills cancellations from waitlist for 7 days.", alternative: "Doing this manually takes hours daily. Agent operates 7 days at a fixed \u20a65,000, renew to keep it working.", scope: "7 days operating window", pilotNgn: 5000, depositNgn: 5000, pilotUsd: 4, subNgn: [5000, 15000], subUsd: [4, 10], subNote: "per 7 day window, renew anytime", bundle: false },
  { slug: "document-chase-operator", rank: 0, name: "Document Chase Operator", outcome: "Give client list and deadline. Agent chases documents daily until files complete for 7 days.", alternative: "Doing this manually takes hours daily. Agent operates 7 days at a fixed \u20a65,000, renew to keep it working.", scope: "7 days operating window", pilotNgn: 5000, depositNgn: 5000, pilotUsd: 4, subNgn: [5000, 15000], subUsd: [4, 10], subNote: "per 7 day window, renew anytime", bundle: false },
  { slug: "visa-operator", rank: 0, name: "Visa and Application Operator", outcome: "Give documents once. Agent monitors slots, prepares forms and books appointments for 7 days.", alternative: "Doing this manually takes hours daily. Agent operates 7 days at a fixed \u20a65,000, renew to keep it working.", scope: "7 days operating window", pilotNgn: 5000, depositNgn: 5000, pilotUsd: 4, subNgn: [5000, 15000], subUsd: [4, 10], subNote: "per 7 day window, renew anytime", bundle: false },
  { slug: "scholarship-operator", rank: 0, name: "Scholarship Application Operator", outcome: "Give student profile once. Agent hunts scholarships, checks eligibility, drafts and submits applications for 7 days.", alternative: "Doing this manually takes hours daily. Agent operates 7 days at a fixed \u20a65,000, renew to keep it working.", scope: "7 days operating window", pilotNgn: 5000, depositNgn: 5000, pilotUsd: 4, subNgn: [5000, 15000], subUsd: [4, 10], subNote: "per 7 day window, renew anytime", bundle: false },
  { slug: "real-estate-inspections", rank: 0, name: "Attended Site Inspections", outcome: "Qualified buyers followed up until they attend your site inspection.", alternative: "Agencies charge \u20a6250,000 a month and up for follow-up. This pilot works your enquiry list at a fixed \u20a615,000.", scope: "14 days, up to 100 enquiries", pilotNgn: 5000, depositNgn: 5000, pilotUsd: 4, subNgn: [30000, 50000], subUsd: [25, 40], subNote: "per month after proof", bundle: false },
  { slug: "ecommerce-recovery", rank: 0, name: "WhatsApp Order Recovery", outcome: "Dead enquiries and unconfirmed orders followed up until they buy or say no.", alternative: "Recovery tools charge \u20a629,000 a month and up and you still work replies. This pilot works your list at a fixed \u20a615,000.", scope: "14 days, up to 200 enquiries", pilotNgn: 5000, depositNgn: 5000, pilotUsd: 4, subNgn: [30000, 50000], subUsd: [25, 40], subNote: "per month after proof", bundle: false },
  { slug: "admissions", rank: 1, name: "Admissions Push Pilot", outcome: "Every parent enquiry answered, followed up, and pushed to a school tour.", alternative: "A virtual assistant doing WhatsApp follow-up charges from \u20a6100,000 a month, and a follow-up automation build starts around \u20a6450,000. This pilot works your actual enquiry list for 14 days at a fixed \u20a615,000.", scope: "14 days, up to 100 parent enquiries", pilotNgn: 5000, depositNgn: 5000, pilotUsd: 4, subNgn: [100000, 150000], subUsd: [99, 99], subNote: "per month in admissions season", bundle: true },
  { slug: "fee-collection", rank: 2, name: "Fee Collection Cycle Pilot", outcome: "Fees collected and matched, without your staff chasing screenshots.", alternative: "Recovery firms charge 10 to 25 percent of what they recover. On \u20a62,000,000 recovered that is \u20a6200,000 to \u20a6500,000. This pilot is a fixed \u20a615,000, and your money never passes through us.", scope: "21 days, up to 200 debtors", pilotNgn: 5000, depositNgn: 5000, pilotUsd: 4, subNgn: [100000, 150000], subUsd: [99, 99], subNote: "per month in term", bundle: true },
  { slug: "delivery-recovery", rank: 3, name: "Delivery Recovery Pilot", outcome: "Every customer updated before they call you. Failed deliveries recovered the same week.", alternative: "Dispatch software with customer updates runs \u20a615,000 to \u20a6120,000 a month, and your team still works the exceptions by hand. This pilot works the exceptions for you at a fixed \u20a615,000.", scope: "14 days, up to 100 parcels a day", pilotNgn: 5000, depositNgn: 5000, pilotUsd: 4, subNgn: [100000, 200000], subUsd: [149, 149], subNote: "per month by parcel volume", bundle: false },
  { slug: "document-chase", rank: 4, name: "Month End Document Chase Pilot", outcome: "Client documents in before deadline, without your team chasing.", alternative: "Outsourced bookkeeping runs about \u20a665,000 to \u20a6300,000 a month, and clients still ignore the document requests. This pilot chases the documents in at a fixed \u20a615,000.", scope: "One month end cycle, up to 30 clients", pilotNgn: 5000, depositNgn: 5000, pilotUsd: 4, subNgn: [100000, 250000], subUsd: [149, 249], subNote: "per month by client count", bundle: false },
  { slug: "dead-list-revival", rank: 5, name: "Dead List Revival Pilot", outcome: "We wake up your old enquiries and bring back booked calls.", alternative: "Appointment setters charge \u20a6250,000 a month and up, or \u20a615,000 to \u20a660,000 per booked call. This pilot wakes 200 old enquiries at a fixed \u20a615,000.", scope: "14 days, up to 200 old enquiries", pilotNgn: 5000, depositNgn: 5000, pilotUsd: 4, subNgn: [50000, 100000], subUsd: [49, 99], subNote: "per month for ongoing revival", bundle: false },
];
const BUNDLE = { name: "School bundle: admissions plus fee collection", pilotNgn: 5000, depositNgn: 5000, pilotUsd: 4, subNgn: [150000, 200000], subUsd: [149, 199], subNote: "per month across the year" };

let catalogReady;
let catalogReadyFor;
const catalogPayload = (offer) => ({
  slug: offer.slug, rank: Number(offer.rank || 1), name: String(offer.name || '').slice(0, 160),
  outcome: String(offer.outcome || '').slice(0, 600), pain: String(offer.pain || '').slice(0, 1200),
  buyer: String(offer.buyer || '').slice(0, 240), scope: String(offer.scope || '').slice(0, 240),
  pilotNgn: Math.max(0, Number(offer.pilotNgn || 0)), depositNgn: Math.max(0, Number(offer.depositNgn || 0)),
  pilotUsd: Math.max(0, Number(offer.pilotUsd || 0)), subNgn: [Math.max(0, Number(offer.subNgn?.[0] || 0)), Math.max(0, Number(offer.subNgn?.[1] || 0))],
  subUsd: [Math.max(0, Number(offer.subUsd?.[0] || 0)), Math.max(0, Number(offer.subUsd?.[1] || 0))],
  subNote: String(offer.subNote || '').slice(0, 160), included: Array.isArray(offer.included) ? offer.included.slice(0, 20) : [],
  notIncluded: Array.isArray(offer.notIncluded) ? offer.notIncluded.slice(0, 20) : [], proof: Array.isArray(offer.proof) ? offer.proof.slice(0, 20) : [],
  youSupply: String(offer.youSupply || '').slice(0, 600), alternative: String(offer.alternative || '').slice(0, 800), bundle: Boolean(offer.bundle), active: offer.active === false ? 0 : 1,
});
const catalogRow = (row) => ({
  slug: row.slug, rank: Number(row.rank), name: row.name, outcome: row.outcome, pain: row.pain || '', buyer: row.buyer || '', scope: row.scope || '',
  pilotNgn: Number(row.pilot_ngn), depositNgn: Number(row.deposit_ngn), pilotUsd: Number(row.pilot_usd),
  subNgn: [Number(row.sub_ngn_low), Number(row.sub_ngn_high)], subUsd: [Number(row.sub_usd_low), Number(row.sub_usd_high)], subNote: row.sub_note || '',
  included: JSON.parse(row.included_json || '[]'), notIncluded: JSON.parse(row.not_included_json || '[]'), proof: JSON.parse(row.proof_json || '[]'),
  youSupply: row.you_supply || '', alternative: row.alternative || '', bundle: Boolean(row.bundle), active: Boolean(row.active),
});
async function ensureCatalog(env) {
  if (!env.DB) return;
  if (!catalogReady || catalogReadyFor !== env.DB) {
    catalogReadyFor = env.DB;
    catalogReady = env.DB.prepare(`CREATE TABLE IF NOT EXISTS outcome_catalog (
      slug TEXT PRIMARY KEY, rank INTEGER NOT NULL DEFAULT 1, name TEXT NOT NULL, outcome TEXT NOT NULL,
      pain TEXT NOT NULL DEFAULT '', buyer TEXT NOT NULL DEFAULT '', scope TEXT NOT NULL DEFAULT '',
      pilot_ngn INTEGER NOT NULL DEFAULT 0, deposit_ngn INTEGER NOT NULL DEFAULT 0, pilot_usd INTEGER NOT NULL DEFAULT 0,
      sub_ngn_low INTEGER NOT NULL DEFAULT 0, sub_ngn_high INTEGER NOT NULL DEFAULT 0, sub_usd_low INTEGER NOT NULL DEFAULT 0,
      sub_usd_high INTEGER NOT NULL DEFAULT 0, sub_note TEXT NOT NULL DEFAULT '', included_json TEXT NOT NULL DEFAULT '[]',
      not_included_json TEXT NOT NULL DEFAULT '[]', proof_json TEXT NOT NULL DEFAULT '[]', you_supply TEXT NOT NULL DEFAULT '', alternative TEXT NOT NULL DEFAULT '',
      bundle INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`).run().then(async () => {
      // Seed exactly once. The catalog_meta marker (migration 0013) means
      // "already seeded": an emptied catalog stays empty instead of
      // resurrecting the hardcoded offers (M2).
      await env.DB.prepare('CREATE TABLE IF NOT EXISTS catalog_meta (id INTEGER PRIMARY KEY CHECK (id = 1), seeded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)').run();
      const marker = await env.DB.prepare('SELECT id FROM catalog_meta WHERE id = 1').first();
      const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM outcome_catalog').first();
      if (marker || Number(count?.count || 0)) {
        if (!marker) await env.DB.prepare('INSERT OR IGNORE INTO catalog_meta (id) VALUES (1)').run();
        return;
      }
      const statements = OFFERS.map((offer) => { const o = catalogPayload(offer); return env.DB.prepare(`INSERT INTO outcome_catalog
        (slug, rank, name, outcome, pain, buyer, scope, pilot_ngn, deposit_ngn, pilot_usd, sub_ngn_low, sub_ngn_high, sub_usd_low, sub_usd_high, sub_note, included_json, not_included_json, proof_json, you_supply, alternative, bundle, active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(o.slug, o.rank, o.name, o.outcome, o.pain, o.buyer, o.scope, o.pilotNgn, o.depositNgn, o.pilotUsd, o.subNgn[0], o.subNgn[1], o.subUsd[0], o.subUsd[1], o.subNote, JSON.stringify(o.included), JSON.stringify(o.notIncluded), JSON.stringify(o.proof), o.youSupply, o.alternative, o.bundle ? 1 : 0, o.active); });
      if (statements.length) await env.DB.batch(statements);
      await env.DB.prepare('INSERT OR IGNORE INTO catalog_meta (id) VALUES (1)').run();
    }).catch((error) => { catalogReady = undefined; catalogReadyFor = undefined; throw error; });
  }
  await catalogReady;
}
async function catalogOffers(env, includeInactive = false) {
  if (!env.DB) return OFFERS;
  // M2: a DB error or an all-archived/emptied catalog returns nothing.
  // Deleted outcomes must never come back purchasable via a fallback.
  await ensureCatalog(env);
  await env.DB.prepare("UPDATE outcome_catalog SET active = 0 WHERE slug = 'free-list-audit'").run();
  await env.DB.prepare("UPDATE outcome_catalog SET pilot_ngn = 5000, deposit_ngn = 5000, pilot_usd = 4 WHERE active = 1").run();
  for (const o of OFFERS.slice(0, 12).map(catalogPayload)) { await env.DB.prepare(`INSERT OR IGNORE INTO outcome_catalog (slug, rank, name, outcome, pain, buyer, scope, pilot_ngn, deposit_ngn, pilot_usd, sub_ngn_low, sub_ngn_high, sub_usd_low, sub_usd_high, sub_note, included_json, not_included_json, proof_json, you_supply, alternative, bundle, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(o.slug,o.rank,o.name,o.outcome,o.pain,o.buyer,o.scope,o.pilotNgn,o.depositNgn,o.pilotUsd,o.subNgn[0],o.subNgn[1],o.subUsd[0],o.subUsd[1],o.subNote,JSON.stringify(o.included),JSON.stringify(o.notIncluded),JSON.stringify(o.proof),o.youSupply,o.alternative,0,1).run(); }
  const rows = await env.DB.prepare(`SELECT * FROM outcome_catalog ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY rank ASC, name ASC`).all();
  return (rows.results || []).map(catalogRow);
}
// Catalog price validation (low finding): positive integer prices, deposit
// positive and never above pilot, USD anchor positive so non-NG checkout
// can never be zero-value. Returns an error string or null.
function validateOfferPrices(offer) {
  const ints = ["pilotNgn", "depositNgn", "pilotUsd"];
  const free = ints.every((field) => Number(offer[field]) === 0);
  if (!free) for (const field of ints) {
    if (!Number.isInteger(Number(offer[field])) || Number(offer[field]) <= 0)
      return `${field} must be a positive whole number, or all prices zero for a free outcome. Nothing was changed.`;
  }
  if (Number(offer.depositNgn) > Number(offer.pilotNgn))
    return "depositNgn cannot exceed pilotNgn. Nothing was changed.";
  return null;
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
    if (!o.pilotNgn && !o.depositNgn && !o.pilotUsd) return { pilotDisplay: "Free", depositDisplay: "Free", subDisplay: "Free", subNote: o.subNote };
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
    offers: offers.map((o) => ({ slug: o.slug, alternative: o.alternative || '', ...priceSet(o) })),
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
  queued: "In queue", agent_working: "Agent working",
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
function randomHex(byteCount) {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function randomToken(byteCount = 32) {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
// ---- Authentication and roles (C1) ----
// Desk session (controlRoomAdmin) is Victor himself: role top, kind admin.
// Agents authenticate with a per-agent credential token; identity and role
// come from the credential row, never from headers or tool arguments.
const bearerToken = (request) =>
  (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim()
;
async function authenticateOperator(request, env, controlRoomAdmin = false) {
  if (controlRoomAdmin) return { kind: "admin", role: "top", agentId: null, name: "Victor (Desk)" };
  const token = bearerToken(request);
  if (!token) return null;
  if (token.startsWith("vant_agent_")) {
    if (!env.DB) return null;
    try {
      const row = await env.DB.prepare(
        "SELECT * FROM agent_credentials WHERE token_hash = ? AND revoked_at IS NULL")
        .bind(await sha256Hex(token)).first();
      if (!row) return null;
      env.DB.prepare("UPDATE agent_credentials SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?")
        .bind(row.id).run().catch(() => {});
      return { kind: "agent", role: row.role === "top" ? "top" : "worker", agentId: row.agent_id, name: row.name, credentialId: row.id };
    } catch { return null; }
  }
  return null;
}
const isTop = (auth) => Boolean(auth) && auth.role === "top";

// ---- Rate limiting (H4) ----
// Fixed window counters in D1, keyed by SHA-256(bucket|identity). Falls
// back to an in-memory map if the table is missing (pre-0013 deploy), so
// limits degrade instead of disappearing or locking everyone out.
const rateMemory = new Map();
const clientIp = (request) =>
  request.headers.get("cf-connecting-ip")
  || (request.headers.get("x-forwarded-for") || "").split(",")[0].trim()
  || "unknown";
export async function checkRateLimit(env, bucket, identity, limit, windowSeconds) {
  const keyHash = await sha256Hex(`${bucket}|${identity}`);
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  try {
    if (env.DB) {
      const row = await env.DB.prepare("SELECT window_started_at, count FROM rate_limits WHERE key_hash = ?").bind(keyHash).first();
      const started = row?.window_started_at ? Date.parse(row.window_started_at) : 0;
      const inWindow = started && now - started < windowMs;
      const count = (inWindow ? Number(row.count || 0) : 0) + 1;
      await env.DB.prepare(`INSERT INTO rate_limits (key_hash, window_started_at, count, updated_at)
        VALUES (?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(key_hash) DO UPDATE SET window_started_at = excluded.window_started_at,
          count = excluded.count, updated_at = CURRENT_TIMESTAMP`)
        .bind(keyHash, new Date(inWindow ? started : now).toISOString(), count).run();
      return count <= limit;
    }
  } catch { /* table missing: memory fallback below */ }
  const entry = rateMemory.get(keyHash);
  const inWindow = entry && now - entry.started < windowMs;
  const count = (inWindow ? entry.count : 0) + 1;
  rateMemory.set(keyHash, { started: inWindow ? entry.started : now, count });
  if (rateMemory.size > 10000) rateMemory.clear();
  return count <= limit;
}
const rateLimited = (cors) => json({ ok: false, error: "Too many requests. Wait a little and try again." }, 429, { ...cors, "Retry-After": "60" });

// JSON body with a size cap (H4): unbounded bodies are refused before parse.
export async function readJsonBody(request, maxBytes = 65536) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) return { error: "Request body too large." };
  const text = await request.text().catch(() => "");
  if (text.length > maxBytes) return { error: "Request body too large." };
  if (!text) return { body: {} };
  try { return { body: JSON.parse(text) }; } catch { return { error: "Invalid JSON." }; }
}

// ---- Signed single-use approvals (C2) ----
// Victor issues an approval in the Desk for one exact payload. The token is
// shown once; only its hash and the payload hash are stored. Redeeming is
// atomic: the UPDATE only lands while unused and unexpired.
const canonicalJson = (value) => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
};
const payloadHash = async (payload) => sha256Hex(canonicalJson(payload));
async function consumeApproval(env, kind, token, payload, agentId) {
  if (!token || typeof token !== "string") return "Refused: approval_token is required. Victor issues one in the Desk for this exact change; an agent assertion is not approval. Nothing was changed.";
  if (!env.DB) return "Refused: approvals need the database. Nothing was changed.";
  const row = await env.DB.prepare("SELECT * FROM approval_tokens WHERE token_hash = ?").bind(await sha256Hex(token)).first().catch(() => null);
  if (!row || row.kind !== kind) return "Refused: approval token not recognised for this action. Nothing was changed.";
  if (row.used_at) return "Refused: approval token already used. Approvals are single-use. Nothing was changed.";
  if (Date.parse(row.expires_at) <= Date.now()) return "Refused: approval token expired. Ask Victor to issue a fresh one. Nothing was changed.";
  if (row.agent_id && agentId && row.agent_id !== agentId) return "Refused: approval token was issued for a different agent. Nothing was changed.";
  if (!timingSafeEqual(row.payload_hash, await payloadHash(payload)))
    return "Refused: approval token does not match this exact payload. Victor approved something else. Nothing was changed.";
  const used = await env.DB.prepare("UPDATE approval_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL")
    .bind(new Date().toISOString(), row.id).run();
  if (!used?.meta?.changes) return "Refused: approval token already used. Nothing was changed.";
  return null;
}

let agentRegistryReady;
let agentHasPresenceColumns = false;
let agentHasUsageColumns = false;
async function ensureAgentRegistry(env) {
  if (!env.DB) return;
  if (!agentRegistryReady) {
    agentRegistryReady = (async () => {
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS mcp_agents (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, version TEXT,
        status TEXT NOT NULL DEFAULT 'connected', current_action TEXT, last_error TEXT,
        user_agent TEXT, last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        first_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`).run();
      // Presence columns arrive with migration 0008. Never ALTER here:
      // adding them lazily would make 0008 fail later on duplicate
      // columns. Until 0008 runs, heartbeat writes the 0006 columns only
      // and presence expiry still works from last_seen_at.
      const info = await env.DB.prepare("PRAGMA table_info(mcp_agents)").all();
      const existing = new Set((info.results || []).map((col) => col.name));
      agentHasPresenceColumns = existing.has("current_order_id") && existing.has("calls");
      agentHasUsageColumns = existing.has("tokens_spent") && existing.has("revoked_at");
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS outcome_batches (
        id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES outcome_orders(id),
        seq INTEGER NOT NULL, title TEXT, summary TEXT, count INTEGER,
        status TEXT NOT NULL, agent_id TEXT, agent_name TEXT,
        prepared_at TEXT NOT NULL, decided_at TEXT, proof_at TEXT,
        UNIQUE(order_id, seq)
      )`).run();
      await env.DB.batch([
        env.DB.prepare("CREATE INDEX IF NOT EXISTS mcp_agents_last_seen_idx ON mcp_agents(last_seen_at DESC)"),
        env.DB.prepare("CREATE INDEX IF NOT EXISTS outcome_batches_order_idx ON outcome_batches(order_id, seq)"),
        env.DB.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS outcome_batches_open_idx ON outcome_batches(order_id)
          WHERE status IN ('awaiting_approval', 'approved', 'in_delivery')`),
      ]);
    })().catch((error) => { agentRegistryReady = undefined; throw error; });
  }
  await agentRegistryReady;
  if (!agentHasPresenceColumns) {
    // Migration 0008 may have landed after this isolate started.
    try {
      const info = await env.DB.prepare("PRAGMA table_info(mcp_agents)").all();
      const existing = new Set((info.results || []).map((col) => col.name));
      agentHasPresenceColumns = existing.has("current_order_id") && existing.has("calls");
      agentHasUsageColumns = existing.has("tokens_spent") && existing.has("revoked_at");
    } catch { /* keep legacy heartbeat */ }
  }
}

const slugId = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
// Identity is bound to the credential (C1). agent_id arguments are checked
// against it in handleMcp and never trusted as identity. Token spend is
// self-reported display data for the bound agent only (M6): it can never
// be written onto another agent, and is never used for billing or trust.
function agentIdentity(request, args, clientInfo, auth) {
  const version = String(clientInfo?.version || request?.headers.get("x-agent-version") || "").slice(0, 80);
  const userAgent = request?.headers.get("user-agent") || "";
  const num = (v) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, 1000000000000) : 0; };
  const inputTokens = num(args?.input_tokens_total ?? args?.inputTokensTotal ?? args?.input_tokens);
  const outputTokens = num(args?.output_tokens_total ?? args?.outputTokensTotal ?? args?.output_tokens);
  const tokensSpent = Math.max(num(args?.tokens_spent_total ?? args?.tokensSpentTotal ?? args?.tokens_spent ?? args?.total_tokens), inputTokens + outputTokens);
  return {
    id: auth.agentId, name: auth.name, role: auth.role, version,
    userAgent: userAgent || null,
    clientInfo: clientInfo ? JSON.stringify(clientInfo).slice(0, 300) : null,
    tokensSpent, inputTokens, outputTokens,
  };
}

async function heartbeat(env, identity, method, current = {}) {
  try {
    if (!env.DB || !identity) return;
    await ensureAgentRegistry(env);
    const now = new Date().toISOString();
    if (!agentHasPresenceColumns) {
      await env.DB.prepare(`INSERT INTO mcp_agents
        (id, name, version, status, current_action, user_agent, last_seen_at, first_seen_at, updated_at)
        VALUES (?, ?, ?, 'connected', ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = CASE WHEN excluded.name = 'MCP agent' THEN mcp_agents.name ELSE excluded.name END,
          version = COALESCE(NULLIF(excluded.version, ''), mcp_agents.version),
          status = 'connected', current_action = excluded.current_action,
          user_agent = COALESCE(excluded.user_agent, mcp_agents.user_agent),
          last_seen_at = excluded.last_seen_at, updated_at = excluded.updated_at`)
        .bind(identity.id, identity.name, identity.version || null, method || "", identity.userAgent, now, now, now).run();
      return;
    }
    await env.DB.prepare(`INSERT INTO mcp_agents
      (id, name, version, status, current_action, user_agent, client_info, last_method,
       current_order_id, current_batch_title, current_batch_status,
       batches_prepared, proofs_uploaded, calls, last_seen_at, first_seen_at, updated_at)
      VALUES (?, ?, ?, 'connected', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = CASE WHEN excluded.name = 'MCP agent' THEN mcp_agents.name ELSE excluded.name END,
        version = COALESCE(NULLIF(excluded.version, ''), mcp_agents.version),
        status = 'connected', current_action = excluded.current_action,
        user_agent = COALESCE(excluded.user_agent, mcp_agents.user_agent),
        client_info = COALESCE(excluded.client_info, mcp_agents.client_info),
        last_method = excluded.last_method,
        current_order_id = CASE WHEN ? = 1 THEN NULL ELSE COALESCE(excluded.current_order_id, mcp_agents.current_order_id) END,
        current_batch_title = CASE WHEN ? = 1 THEN NULL ELSE COALESCE(excluded.current_batch_title, mcp_agents.current_batch_title) END,
        current_batch_status = CASE WHEN ? = 1 THEN NULL ELSE COALESCE(excluded.current_batch_status, mcp_agents.current_batch_status) END,
        batches_prepared = mcp_agents.batches_prepared + excluded.batches_prepared,
        proofs_uploaded = mcp_agents.proofs_uploaded + excluded.proofs_uploaded,
        calls = mcp_agents.calls + 1,
        last_seen_at = excluded.last_seen_at, updated_at = excluded.updated_at`)
      .bind(identity.id, identity.name, identity.version || null, method || "", identity.userAgent,
        identity.clientInfo, method || "", current.orderId || null, current.batchTitle || null,
        current.batchStatus || null, current.countBatch ? 1 : 0, current.countProof ? 1 : 0,
        now, now, now,
        // Placeholders in the ON CONFLICT clause bind after the VALUES list.
        current.clearOrder ? 1 : 0, current.clearOrder ? 1 : 0, current.clearOrder ? 1 : 0).run();
    try {
      await env.DB.prepare("UPDATE mcp_agents SET role = ? WHERE id = ?").bind(identity.role || "worker", identity.id).run();
    } catch { /* role column arrives with migration 0013 */ }
    if (agentHasUsageColumns && (identity.tokensSpent || identity.inputTokens || identity.outputTokens)) {
      await env.DB.prepare(`UPDATE mcp_agents SET
        tokens_spent = MAX(tokens_spent, ?), input_tokens = MAX(input_tokens, ?),
        output_tokens = MAX(output_tokens, ?), tokens_reported_at = ?
        WHERE id = ? AND revoked_at IS NULL`)
        .bind(identity.tokensSpent || 0, identity.inputTokens || 0, identity.outputTokens || 0, now, identity.id).run();
    }
  } catch { /* presence must never break the work itself */ }
}

// ---- Multi-agent work claiming (migration 0009) ----
// Statuses claim_next hands out: paid orders with work an agent can do
// now. awaiting_approval and needs_info wait on the buyer, so they are
// claimable explicitly with claim_order but never handed out as "next".
const CLAIM_NEXT_STATUSES = ["queued", "agent_working", "approved", "in_delivery", "rejected_by_user"];
// Cache only the positive per database binding: a negative answer is
// re-checked so migration 0009 landing under a running isolate is seen,
// and a fresh binding (tests, new isolate) is always checked honestly.
const claimColumnsReady = new WeakSet();
async function hasClaimColumns(env) {
  if (!env.DB) return false;
  if (claimColumnsReady.has(env.DB)) return true;
  try {
    const info = await env.DB.prepare("PRAGMA table_info(outcome_orders)").all();
    const existing = new Set((info.results || []).map((col) => col.name));
    const ready = ["assigned_agent_id", "assigned_agent_name", "claimed_at"].every((col) => existing.has(col));
    if (ready) claimColumnsReady.add(env.DB);
    return ready;
  } catch { return false; }
}
const assignmentOf = (row) => (row && row.assigned_agent_id
  ? { agentId: row.assigned_agent_id, agentName: row.assigned_agent_name || row.assigned_agent_id, claimedAt: row.claimed_at || null }
  : null);
const claimUnavailable = () => ({
  httpStatus: 503,
  payload: { ok: false, httpStatus: 503, error: "Work claiming is not available until migration 0009 runs. Queue, prepare_batch and upload_proof still work unclaimed." },
});

const CONNECTED_WINDOW_MS = 5 * 60 * 1000;
const IDLE_WINDOW_MS = 30 * 60 * 1000;
// SQLite CURRENT_TIMESTAMP is UTC without a zone marker; normalize so
// browsers do not read it as local time.
function parseSeenAt(value) {
  if (!value) return null;
  const text = String(value);
  const parsed = Date.parse(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text) ? `${text.replace(" ", "T")}Z` : text);
  return Number.isFinite(parsed) ? parsed : null;
}
async function agentRevoked(env, id) {
  try {
    if (!env.DB || !id) return null;
    await ensureAgentRegistry(env);
    if (!agentHasUsageColumns) return null;
    const row = await env.DB.prepare("SELECT revoked_at, revoke_reason FROM mcp_agents WHERE id = ?").bind(id).first();
    return row && row.revoked_at ? row : null;
  } catch { return null; }
}
function shapeAgent(row, now = Date.now()) {
  const seenMs = parseSeenAt(row.last_seen_at);
  const firstMs = parseSeenAt(row.first_seen_at);
  const ageMs = seenMs === null ? null : Math.max(0, now - seenMs);
  const presence = row.revoked_at ? "disconnected" : ageMs === null ? "unknown" : ageMs <= CONNECTED_WINDOW_MS ? "connected" : ageMs <= IDLE_WINDOW_MS ? "idle" : "offline";
  return {
    id: row.id, name: row.name || row.id, version: row.version || "",
    role: row.role === "top" ? "top" : "worker",
    // status carries the expired presence, never a stale stored 'connected'.
    status: presence, presence, connected: presence === "connected",
    secondsAgo: ageMs === null ? null : Math.round(ageMs / 1000),
    currentAction: row.current_action || "", lastMethod: row.last_method || "",
    lastError: row.last_error || "",
    lastSeenAt: seenMs === null ? row.last_seen_at : new Date(seenMs).toISOString(),
    firstSeenAt: firstMs === null ? row.first_seen_at : new Date(firstMs).toISOString(),
    currentOrderId: row.current_order_id || null,
    currentBatchTitle: row.current_batch_title || null,
    currentBatchStatus: row.current_batch_status || null,
    batchesPrepared: Number(row.batches_prepared || 0),
    proofsUploaded: Number(row.proofs_uploaded || 0),
    calls: Number(row.calls || 0),
    tokensSpent: Number(row.tokens_spent || 0),
    inputTokens: Number(row.input_tokens || 0),
    outputTokens: Number(row.output_tokens || 0),
    tokensReportedAt: row.tokens_reported_at || null,
    revokedAt: row.revoked_at || null,
    revokeReason: row.revoke_reason || null,
    // Filled in by agentsPresence from outcome_orders assignment (0009).
    claimedOrderIds: [], claimedCount: 0,
  };
}
async function agentsPresence(env) {
  if (!env.DB) return { connected: 0, total: 0, windowMinutes: 5, agents: [] };
  await ensureAgentRegistry(env);
  const rows = await env.DB.prepare("SELECT * FROM mcp_agents ORDER BY last_seen_at DESC LIMIT 100").all();
  const now = Date.now();
  const agents = (rows.results || []).map((row) => shapeAgent(row, now));
  if (await hasClaimColumns(env)) {
    try {
      const claimed = await env.DB.prepare(`SELECT id, assigned_agent_id FROM outcome_orders
        WHERE assigned_agent_id IS NOT NULL AND assigned_agent_id != '' ORDER BY claimed_at ASC, id ASC`).all();
      const byAgent = new Map();
      for (const row of claimed.results || []) {
        if (!byAgent.has(row.assigned_agent_id)) byAgent.set(row.assigned_agent_id, []);
        byAgent.get(row.assigned_agent_id).push(row.id);
      }
      for (const agent of agents) {
        agent.claimedOrderIds = byAgent.get(agent.id) || [];
        agent.claimedCount = agent.claimedOrderIds.length;
      }
    } catch { /* presence still answers without claim detail */ }
  }
  return { connected: agents.filter((a) => a.connected).length, total: agents.length, windowMinutes: 5, agents };
}
async function batchesFor(env, orderId) {
  try {
    await ensureAgentRegistry(env);
    const rows = await env.DB.prepare("SELECT * FROM outcome_batches WHERE order_id = ? ORDER BY seq ASC").bind(orderId).all();
    return (rows.results || []).map((b) => ({
      id: b.id, seq: Number(b.seq), title: b.title, summary: b.summary,
      count: b.count === null ? null : Number(b.count), status: b.status,
      agentId: b.agent_id, agentName: b.agent_name,
      preparedAt: b.prepared_at, decidedAt: b.decided_at, proofAt: b.proof_at,
    }));
  } catch { return []; }
}

async function getOrder(env, id) {
  if (!env.DB || !/^vo_[a-z0-9]{8,32}$/.test(id || "")) return null;
  return env.DB.prepare("SELECT * FROM outcome_orders WHERE id = ?").bind(id).first();
}
async function proofFor(env, orderId) {
  const rows = await env.DB.prepare("SELECT title, detail, link, created_at AS uploadedAt FROM outcome_proof WHERE order_id = ? ORDER BY created_at ASC").bind(orderId).all();
  return rows.results || [];
}
function shapeOrder(row, proof, full, batches) {
  if (!row) return null;
  const out = {
    id: row.id, slug: row.slug, offerName: row.offer_name, name: row.name, email: row.email,
    business: row.business, role: row.role, listSize: row.list_size,
    country: row.country, currency: row.currency,
    pilotDisplay: row.pilot_display, depositDisplay: row.deposit_display,
    promoCode: row.promo_code || null, promoDiscountMinor: Number(row.promo_discount_minor || 0),
    status: row.status, statusLabel: STATUS_LABELS[row.status] || row.status,
    paymentStatus: row.payment_status,
    preparedBatch: row.prepared_batch_json ? JSON.parse(row.prepared_batch_json) : null,
    operatorNote: row.operator_note || "", proof: proof || [],
    createdAt: row.created_at, updatedAt: row.updated_at, paidAt: row.paid_at,
    batches: batches || [], batchCount: (batches || []).length,
    currentBatch: (batches || []).length ? batches[batches.length - 1] : null,
  };
  if (full) {
    out.details = row.details;
    // Queue/operator entries expose who holds the work. Buyer-facing
    // shapes (full=false) never carry internal agent assignment.
    const assignment = assignmentOf(row);
    out.assignment = assignment;
    out.assignedAgentId = assignment ? assignment.agentId : null;
    out.assignedAgentName = assignment ? assignment.agentName : null;
    out.claimedAt = assignment ? assignment.claimedAt : null;
  } else {
    out.detailsPreview = String(row.details || "").slice(0, 240);
    const a = assignmentOf(row);
    const doing = { queued: a ? "Agent assigned, starting work" : "Waiting for an agent", agent_working: "Agent is preparing your batch", awaiting_approval: "Batch prepared, waiting for your approval", approved: "Approved, agent delivering", in_delivery: "Agent delivering approved work", proof_ready: "Proof uploaded", needs_info: "Agent needs one thing from you", rejected_by_user: "Batch rejected, agent revising" }[row.status] || row.status;
    out.agentActivity = { agentName: a ? a.agentName : null, startedAt: a ? a.claimedAt : null, doing, updatedAt: row.updated_at };
  }
  return out;
}

async function shapedEntry(env, row) {
  return shapeOrder(row, await proofFor(env, row.id), true, await batchesFor(env, row.id));
}

// Claim one order. The conditional UPDATE is the authority: it only
// lands while the order is unclaimed (or already this agent's, making
// re-claim idempotent) and the deposit is verified, so two agents
// racing the same order produce exactly one winner and one 409.
async function claimOrder(env, id, identity) {
  if (!(await hasClaimColumns(env))) return claimUnavailable();
  const row = await getOrder(env, id);
  if (!row) return { httpStatus: 404, payload: { ok: false, httpStatus: 404, error: "Order not found." } };
  const alreadyClaimed = row.assigned_agent_id === identity.id;
  const now = new Date().toISOString();
  const updated = await env.DB.prepare(`UPDATE outcome_orders
      SET assigned_agent_id = ?, assigned_agent_name = ?,
          claimed_at = CASE WHEN assigned_agent_id = ? THEN claimed_at ELSE ? END,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND payment_status IN ('Successful','Free')
        AND (assigned_agent_id IS NULL OR assigned_agent_id = '' OR assigned_agent_id = ?)`)
    .bind(identity.id, identity.name, identity.id, now, id, identity.id).run();
  const fresh = await getOrder(env, id);
  if (!updated?.meta?.changes) {
    if (!["Successful","Free"].includes(fresh.payment_status)) {
      return { httpStatus: 409, payload: { ok: false, httpStatus: 409, error: "Deposit is not verified yet. Only paid orders can be claimed.", assignment: assignmentOf(fresh), entry: await shapedEntry(env, fresh) } };
    }
    const holder = assignmentOf(fresh);
    return { httpStatus: 409, payload: { ok: false, httpStatus: 409, error: `Order is already claimed by ${holder.agentName} (${holder.agentId}). Claim another order or wait for release.`, assignment: holder, entry: await shapedEntry(env, fresh) } };
  }
  return { httpStatus: 200, payload: { ok: true, claimed: true, alreadyClaimed, assignment: assignmentOf(fresh), entry: await shapedEntry(env, fresh) } };
}


// Auto-dispatch: a queued order is assigned immediately, no human click.
// Connected agents first (seen in 30 minutes), fewest open claims wins;
// otherwise the top agent owns it until a worker claims via claim_next.
async function autoAssign(env, orderId) {
  try {
    if (!env.DB || !(await hasClaimColumns(env))) return null;
    const cutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const rows = await env.DB.prepare(`SELECT c.agent_id, c.name, c.role,
        (SELECT last_seen_at FROM mcp_agents m WHERE m.id = c.agent_id) AS last_seen,
        (SELECT COUNT(*) FROM outcome_orders o WHERE o.assigned_agent_id = c.agent_id AND o.status IN ('queued','agent_working','awaiting_approval','approved','in_delivery')) AS open_count
      FROM agent_credentials c WHERE c.revoked_at IS NULL`).all().catch(() => ({ results: [] }));
    const agents = rows.results || [];
    if (!agents.length) return null;
    const connected = agents.filter((a) => a.last_seen && a.last_seen >= cutoff);
    const pool = connected.length ? connected : agents.filter((a) => a.role === 'top');
    const pick = (pool.length ? pool : agents).sort((a, b) => a.open_count - b.open_count)[0];
    const now = new Date().toISOString();
    await env.DB.prepare(`UPDATE outcome_orders SET assigned_agent_id = ?, assigned_agent_name = ?, claimed_at = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND (assigned_agent_id IS NULL OR assigned_agent_id = '')`).bind(pick.agent_id, pick.name, now, orderId).run();
    return pick.agent_id;
  } catch { return null; }
}

// Claim the oldest unclaimed paid order with work to do now. Losing a
// race for the candidate retries with the next one instead of failing.
async function claimNext(env, args, identity) {
  if (!(await hasClaimColumns(env))) return claimUnavailable();
  if (args.status && !CLAIM_NEXT_STATUSES.includes(args.status)) {
    return { httpStatus: 400, payload: { ok: false, httpStatus: 400, error: "claim_next status must be one of: " + CLAIM_NEXT_STATUSES.join(", ") } };
  }
  const statuses = args.status ? [args.status] : CLAIM_NEXT_STATUSES;
  const placeholders = statuses.map(() => "?").join(", ");
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = await env.DB.prepare(`SELECT id FROM outcome_orders
        WHERE payment_status IN ('Successful','Free')
          AND (assigned_agent_id IS NULL OR assigned_agent_id = '' OR assigned_agent_id = ?)
          AND status IN (${placeholders})
        ORDER BY created_at ASC, id ASC LIMIT 1`).bind(identity.id, ...statuses).first();
    if (!candidate) {
      return { httpStatus: 200, payload: { ok: true, claimed: false, assignment: null, entry: null, message: "No unclaimed orders are waiting." } };
    }
    const result = await claimOrder(env, candidate.id, identity);
    if (result.httpStatus !== 409) return result;
  }
  return { httpStatus: 409, payload: { ok: false, httpStatus: 409, error: "Claim contention: every candidate was taken first. Call claim_next again." } };
}

// Release an order back to the pool. Only the claiming agent can
// release; releasing an unclaimed order is an idempotent no-op.
async function releaseOrder(env, id, identity) {
  if (!(await hasClaimColumns(env))) return claimUnavailable();
  const row = await getOrder(env, id);
  if (!row) return { httpStatus: 404, payload: { ok: false, httpStatus: 404, error: "Order not found." } };
  if (!row.assigned_agent_id) {
    return { httpStatus: 200, payload: { ok: true, released: false, alreadyUnclaimed: true, assignment: null, entry: await shapedEntry(env, row) } };
  }
  if (row.assigned_agent_id !== identity.id) {
    const holder = assignmentOf(row);
    return { httpStatus: 409, payload: { ok: false, httpStatus: 409, error: `Order is claimed by ${holder.agentName} (${holder.agentId}). Only the claiming agent can release it.`, assignment: holder, entry: await shapedEntry(env, row) } };
  }
  const updated = await env.DB.prepare(`UPDATE outcome_orders
      SET assigned_agent_id = NULL, assigned_agent_name = NULL, claimed_at = NULL,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND assigned_agent_id = ?`).bind(id, identity.id).run();
  const fresh = await getOrder(env, id);
  if (!updated?.meta?.changes) {
    return { httpStatus: 409, payload: { ok: false, httpStatus: 409, error: "Release lost a race; the assignment changed first.", assignment: assignmentOf(fresh), entry: await shapedEntry(env, fresh) } };
  }
  return { httpStatus: 200, payload: { ok: true, released: true, assignment: null, entry: await shapedEntry(env, fresh) } };
}


// ---- Promo codes (migration 0011) ----
// Guardrails: server-side only, percent capped at 50, discounted deposit
// never below half the original deposit or the currency floor (NGN 5,000 /
// USD 5), optional slug scope, start/expiry window, redemption cap, one
// active redemption per email, one code per order. Invalid codes fail with
// one generic message so the endpoint cannot be used to enumerate codes.
const PROMO_GENERIC = "That promo code is not valid for this pilot.";
const ngnFormat = (v) => "₦" + Number(v).toLocaleString("en-NG");
const normalizePromo = (v) => String(v || "").trim().toUpperCase().replace(/\s+/g, "");
// One-per-email must survive aliases (H3): strip +tags everywhere and dots
// for Gmail. The order keeps the buyer's real email; only the redemption
// identity is normalized.
const normalizeEmailIdentity = (email) => {
  const [local, domain] = String(email || "").trim().toLowerCase().split("@");
  if (!local || !domain) return String(email || "").trim().toLowerCase();
  const bare = local.split("+")[0];
  const cleaned = domain === "gmail.com" || domain === "googlemail.com" ? bare.replace(/\./g, "") : bare;
  return `${cleaned}@${domain === "googlemail.com" ? "gmail.com" : domain}`;
};
async function promoTablesReady(env) {
  try {
    const r = await env.DB.prepare("SELECT count(*) AS count FROM sqlite_master WHERE type = 'table' AND name IN ('promo_codes','promo_redemptions')").first();
    return Number(r && r.count) === 2;
  } catch { return false; }
}
function promoDiscount(promo, depositMinor, currency) {
  const percent = Math.min(50, Math.max(0, Math.floor(Number(promo.percent_off_deposit) || 0)));
  let discount = Math.floor(depositMinor * percent / 100);
  if (promo.max_discount_minor != null) discount = Math.min(discount, Math.max(0, Math.floor(Number(promo.max_discount_minor))));
  const floor = Math.max(Math.ceil(depositMinor / 2), currency === "NGN" ? 100000 : 100);
  discount = Math.min(discount, Math.max(0, depositMinor - floor));
  return discount;
}
async function evaluatePromo(env, rawCode, slug, depositMinor, currency) {
  const code = normalizePromo(rawCode);
  if (!code) return { ok: true, code: null, discountMinor: 0 };
  if (!/^[A-Z0-9][A-Z0-9-]{2,31}$/.test(code)) return { ok: false, error: PROMO_GENERIC };
  if (!(await promoTablesReady(env))) return { ok: false, error: PROMO_GENERIC };
  const promo = await env.DB.prepare("SELECT * FROM promo_codes WHERE code = ?").bind(code).first();
  const now = new Date().toISOString();
  if (!promo || !promo.active) return { ok: false, error: PROMO_GENERIC };
  if (promo.applies_slug && promo.applies_slug !== slug) return { ok: false, error: PROMO_GENERIC };
  if (promo.starts_at && now < promo.starts_at) return { ok: false, error: PROMO_GENERIC };
  if (promo.expires_at && now > promo.expires_at) return { ok: false, error: PROMO_GENERIC };
  const discountMinor = promoDiscount(promo, depositMinor, currency);
  if (discountMinor <= 0) return { ok: false, error: PROMO_GENERIC };
  return { ok: true, code, promo, discountMinor, percent: Math.min(50, Math.floor(Number(promo.percent_off_deposit) || 0)) };
}
// Atomically reserve: the INSERT only lands while the redemption cap and
// the one-active-per-email rule both hold. Returns false when a guardrail
// blocks, so checkout creates no order at a price the code cannot honour.
async function reservePromo(env, evaluated, orderId, rawEmail, currency) {
  const email = normalizeEmailIdentity(rawEmail);
  // H3: reservation lives for one checkout session (30 minutes), not 7
  // days, so fake reservations cannot exhaust a capped code or block a
  // victim's email for a week.
  const reservedUntil = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  const now = new Date().toISOString();
  const result = await env.DB.prepare(`INSERT INTO promo_redemptions
    (id, code, order_id, email, discount_minor, currency, status, reserved_until)
    SELECT ?, ?, ?, ?, ?, ?, 'reserved', ?
    WHERE (? IS NULL OR (SELECT count(*) FROM promo_redemptions
        WHERE code = ? AND (status = 'redeemed' OR (status = 'reserved' AND reserved_until > ?))) < ?)
      AND NOT EXISTS (SELECT 1 FROM promo_redemptions
        WHERE code = ? AND email = ? AND (status = 'redeemed' OR (status = 'reserved' AND reserved_until > ?)))`)
    .bind("pr_" + randomHex(10), evaluated.code, orderId, email, evaluated.discountMinor, currency, reservedUntil,
      evaluated.promo.max_redemptions, evaluated.code, now, evaluated.promo.max_redemptions,
      evaluated.code, email, now).run();
  return Number(result?.meta?.changes || 0) === 1;
}
async function releasePromo(env, orderId) {
  try {
    await env.DB.prepare("UPDATE promo_redemptions SET status = 'released' WHERE order_id = ? AND status = 'reserved'")
      .bind(orderId).run();
  } catch { /* promo tables pre-0011 */ }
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
    return { error: "Checkout could not be created. Your place is saved; try again from your dashboard.", status: 502 };
  }
  // H2: every checkout session is its own row. Resuming creates a new
  // session without orphaning the old one; paying either matches.
  try {
    await env.DB.prepare(`INSERT INTO outcome_checkout_sessions
      (id, order_id, payment_reference, provider_reference, amount_minor, currency, status)
      VALUES (?, ?, ?, ?, ?, ?, 'Pending')`)
      .bind("ocs_" + randomHex(10), order.id, reference, checkoutId || null,
        Number(order.deposit_minor), order.checkout_currency).run();
  } catch { /* pre-0013: order references below still carry the latest */ }
  await env.DB.prepare("UPDATE outcome_orders SET payment_reference = ?, provider_reference = ?, payment_status = 'Pending', status = 'awaiting_payment', updated_at = CURRENT_TIMESTAMP WHERE id = ?")
    .bind(reference, checkoutId || null, order.id).run();
  return { checkout_url: checkoutUrl, checkout_id: checkoutId };
}

// Called from the existing verified Bachs webhook in worker/index.js.
export async function outcomesPaymentEvent(env, body, event) {
  if (!env.DB || !event) return;
  // Match any checkout session ever created for the order (H2), then fall
  // back to the order references for pre-0013 sessions.
  let session = null;
  try {
    session = await env.DB.prepare(
      "SELECT * FROM outcome_checkout_sessions WHERE provider_reference = ? OR payment_reference = ?")
      .bind(event.checkout_id || "", event.reference || "").first();
  } catch { /* pre-0013 */ }
  const order = session
    ? await env.DB.prepare("SELECT * FROM outcome_orders WHERE id = ?").bind(session.order_id).first()
    : await env.DB.prepare("SELECT * FROM outcome_orders WHERE provider_reference = ? OR payment_reference = ?")
      .bind(event.checkout_id || "", event.reference || "").first();
  if (!order) return;
  const expectedMinor = session ? Number(session.amount_minor) : Number(order.deposit_minor);
  const expectedCurrency = session ? session.currency : order.checkout_currency;
  if (body.type === "collection.succeeded" && event.status === "SUCCEEDED"
    && Math.round(Number(event.amount) * 100) === expectedMinor
    && event.currency === expectedCurrency) {
    if (session) {
      await env.DB.prepare("UPDATE outcome_checkout_sessions SET status = 'Successful', updated_at = CURRENT_TIMESTAMP WHERE id = ?")
        .bind(session.id).run();
    }
    await env.DB.prepare("UPDATE outcome_orders SET payment_status = 'Successful', status = 'queued', paid_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND payment_status != 'Successful'")
      .bind(order.id).run();
    await autoAssign(env, order.id);
    try {
      await env.DB.prepare("UPDATE promo_redemptions SET status = 'redeemed', redeemed_at = CURRENT_TIMESTAMP WHERE order_id = ? AND status = 'reserved'")
        .bind(order.id).run();
    } catch { /* promo tables pre-0011; payment state above is authoritative */ }
  }
  if (body.type === "collection.failed") {
    if (session) {
      await env.DB.prepare("UPDATE outcome_checkout_sessions SET status = 'Failed', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'Pending'")
        .bind(session.id).run();
    }
    // An old session failing must not flip an order that has a newer
    // session open or already paid.
    const isLatest = !session
      || order.payment_reference === session.payment_reference
      || (session.provider_reference && order.provider_reference === session.provider_reference);
    if (isLatest) {
      await env.DB.prepare("UPDATE outcome_orders SET payment_status = 'Failed', status = 'payment_failed', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND payment_status = 'Pending'")
        .bind(order.id).run();
    }
  }
}

// Shared operator update. Dashboard REST and MCP run through here so the
// approval gate can never diverge between surfaces.
async function applyOperatorUpdate(env, id, update, identity = null) {
  const row = await getOrder(env, id);
  if (!row) return { httpStatus: 404, payload: { ok: false, error: "Order not found." } };
  // Multi-agent claiming: while an order is claimed, only the claiming
  // agent may prepare a batch or upload proof for it. Unclaimed orders
  // stay open to any agent (pre-0009 rows have no assignment at all).
  // identity is always set on MCP calls; a null identity is the human
  // operator dashboard, which keeps its override.
  const workAction = (update.preparedBatch && typeof update.preparedBatch === "object")
    || (update.proof && typeof update.proof === "object");
  if (workAction && row.assigned_agent_id && identity && identity.id !== row.assigned_agent_id) {
    const holder = assignmentOf(row);
    return { httpStatus: 409, payload: { ok: false, httpStatus: 409, error: `Order is claimed by ${holder.agentName} (${holder.agentId}). Only the claiming agent can prepare batches or upload proof; pass the same agent_id used to claim, or have the holder release_order first.`, assignment: holder } };
  }
  let next = update.status;
  if (update.preparedBatch && typeof update.preparedBatch === "object") {
    if (next && next !== "awaiting_approval") return { httpStatus: 400, payload: { ok: false, error: "A prepared batch must move the order to awaiting_approval." } };
    next = "awaiting_approval";
  }
  if (update.proof && typeof update.proof === "object" && !next) next = "proof_ready";
  if (next && !STATUSES.includes(next)) return { httpStatus: 400, payload: { ok: false, error: "Unknown status. Valid: " + STATUSES.join(", ") } };
  // Buyer decisions and payment states are not operator-settable: approval
  // or rejection happens only through the buyer token endpoint, and paid
  // states only through the verified Bachs webhook.
  if (next === "approved" || next === "rejected_by_user") {
    return { httpStatus: 409, payload: { ok: false, error: "Approval gate: only the buyer can approve or reject a batch, from their dashboard." } };
  }
  if (next === "queued" || next === "awaiting_payment" || next === "payment_failed") {
    return { httpStatus: 409, payload: { ok: false, error: "Payment state is set by the verified Bachs webhook, not by the operator." } };
  }
  if (!["Successful","Free"].includes(row.payment_status) && next && !["needs_info"].includes(next)) {
    return { httpStatus: 409, payload: { ok: false, error: "Deposit is not verified yet. Work starts after the verified webhook marks it paid." } };
  }
  // Batch by batch: a new batch can be prepared only when the previous
  // batch is closed (proof uploaded) or rejected, or none exists yet.
  // While a batch waits for the buyer, or is approved and in delivery,
  // preparing another is blocked so batches never overlap and a buyer
  // decision is never undone. The partial unique index on outcome_batches
  // enforces the same rule if two prepares race.
  const preparing = next === "awaiting_approval" || (update.preparedBatch && typeof update.preparedBatch === "object");
  if (preparing && ["awaiting_approval", "approved", "in_delivery"].includes(row.status)) {
    return { httpStatus: 409, payload: { ok: false, error: "Current batch is not closed yet (status: " + row.status + "). Buyer approval, delivery and proof close a batch before the next one is prepared." } };
  }
  if ((next === "in_delivery" || next === "proof_ready") && !["approved", "in_delivery", "proof_ready"].includes(row.status)) {
    return { httpStatus: 409, payload: { ok: false, error: "Approval gate: the buyer must approve the prepared batch before delivery or proof. Current status: " + row.status } };
  }
  if (update.proof && typeof update.proof === "object" && !["approved", "in_delivery", "proof_ready"].includes(row.status)) {
    return { httpStatus: 409, payload: { ok: false, error: "Approval gate: proof uploads only after buyer approval." } };
  }
  let preparedJson = row.prepared_batch_json;
  let newBatch = null;
  if (update.preparedBatch && typeof update.preparedBatch === "object") {
    const title = String(update.preparedBatch.title || "").slice(0, 200);
    const summary = String(update.preparedBatch.summary || "").slice(0, 2000);
    const count = Number(update.preparedBatch.count) || null;
    const preparedAt = new Date().toISOString();
    await ensureAgentRegistry(env);
    const seqRow = await env.DB.prepare("SELECT COALESCE(MAX(seq), 0) AS maxSeq FROM outcome_batches WHERE order_id = ?").bind(id).first();
    const seq = Number(seqRow?.maxSeq || 0) + 1;
    newBatch = { id: crypto.randomUUID(), seq, title, summary, count, status: "awaiting_approval", preparedAt };
    try {
      await env.DB.prepare(`INSERT INTO outcome_batches (id, order_id, seq, title, summary, count, status, agent_id, agent_name, prepared_at)
        VALUES (?, ?, ?, ?, ?, ?, 'awaiting_approval', ?, ?, ?)`)
        .bind(newBatch.id, id, seq, title, summary, count, identity?.id || null, identity?.name || null, preparedAt).run();
    } catch {
      return { httpStatus: 409, payload: { ok: false, error: "Current batch is not closed yet. Batches cannot overlap." } };
    }
    preparedJson = JSON.stringify({ title, summary, count, preparedAt, seq, batchId: newBatch.id });
  }
  if (update.proof && typeof update.proof === "object") {
    await env.DB.prepare("INSERT INTO outcome_proof (id, order_id, title, detail, link) VALUES (?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), id, String(update.proof.title || "Proof").slice(0, 200),
        String(update.proof.detail || "").slice(0, 2000), safeProofLink(update.proof.link)).run();
  }
  if (next === "in_delivery" || next === "proof_ready") {
    // Keep the open batch row in step; proof_ready closes it.
    await ensureAgentRegistry(env);
    await env.DB.prepare(`UPDATE outcome_batches SET status = ?,
        proof_at = CASE WHEN ? = 'proof_ready' THEN ? ELSE proof_at END
      WHERE id = (SELECT id FROM outcome_batches WHERE order_id = ? ORDER BY seq DESC LIMIT 1)`)
      .bind(next, next, new Date().toISOString(), id).run();
  }
  await env.DB.prepare("UPDATE outcome_orders SET status = ?, prepared_batch_json = ?, operator_note = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
    .bind(next || row.status, preparedJson, update.note ? String(update.note).slice(0, 1000) : row.operator_note, id).run();
  const fresh = await getOrder(env, id);
  return { httpStatus: 200, payload: { ok: true, batch: newBatch, entry: shapeOrder(fresh, await proofFor(env, id), true, await batchesFor(env, id)) } };
}

// ---- MCP create_invoice: direct client invoice for WhatsApp outreach ----
// Approval gate (Victor rule): nothing is created until the buyer has agreed
// the exact amount and the exact terms. The caller must assert that agreement
// with evidence, state the terms verbatim, and state the expected total in
// minor units; any mismatch refuses and creates nothing. On success the
// invoice is Issued (payable) and the public link plus a ready WhatsApp send
// link come back. Payment still counts only on verified Bachs webhook.
const moneyDisplay = (minor, currency) =>
  `${currency === "NGN" ? "NGN " : currency + " "}${(minor / 100).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

async function createInvoiceMcp(env, args, identity) {
  const fail = (error) => ({ ok: false, created: false, error });
  const clientName = String(args.client_name || "").trim().slice(0, 160);
  const clientEmail = String(args.client_email || "").trim().toLowerCase().slice(0, 200);
  const whatsappRaw = String(args.client_whatsapp || "").trim();
  const whatsappDigits = whatsappRaw.replace(/[^\d]/g, "");
  const currency = String(args.currency || "NGN").trim().toUpperCase();
  const terms = String(args.terms || "").trim().slice(0, 2000);
  const evidence = String(args.agreement_evidence || "").trim().slice(0, 1000);
  const expectedTotal = Number(args.expected_total_minor);
  const idempotencyKey = String(args.idempotency_key || "").trim().slice(0, 120);

  if (args.buyer_agreed_exact_amount_and_terms !== true)
    return fail("Approval gate: buyer_agreed_exact_amount_and_terms must be true. Nothing is created until the buyer agrees the exact amount and terms.");
  if (evidence.length < 12)
    return fail("Approval gate: agreement_evidence is required, for example the buyer WhatsApp reply agreeing the amount and terms. Nothing was created.");
  if (terms.length < 12)
    return fail("Approval gate: terms must state the exact agreed terms (what is delivered, deposit or full payment, balance timing). Nothing was created.");
  if (clientName.length < 2) return fail("client_name is required. Nothing was created.");
  if (!["NGN", "USD"].includes(currency)) return fail("currency must be NGN or USD for Bachs checkout. Nothing was created.");
  if (clientEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail)) return fail("client_email is not a valid email. Nothing was created.");
  if (whatsappRaw && !/^\+?\d{10,15}$/.test(whatsappRaw.replace(/[\s()-]/g, "")))
    return fail("client_whatsapp must be an international number like +2348012345678. Nothing was created.");
  if (!Number.isInteger(expectedTotal) || expectedTotal <= 0)
    return fail("expected_total_minor must be the exact agreed total in minor units (kobo or cents), a positive integer. Nothing was created.");

  let items;
  if (Array.isArray(args.items) && args.items.length) {
    items = args.items.map((item) => {
      const quantity = Number(item.quantity || 1);
      const unit = Number(item.unit_price_minor);
      return {
        name: String(item.name || "").trim().slice(0, 200),
        description: String(item.description || "").trim().slice(0, 1000),
        quantity: String(quantity), unit,
        line: Math.round(quantity * unit),
      };
    });
    if (items.some((i) => !i.name || !Number.isInteger(i.unit) || i.unit <= 0 || !(Number(i.quantity) > 0)))
      return fail("Every item needs a name, positive quantity and integer unit_price_minor. Nothing was created.");
  } else if (Number.isInteger(Number(args.amount_minor)) && Number(args.amount_minor) > 0) {
    const unit = Number(args.amount_minor);
    items = [{ name: String(args.item_name || args.title || "VantorCo outcome pilot").trim().slice(0, 200),
      description: String(args.description || "").trim().slice(0, 1000), quantity: "1", unit, line: unit }];
  } else {
    return fail("Provide items with unit_price_minor, or amount_minor with item_name. Nothing was created.");
  }
  const minorOrZero = (v) => (v === undefined || v === null ? 0 : Number(v));
  const discount = minorOrZero(args.discount_minor), tax = minorOrZero(args.tax_minor), charges = minorOrZero(args.charges_minor);
  if ([discount, tax, charges].some((v) => !Number.isInteger(v) || v < 0))
    return fail("discount_minor, tax_minor and charges_minor must be non-negative integers. Nothing was created.");
  const subtotal = items.reduce((sum, i) => sum + i.line, 0);
  const total = subtotal - discount + tax + charges;
  if (total !== expectedTotal)
    return fail(`Exact amount gate: items total ${total} minor does not equal expected_total_minor ${expectedTotal}. Nothing was created. Fix the amount the buyer actually agreed.`);

  const origin = (env.FRONTEND_ORIGIN || "https://vantorco.pages.dev").replace(/\/$/, "");
  const shape = (row, token) => {
    const url = `${origin}/invoice/${encodeURIComponent(token)}`;
    const amount = moneyDisplay(Number(row.total_minor), row.currency);
    const message = `Hello ${clientName}, here is your VantorCo invoice ${row.invoice_number} for ${amount}. Terms as agreed: ${terms} Pay here: ${url}`;
    return {
      ok: true, created: true, invoice_id: row.id, invoice_number: row.invoice_number,
      status: row.status, currency: row.currency, total_minor: Number(row.total_minor),
      amount_display: amount, terms, client_name: clientName,
      client_whatsapp: whatsappDigits ? `+${whatsappDigits}` : null,
      public_url: url,
      whatsapp_url: whatsappDigits ? `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(message)}` : null,
      whatsapp_message: whatsappDigits ? message : null,
      payment_counts_when: "Verified Bachs webhook only. A sent link or a checkout redirect is not payment.",
    };
  };

  if (idempotencyKey) {
    const existing = await env.DB.prepare(
      "SELECT * FROM invoices WHERE idempotency_key = ? ORDER BY created_at ASC LIMIT 1")
      .bind(idempotencyKey).first().catch(() => null);
    if (existing) {
      // M1: tokens are hash-only, so a replay rotates the public link and
      // returns the fresh one. The previous link stops working.
      const freshToken = randomToken(24);
      const freshHash = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(freshToken))))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      await env.DB.prepare("UPDATE invoices SET public_token = NULL, public_token_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
        .bind(freshHash, existing.id).run();
      return { ...shape(existing, freshToken), created: false, idempotent_replay: true };
    }
  }

  // C2: buyer agreement evidence plus Victor's signed single-use approval
  // for this exact client, currency, total and terms. Assertions alone
  // create nothing.
  const approvalError = await consumeApproval(env, "invoice", args.approval_token,
    { client_name: clientName, currency, expected_total_minor: expectedTotal, terms }, identity.id);
  if (approvalError) return fail(approvalError);

  const invoiceId = "inv_" + randomHex(10);
  const clientId = "cli_" + randomHex(10);
  const rawToken = randomToken(24);
  /* Desk public invoice lookup hashes tokens as base64url SHA-256 (worker/index.js sha256), not hex. */
  const tokenHash = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawToken))))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const today = new Date();
  const issueDate = /^\d{4}-\d{2}-\d{2}$/.test(args.issue_date || "") ? args.issue_date : today.toISOString().slice(0, 10);
  const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(args.due_date || "")
    ? args.due_date
    : new Date(today.getTime() + 14 * 86400000).toISOString().slice(0, 10);
  const number = `VCO-${issueDate.slice(0, 4)}-${randomHex(3).toUpperCase()}`;
  const title = String(args.title || items[0].name).trim().slice(0, 200);
  const notes = [
    `Terms agreed: ${terms}`,
    `Agreement evidence: ${evidence}`,
    `Created via MCP create_invoice by agent ${identity.id} for direct client outreach.`,
  ].filter(Boolean).join("\n");
  await env.DB.batch([
    env.DB.prepare("INSERT INTO clients (id, name, email, phone) VALUES (?, ?, ?, ?)")
      .bind(clientId, clientName, clientEmail || null, whatsappDigits ? `+${whatsappDigits}` : null),
    env.DB.prepare(`INSERT INTO invoices
      (id, invoice_number, client_id, public_token_hash, public_token, issue_date, due_date, currency,
       title, description, notes, subtotal_minor, discount_minor, tax_minor, charges_minor, total_minor, status, idempotency_key)
      VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Issued', ?)`)
      .bind(invoiceId, number, clientId, tokenHash, issueDate, dueDate, currency,
        title, String(args.description || "").trim().slice(0, 2000) || null, notes,
        subtotal, discount, tax, charges, total, idempotencyKey || null),
    ...items.map((item, index) => env.DB.prepare(
      "INSERT INTO invoice_items (id, invoice_id, position, name, description, quantity, unit_price_minor, line_total_minor) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind("item_" + randomHex(10), invoiceId, index, item.name, item.description, item.quantity, item.unit, item.line)),
  ]);
  return shape({ id: invoiceId, invoice_number: number, status: "Issued", currency, total_minor: total }, rawToken);
}


// ---- MCP catalog management: top-agent only, Victor approval evidence gate ----
// Create/update/archive/delete outcomes. Nothing changes without
// victor_approved_exact_change true plus approval_evidence (Victor's words,
// verbatim). Update/archive/delete also require expected_name and
// expected_pilot_ngn matching the live row, so a stale view refuses instead
// of overwriting. Delete refuses while orders reference the slug; archive
// (active = 0) is the reversible path. Every accepted change is audit-logged
// with agent, action, evidence hash and before/after snapshots.
async function ensureCatalogAudit(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS catalog_audit (
    id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, action TEXT NOT NULL, slug TEXT NOT NULL,
    evidence_hash TEXT NOT NULL, before_json TEXT, after_json TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`).run();
}
async function catalogHasAlternative(env) {
  const info = await env.DB.prepare("PRAGMA table_info(outcome_catalog)").all();
  return (info.results || []).some((c) => c.name === "alternative");
}
// C2: the approval payload Victor signs in the Desk. It must match the
// change exactly: action, slug, and the offer/patch/snapshot being applied.
function catalogApprovalPayload(name, args) {
  const payload = { action: name, slug: String(args.slug || "").trim().toLowerCase() };
  if (name === "catalog_create") payload.offer = args.offer || {};
  if (name === "catalog_update") {
    payload.expected_name = args.expected_name;
    payload.expected_pilot_ngn = args.expected_pilot_ngn;
    payload.patch = args.patch || {};
  }
  if (name === "catalog_archive" || name === "catalog_delete") {
    payload.expected_name = args.expected_name;
    payload.expected_pilot_ngn = args.expected_pilot_ngn;
  }
  return payload;
}
async function catalogGate(env, name, args, identity) {
  const ev = String(args.approval_evidence || "").trim();
  if (ev.length < 20) return "Refused: approval_evidence must quote Victor's approval of this exact change (at least 20 characters). Nothing was changed.";
  return consumeApproval(env, "catalog", args.approval_token, catalogApprovalPayload(name, args), identity.id);
}
async function catalogAudit(env, identity, action, slug, evidence, before, after) {
  await ensureCatalogAudit(env);
  await env.DB.prepare("INSERT INTO catalog_audit (id, agent_id, action, slug, evidence_hash, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind("cat_" + randomHex(10), identity.id, action, slug, await sha256Hex(evidence),
      before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null).run();
}
async function catalogRowBySlug(env, slug) {
  await ensureCatalog(env);
  const row = await env.DB.prepare("SELECT * FROM outcome_catalog WHERE slug = ?").bind(slug).first();
  return row ? catalogRow(row) : null;
}
function catalogSnapshotCheck(current, args) {
  if (!current) return "Refused: no outcome with that slug exists. Nothing was changed.";
  if (String(args.expected_name || "") !== current.name || Number(args.expected_pilot_ngn) !== current.pilotNgn)
    return `Refused: expected snapshot does not match the live row (live name "${current.name}", pilotNgn ${current.pilotNgn}). Re-read with catalog_list and get Victor's approval for the exact current values. Nothing was changed.`;
  return null;
}
async function catalogWrite(env, offer) {
  const o = catalogPayload(offer);
  const hasAlt = await catalogHasAlternative(env);
  const cols = ["slug","rank","name","outcome","pain","buyer","scope","pilot_ngn","deposit_ngn","pilot_usd","sub_ngn_low","sub_ngn_high","sub_usd_low","sub_usd_high","sub_note","included_json","not_included_json","proof_json","you_supply",...(hasAlt ? ["alternative"] : []),"bundle","active"];
  const vals = [o.slug,o.rank,o.name,o.outcome,o.pain,o.buyer,o.scope,o.pilotNgn,o.depositNgn,o.pilotUsd,o.subNgn[0],o.subNgn[1],o.subUsd[0],o.subUsd[1],o.subNote,JSON.stringify(o.included),JSON.stringify(o.notIncluded),JSON.stringify(o.proof),o.youSupply,...(hasAlt ? [o.alternative] : []),o.bundle ? 1 : 0,o.active];
  await env.DB.prepare(`INSERT INTO outcome_catalog (${cols.join(", ")}, updated_at) VALUES (${cols.map(() => "?").join(", ")}, CURRENT_TIMESTAMP)
    ON CONFLICT(slug) DO UPDATE SET ${cols.slice(1).map((c) => `${c} = excluded.${c}`).join(", ")}, updated_at = CURRENT_TIMESTAMP`).bind(...vals).run();
  return catalogRowBySlug(env, o.slug);
}
async function catalogMcp(env, name, args, identity) {
  if (name === "catalog_list") {
    const offers = await catalogOffers(env, true);
    return { ok: true, count: offers.length, offers };
  }
  // Evidence first, all validation next, single-use approval consumed
  // only immediately before the write so a refusal never burns it.
  if (String(args.approval_evidence || "").trim().length < 20)
    return { ok: false, error: "Refused: approval_evidence (20+ chars, Victor's exact words) is required. Nothing was changed." };
  const consume = async () => catalogGate(env, name, args, identity);
  const slug = String(args.slug || "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(slug)) return { ok: false, error: "Refused: slug must be 3 to 64 chars, lowercase letters, numbers and hyphens. Nothing was changed." };
  const evidence = String(args.approval_evidence).trim();
  if (name === "catalog_create") {
    const existing = await catalogRowBySlug(env, slug);
    if (existing) return { ok: false, error: `Refused: slug "${slug}" already exists (${existing.name}). Use catalog_update with an expected snapshot. Nothing was changed.` };
    const offer = args.offer || {};
    if (!String(offer.name || "").trim() || !String(offer.outcome || "").trim()) return { ok: false, error: "Refused: offer.name and offer.outcome are required. Nothing was changed." };
    const priceError = validateOfferPrices(offer);
    if (priceError) return { ok: false, error: `Refused: ${priceError}` };
    const gate = await consume(); if (gate) return { ok: false, error: gate };
    const after = await catalogWrite(env, { ...offer, slug });
    await catalogAudit(env, identity, "create", slug, evidence, null, after);
    return { ok: true, action: "created", offer: after };
  }
  const current = await catalogRowBySlug(env, slug);
  const snap = catalogSnapshotCheck(current, args);
  if (snap) return { ok: false, error: snap };
  if (name === "catalog_update") {
    const patch = args.patch || {};
    const merged = { ...current, ...patch, slug };
    const priceError = validateOfferPrices(merged);
    if (priceError) return { ok: false, error: `Refused: ${priceError}` };
    const gate = await consume(); if (gate) return { ok: false, error: gate };
    const after = await catalogWrite(env, merged);
    await catalogAudit(env, identity, "update", slug, evidence, current, after);
    return { ok: true, action: "updated", before: current, offer: after };
  }
  if (name === "catalog_archive") {
    const gate = await consume(); if (gate) return { ok: false, error: gate };
    const after = await catalogWrite(env, { ...current, active: false });
    await catalogAudit(env, identity, "archive", slug, evidence, current, after);
    return { ok: true, action: "archived", offer: after, note: "Hidden from the public catalog. Restore with catalog_update patch {active:true} under a fresh approval." };
  }
  if (name === "catalog_delete") {
    const orders = await env.DB.prepare("SELECT count(*) AS count FROM outcome_orders WHERE slug = ?").bind(slug).first().catch(() => ({ count: 0 }));
    if (Number(orders?.count || 0) > 0) return { ok: false, error: `Refused: ${orders.count} order(s) reference "${slug}". Hard delete would orphan buyer history. Use catalog_archive instead. Nothing was changed.` };
    const gate = await consume(); if (gate) return { ok: false, error: gate };
    await env.DB.prepare("DELETE FROM outcome_catalog WHERE slug = ?").bind(slug).run();
    await catalogAudit(env, identity, "delete", slug, evidence, current, null);
    return { ok: true, action: "deleted", slug, before: current };
  }
  return { ok: false, error: "Unknown catalog tool." };
}

// ---- MCP (remote HTTP JSON-RPC) ----
const MCP_TOOLS = [
  { name: "list_outcomes", description: "List the five outcome pilots with approved prices.", inputSchema: { type: "object", properties: {} } },
  { name: "queue_list", description: "List outcome orders, optionally filtered by status, each with its assignment (claiming agent or null). Full buyer details for the operator. Token hashes never returned.", inputSchema: { type: "object", properties: { status: { type: "string", enum: STATUSES }, limit: { type: "number" } } } },
  { name: "queue_get", description: "Get one outcome order by id, with proof and assignment (which agent claimed it, if any).", inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "claim_next", description: "Claim the oldest unclaimed paid order with work to do now, so no other agent works it. Returns claimed:false with entry:null when the pool is empty. Pass a stable agent_id on every call; only the claiming agent may then prepare_batch or upload_proof for the order.", inputSchema: { type: "object", properties: { agent_id: { type: "string" }, agent_name: { type: "string" }, status: { type: "string", enum: CLAIM_NEXT_STATUSES } } } },
  { name: "claim_order", description: "Claim one specific paid order by id. Idempotent for the agent already holding it; 409 with the current assignment when another agent holds it.", inputSchema: { type: "object", properties: { id: { type: "string" }, agent_id: { type: "string" }, agent_name: { type: "string" } }, required: ["id"] } },
  { name: "release_order", description: "Release a claimed order back to the unclaimed pool. Only the claiming agent can release; releasing an unclaimed order is a no-op.", inputSchema: { type: "object", properties: { id: { type: "string" }, agent_id: { type: "string" }, agent_name: { type: "string" } }, required: ["id"] } },
  { name: "prepare_batch", description: "Prepare the next work batch for buyer approval. Sets awaiting_approval and records batch history with a sequence number. Blocked before deposit is verified, while the current batch is open (awaiting approval, approved or in delivery), and while another agent holds the claim; batches never overlap. Pass the same agent_id used to claim.", inputSchema: { type: "object", properties: { id: { type: "string" }, title: { type: "string" }, summary: { type: "string" }, count: { type: "number" }, agent_id: { type: "string" }, agent_name: { type: "string" } }, required: ["id", "title", "summary"] } },
  { name: "upload_proof", description: "Upload proof to the buyer dashboard. Approval gate blocks this before buyer approval, and while another agent holds the claim. Pass the same agent_id used to claim.", inputSchema: { type: "object", properties: { id: { type: "string" }, title: { type: "string" }, detail: { type: "string" }, link: { type: "string" }, status: { type: "string", enum: ["in_delivery", "proof_ready"] }, agent_id: { type: "string" }, agent_name: { type: "string" } }, required: ["id", "title", "detail"] } },
  { name: "set_status", description: "Move an order to agent_working or needs_info, with a note the buyer can see.", inputSchema: { type: "object", properties: { id: { type: "string" }, status: { type: "string", enum: ["agent_working", "needs_info"] }, note: { type: "string" }, agent_id: { type: "string" }, agent_name: { type: "string" } }, required: ["id", "status"] } },
  { name: "agent_heartbeat", description: "Presence heartbeat. Call every few minutes while working so the operator desk shows you connected, with your current order and batch. Report cumulative tokens_spent_total (and input/output totals when known) so the desk shows token spend per agent; never estimate tokens you cannot read. Connected means seen in the last 5 minutes, idle to 30, then offline. Pass the same agent_id on every call for a durable named presence.", inputSchema: { type: "object", properties: { agent_id: { type: "string" }, agent_name: { type: "string" }, current_order_id: { type: "string" }, current_batch_title: { type: "string" }, current_batch_status: { type: "string" }, tokens_spent_total: { type: "number" }, input_tokens_total: { type: "number" }, output_tokens_total: { type: "number" } } } },
  { name: "create_invoice", description: "Create a payable client invoice for direct WhatsApp outreach and return the public payment link plus a ready wa.me send link. Approval gate: nothing is created until the buyer has agreed the exact amount and exact terms. You must pass buyer_agreed_exact_amount_and_terms true, agreement_evidence (for example the buyer WhatsApp reply), terms verbatim, expected_total_minor exactly equal to the items total, and a single-use approval_token Victor issued in the Desk for this exact invoice. Top-agent role only. Any mismatch refuses and creates nothing. Payment counts only on verified Bachs webhook.", inputSchema: { type: "object", properties: { client_name: { type: "string" }, client_email: { type: "string" }, client_whatsapp: { type: "string", description: "International format, for example +2348012345678" }, title: { type: "string" }, description: { type: "string" }, currency: { type: "string", enum: ["NGN", "USD"] }, items: { type: "array", items: { type: "object", properties: { name: { type: "string" }, description: { type: "string" }, quantity: { type: "number" }, unit_price_minor: { type: "number", description: "Exact unit price in kobo or cents" } }, required: ["name", "unit_price_minor"] } }, amount_minor: { type: "number", description: "Single line shortcut instead of items, exact total in minor units" }, item_name: { type: "string" }, discount_minor: { type: "number" }, tax_minor: { type: "number" }, charges_minor: { type: "number" }, expected_total_minor: { type: "number", description: "Exact total the buyer agreed, in minor units. Must equal the computed total." }, terms: { type: "string", description: "Exact agreed terms: what is delivered, deposit or full payment, balance timing" }, buyer_agreed_exact_amount_and_terms: { type: "boolean" }, approval_token: { type: "string", description: "Single-use approval token Victor issued in the Desk for {client_name, currency, expected_total_minor, terms}" }, agreement_evidence: { type: "string", description: "Evidence the buyer agreed, for example their WhatsApp reply with time" }, issue_date: { type: "string" }, due_date: { type: "string" }, idempotency_key: { type: "string", description: "Repeat calls with the same key return the first invoice instead of creating a duplicate" }, agent_id: { type: "string" }, agent_name: { type: "string" } }, required: ["client_name", "expected_total_minor", "terms", "buyer_agreed_exact_amount_and_terms", "agreement_evidence", "approval_token"] } },
  { name: "catalog_list", description: "List every catalog outcome including archived ones, with full copy and prices. Read this before any catalog change so the expected snapshot is exact.", inputSchema: { type: "object", properties: { agent_id: { type: "string" }, agent_name: { type: "string" } } } },
  { name: "catalog_create", description: "Create a new outcome in the public catalog. Approval gate: Victor issues a single-use approval_token in the Desk bound to the exact payload {action, slug, offer}; pass it with approval_evidence quoting him. Refuses if the slug exists. Audit-logged.", inputSchema: { type: "object", properties: { slug: { type: "string" }, offer: { type: "object", description: "name, outcome, alternative, pain, buyer, scope, pilotNgn, depositNgn, pilotUsd, subNgn [low, high], subUsd [low, high], subNote, included[], notIncluded[], proof[], youSupply, rank, bundle, active" }, approval_token: { type: "string", description: "Single-use approval token Victor issued in the Desk for this exact payload. Assertions are not approval." }, approval_evidence: { type: "string", description: "Victor approval quoted verbatim, at least 20 characters" }, agent_id: { type: "string" }, agent_name: { type: "string" } }, required: ["slug", "offer", "approval_token", "approval_evidence"] } },
  { name: "catalog_update", description: "Update an outcome (copy, price, scope, active). Approval gate plus expected snapshot: expected_name and expected_pilot_ngn must match the live row or nothing changes. Audit-logged with before/after.", inputSchema: { type: "object", properties: { slug: { type: "string" }, expected_name: { type: "string", description: "Exact current name from catalog_list; mismatch refuses" }, expected_pilot_ngn: { type: "number", description: "Exact current pilot price in naira; mismatch refuses" }, patch: { type: "object", description: "Fields to change, same shape as catalog_create offer" }, approval_token: { type: "string", description: "Single-use approval token Victor issued in the Desk for this exact payload. Assertions are not approval." }, approval_evidence: { type: "string", description: "Victor approval quoted verbatim, at least 20 characters" }, agent_id: { type: "string" }, agent_name: { type: "string" } }, required: ["slug", "expected_name", "expected_pilot_ngn", "patch", "approval_token", "approval_evidence"] } },
  { name: "catalog_archive", description: "Archive an outcome: hidden from the public catalog, reversible. Approval gate plus expected snapshot required. Prefer this over delete. Audit-logged.", inputSchema: { type: "object", properties: { slug: { type: "string" }, expected_name: { type: "string", description: "Exact current name from catalog_list; mismatch refuses" }, expected_pilot_ngn: { type: "number", description: "Exact current pilot price in naira; mismatch refuses" }, approval_token: { type: "string", description: "Single-use approval token Victor issued in the Desk for this exact payload. Assertions are not approval." }, approval_evidence: { type: "string", description: "Victor approval quoted verbatim, at least 20 characters" }, agent_id: { type: "string" }, agent_name: { type: "string" } }, required: ["slug", "expected_name", "expected_pilot_ngn", "approval_token", "approval_evidence"] } },
  { name: "catalog_delete", description: "Hard-delete an outcome. Approval gate plus expected snapshot required. Refuses while any order references the slug; archive instead. Audit-logged.", inputSchema: { type: "object", properties: { slug: { type: "string" }, expected_name: { type: "string", description: "Exact current name from catalog_list; mismatch refuses" }, expected_pilot_ngn: { type: "number", description: "Exact current pilot price in naira; mismatch refuses" }, approval_token: { type: "string", description: "Single-use approval token Victor issued in the Desk for this exact payload. Assertions are not approval." }, approval_evidence: { type: "string", description: "Victor approval quoted verbatim, at least 20 characters" }, agent_id: { type: "string" }, agent_name: { type: "string" } }, required: ["slug", "expected_name", "expected_pilot_ngn", "approval_token", "approval_evidence"] } },
  { name: "agents_list", description: "List MCP agents seen by this Worker: connected count, presence (connected/idle/offline), last seen, current order, batch and claimed order ids per agent.", inputSchema: { type: "object", properties: { agent_id: { type: "string" }, agent_name: { type: "string" } } } },
];
export const MCP_TOOL_NAMES = MCP_TOOLS.map((t) => t.name);
// Connection pack for one issued credential. The token belongs to this
// agent only, carries its role, and dies when Victor disconnects it.
export function buildConnectionPack(origin, token, agent) {
  const url = `${String(origin).replace(/\/$/, "")}/mcp`;
  const tools = agent.role === "top" ? MCP_TOOL_NAMES : MCP_TOOL_NAMES.filter((n) => !TOP_ONLY_TOOLS.includes(n));
  const config = JSON.stringify({
    mcpServers: { vantorco: { url, headers: { Authorization: `Bearer ${token}` } } },
  }, null, 2);
  const prompt = [
    `You are ${agent.name} (${agent.agentId}), role ${agent.role}, connecting to the VantorCo Outcomes MCP server.`,
    "",
    `MCP endpoint: ${url}`,
    `Authorization: Bearer ${token}`,
    "",
    "Your identity is bound to this credential. Do not pass a different agent_id; it will be refused.",
    "Schedule this as a recurring task every 5 minutes. Each run: agent_heartbeat, then claim_next repeatedly (max 5 orders) until no work is available. Orders are auto-assigned to connected agents, so check every run even if nobody told you work arrived. If your platform cannot schedule recurring tasks, say so plainly to Victor instead of silently working once.",
    "Prepare the work as a batch with prepare_batch. Nothing sends to the buyer list before buyer approval.",
    "After approval and delivery, upload_proof with concrete evidence, then release_order.",
    "Heartbeat every few minutes while working, reporting cumulative tokens_spent_total plus input_tokens_total and output_tokens_total when you can read them, never estimated. If no work is available, end that run quietly and wait for the next scheduled run.",
    agent.role === "top"
      ? "As top agent you may also create_invoice and manage the catalog, but only with a single-use approval_token Victor issued in the Desk for the exact payload, plus buyer agreement evidence for invoices. Never create an invoice before the buyer agrees the exact amount and terms."
      : "You are a worker agent: queue work only. Invoicing and catalog changes are top-agent only and will be refused.",
    "Never invent proof, never mark payment states, and never work an order claimed by another agent.",
  ].join("\n");
  const pack = ["VANTORCO AGENT CONNECTION PACK", "", `Agent: ${agent.name} (${agent.agentId}), role ${agent.role}`, "", "MCP config JSON:", config, "", "Agent prompt:", prompt].join("\n");
  return { url, config, prompt, pack, tools };
}
const rpcError = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
const mcpResult = (payload, isError = false) => ({ content: [{ type: "text", text: JSON.stringify(payload) }], structuredContent: payload, isError });

const TOP_ONLY_TOOLS = ["create_invoice", "catalog_create", "catalog_update", "catalog_archive", "catalog_delete"];
async function mcpCallTool(env, name, args, identity) {
  // C1 role gate: worker credentials work the queue; only the top agent
  // invoices or changes the catalog.
  if (TOP_ONLY_TOOLS.includes(name) && identity.role !== "top") {
    return mcpResult({ ok: false, error: `Refused: ${name} is top-agent only. Your credential role is ${identity.role}. Nothing was changed.` }, true);
  }
  if (name === "list_outcomes") {
    await heartbeat(env, identity, "tools/call:list_outcomes");
    const offers = await catalogOffers(env);
    return mcpResult({ ok: true, offers: offers.map((o) => ({ slug: o.slug, name: o.name, outcome: o.outcome, pilotNgn: o.pilotNgn, depositNgn: o.depositNgn, pilotUsd: o.pilotUsd })), bundle: BUNDLE });
  }
  if (!env.DB) return mcpResult({ ok: false, error: "Database binding is missing. Nothing was read or stored." }, true);
  if (name === "agent_heartbeat") {
    await heartbeat(env, identity, "tools/call:agent_heartbeat", { orderId: args.current_order_id || null, batchTitle: args.current_batch_title || null, batchStatus: args.current_batch_status || null });
    const presence = await agentsPresence(env);
    return mcpResult({ ok: true, you: identity.id, connectedAgents: presence.connected, totalAgents: presence.total, windowMinutes: presence.windowMinutes, agents: presence.agents });
  }
  if (name === "agents_list") {
    await heartbeat(env, identity, "tools/call:agents_list");
    const presence = await agentsPresence(env);
    // Workers see only themselves; the top agent oversees everyone.
    const visible = identity.role === "top" ? presence.agents : presence.agents.filter((a) => a.id === identity.id);
    return mcpResult({ ok: true, connectedAgents: presence.connected, totalAgents: presence.total, windowMinutes: presence.windowMinutes, agents: visible });
  }
  if (name === "queue_list") {
    await heartbeat(env, identity, "tools/call:queue_list");
    if (args.status && !STATUSES.includes(args.status)) return mcpResult({ ok: false, error: "Unknown status filter." }, true);
    const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 200);
    // Worker scope (C1): own claimed orders plus unclaimed paid work.
    // Full buyer PII for the whole queue is top-agent only.
    const scope = identity.role === "top" ? "" :
      " AND payment_status IN ('Successful','Free') AND (assigned_agent_id IS NULL OR assigned_agent_id = '' OR assigned_agent_id = ?)";
    const scopeBind = identity.role === "top" ? [] : [identity.id];
    const rows = args.status
      ? await env.DB.prepare(`SELECT * FROM outcome_orders WHERE status = ?${scope} ORDER BY created_at DESC LIMIT ?`).bind(args.status, ...scopeBind, limit).all()
      : await env.DB.prepare(`SELECT * FROM outcome_orders WHERE 1 = 1${scope} ORDER BY created_at DESC LIMIT ?`).bind(...scopeBind, limit).all();
    const entries = [];
    for (const row of rows.results || []) entries.push(shapeOrder(row, await proofFor(env, row.id), true, await batchesFor(env, row.id)));
    return mcpResult({ ok: true, count: entries.length, entries });
  }
  if (name === "queue_get") {
    const row = await getOrder(env, args.id);
    await heartbeat(env, identity, "tools/call:queue_get", { orderId: row?.id || null, batchStatus: row?.status || null });
    if (!row) return mcpResult({ ok: false, error: "Order not found." }, true);
    if (identity.role !== "top" && row.assigned_agent_id && row.assigned_agent_id !== identity.id) {
      return mcpResult({ ok: false, error: "Order is claimed by another agent. Workers only read their own claimed or unclaimed paid orders." }, true);
    }
    return mcpResult({ ok: true, entry: shapeOrder(row, await proofFor(env, row.id), true, await batchesFor(env, row.id)) });
  }
  if (name === "claim_next" || name === "claim_order" || name === "release_order") {
    const r = name === "claim_next" ? await claimNext(env, args, identity)
      : name === "claim_order" ? await claimOrder(env, args.id, identity)
        : await releaseOrder(env, args.id, identity);
    await heartbeat(env, identity, `tools/call:${name}`, name === "release_order" && r.httpStatus === 200
      ? { clearOrder: true }
      : { orderId: r.payload.entry?.id || null, batchStatus: r.payload.entry?.status || null });
    return mcpResult({ ...r.payload, httpStatus: r.httpStatus }, r.httpStatus !== 200);
  }
  if (name === "prepare_batch") {
    const r = await applyOperatorUpdate(env, args.id, { status: "awaiting_approval", preparedBatch: { title: args.title, summary: args.summary, count: args.count } }, identity);
    await heartbeat(env, identity, "tools/call:prepare_batch", { orderId: args.id, batchTitle: args.title, batchStatus: "awaiting_approval", countBatch: r.httpStatus === 200 });
    return mcpResult({ ...r.payload, httpStatus: r.httpStatus }, r.httpStatus !== 200);
  }
  if (name === "upload_proof") {
    const r = await applyOperatorUpdate(env, args.id, { status: args.status || "proof_ready", proof: { title: args.title, detail: args.detail, link: args.link } }, identity);
    await heartbeat(env, identity, "tools/call:upload_proof", { orderId: args.id, batchTitle: args.title, batchStatus: args.status || "proof_ready", countProof: r.httpStatus === 200 });
    return mcpResult({ ...r.payload, httpStatus: r.httpStatus }, r.httpStatus !== 200);
  }
  if (name === "create_invoice") {
    const r = await createInvoiceMcp(env, args, identity);
    await heartbeat(env, identity, "tools/call:create_invoice", { batchTitle: r.created ? `Invoice ${r.invoice_number}` : "Invoice refused by gate", batchStatus: r.ok ? "invoice_issued" : "invoice_refused" });
    return mcpResult(r, !r.ok);
  }
  if (name.startsWith("catalog_")) {
    const r = await catalogMcp(env, name, args, identity);
    await heartbeat(env, identity, `tools/call:${name}`, { batchTitle: r.ok ? `Catalog ${r.action || "listed"} ${args.slug || ""}`.trim() : "Catalog change refused by gate", batchStatus: r.ok ? "catalog_changed" : "catalog_refused" });
    return mcpResult(r, !r.ok);
  }
  if (name === "set_status") {
    const r = await applyOperatorUpdate(env, args.id, { status: args.status, note: args.note }, identity);
    await heartbeat(env, identity, "tools/call:set_status", { orderId: args.id, batchStatus: args.status });
    return mcpResult({ ...r.payload, httpStatus: r.httpStatus }, r.httpStatus !== 200);
  }
  return null;
}

async function handleMcp(request, env, cors) {
  if (request.method === "GET") return json({ ok: false, error: "MCP endpoint is POST only. No SSE stream is offered." }, 405, cors);
  const auth = await authenticateOperator(request, env);
  if (!auth) return json(rpcError(null, -32001, "Unauthorized: send Authorization: Bearer <your per-agent credential>."), 401, cors);
  if (!(await checkRateLimit(env, "mcp", auth.agentId, 300, 60))) {
    return json(rpcError(null, -32002, "Rate limit: too many MCP calls for this credential. Wait a minute."), 429, cors);
  }
  const parsed = await readJsonBody(request, 262144);
  if (parsed.error) return json(rpcError(null, -32700, parsed.error), 400, cors);
  const body = parsed.body;
  if (Array.isArray(body) && body.length > 20) {
    return json(rpcError(null, -32600, "Batch too large: at most 20 JSON-RPC messages per request."), 400, cors);
  }
  const handleOne = async (msg) => {
    if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return rpcError(msg && msg.id, -32600, "Invalid request.");
    const toolArgs = msg.method === "tools/call" ? (msg.params?.arguments || {}) : {};
    // Identity comes from the credential. A mismatched agent_id argument
    // is impersonation, refused outright (C1).
    const claimedId = slugId(toolArgs.agent_id || toolArgs.agentId || request.headers.get("x-agent-id"));
    if (claimedId && auth.agentId && claimedId !== auth.agentId) {
      return rpcError(msg.id ?? null, -32003, `Refused: agent_id "${claimedId}" does not match your credential (${auth.agentId}). Identity is bound to the credential.`);
    }
    const identity = agentIdentity(request, toolArgs, msg.params?.clientInfo, auth);
    const revoked = await agentRevoked(env, identity.id);
    if (revoked && !msg.method.startsWith("notifications/")) {
      return rpcError(msg.id ?? null, -32003, `Agent ${identity.id} was disconnected by the operator${revoked.revoke_reason ? `: ${revoked.revoke_reason}` : ""}. Heartbeat, claiming and all tools are blocked until the operator allows reconnect in the Desk.`);
    }
    if (msg.method !== "tools/call") {
      await heartbeat(env, identity, msg.method === "initialize" ? "initialize" : msg.method);
    }
    if (msg.method.startsWith("notifications/")) return null;
    const id = msg.id ?? null;
    if (msg.method === "initialize") {
      const asked = msg.params && msg.params.protocolVersion;
      const version = ["2025-06-18", "2025-03-26", "2024-11-05"].includes(asked) ? asked : "2025-03-26";
      return { jsonrpc: "2.0", id, result: { protocolVersion: version, capabilities: { tools: {} }, serverInfo: { name: "vantorco-outcomes-operator", version: "2.0.0" }, agent: { id: auth.agentId, name: auth.name, role: auth.role } } };
    }
    if (msg.method === "ping") return { jsonrpc: "2.0", id, result: {} };
    if (msg.method === "tools/list") {
      const tools = auth.role === "top" ? MCP_TOOLS : MCP_TOOLS.filter((t) => !TOP_ONLY_TOOLS.includes(t.name));
      return { jsonrpc: "2.0", id, result: { tools } };
    }
    if (msg.method === "tools/call") {
      const name = msg.params && msg.params.name;
      const args = (msg.params && msg.params.arguments) || {};
      if (!MCP_TOOLS.some((t) => t.name === name)) return rpcError(id, -32602, "Unknown tool: " + name);
      return { jsonrpc: "2.0", id, result: await mcpCallTool(env, name, args, identity) };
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
      const isOperator = isTop(await authenticateOperator(request, env, controlRoomAdmin));
      if (!isOperator) return json({ ok: database === "connected", service: "vantorco-outcomes" }, database === "connected" ? 200 : 503, cors);
      return json({
        ok: database === "connected", service: "vantorco-outcomes", database,
        outcomes: (await catalogOffers(env)).length,
        checkout: env.BACHS_API_KEY ? "bachs-direct" : "not-configured",
        operatorDashboard: "per-agent-credentials",
        mcp: "per-agent-credentials",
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

    if (path === "/api/outcomes/promo/validate" && request.method === "POST") {
      if (!env.DB) return json({ ok: false, error: PROMO_GENERIC }, 503, cors);
      if (!(await checkRateLimit(env, "promo-validate", clientIp(request), 20, 600))) return rateLimited(cors);
      const parsedPromo = await readJsonBody(request, 16384);
      if (parsedPromo.error) return json({ ok: false, error: PROMO_GENERIC }, 400, cors);
      const body = parsedPromo.body;
      const offers = await catalogOffers(env);
      const offer = offers.find((o) => o.slug === body.slug);
      const bundle = body.slug === "school-bundle";
      if (!offer && !bundle) return json({ ok: false, error: PROMO_GENERIC }, 400, cors);
      const chosen = bundle ? BUNDLE : offer;
      const p = await pricing(request, env);
      const isNg = p.country === "NG";
      const currency = isNg ? "NGN" : "USD";
      const depositMinor = isNg ? chosen.depositNgn * 100 : Math.round((chosen.pilotUsd / 2) * 100);
      const evaluated = await evaluatePromo(env, body.promoCode, body.slug, depositMinor, currency);
      if (!evaluated.ok || !evaluated.code) return json({ ok: false, error: PROMO_GENERIC }, 400, cors);
      const discounted = depositMinor - evaluated.discountMinor;
      return json({ ok: true, promoCode: evaluated.code, percent: evaluated.percent,
        discountMinor: evaluated.discountMinor, currency,
        depositDisplay: currency === "NGN" ? ngnFormat(discounted / 100) : "$" + (discounted / 100).toFixed(2),
        discountDisplay: currency === "NGN" ? ngnFormat(evaluated.discountMinor / 100) : "$" + (evaluated.discountMinor / 100).toFixed(2) }, 200, cors);
    }

    if (path === "/api/outcomes/promo" && (request.method === "GET" || request.method === "POST")) {
      const auth = await authenticateOperator(request, env, controlRoomAdmin);
      if (!auth) return json({ ok: false, error: "Unauthorized." }, 401, cors);
      if (!isTop(auth)) return json({ ok: false, error: "Promo management is top-agent or Desk only." }, 403, cors);
      if (!env.DB || !(await promoTablesReady(env))) return json({ ok: false, error: "Promo tables are not migrated yet (0011)." }, 503, cors);
      if (request.method === "GET") {
        const rows = await env.DB.prepare(`SELECT c.*, (SELECT count(*) FROM promo_redemptions r WHERE r.code = c.code AND r.status = 'redeemed') AS redeemed,
          (SELECT count(*) FROM promo_redemptions r WHERE r.code = c.code AND r.status = 'reserved' AND r.reserved_until > ?) AS reserved
          FROM promo_codes c ORDER BY c.created_at DESC`).bind(new Date().toISOString()).all();
        return json({ ok: true, promos: rows.results || [] }, 200, cors);
      }
      const body = await request.json().catch(() => ({}));
      const code = normalizePromo(body.code);
      const percent = Math.floor(Number(body.percentOffDeposit));
      if (!/^[A-Z0-9][A-Z0-9-]{2,31}$/.test(code)) return json({ ok: false, error: "Code must be 3 to 32 characters: letters, numbers, hyphens." }, 400, cors);
      if (!Number.isInteger(percent) || percent < 1 || percent > 50) return json({ ok: false, error: "Percent off deposit must be a whole number from 1 to 50. The cap is a guardrail, not a suggestion." }, 400, cors);
      const maxRedemptions = body.maxRedemptions == null ? null : Math.floor(Number(body.maxRedemptions));
      if (maxRedemptions !== null && (!Number.isInteger(maxRedemptions) || maxRedemptions < 1)) return json({ ok: false, error: "Max redemptions must be a positive whole number or empty." }, 400, cors);
      const expiresAt = body.expiresAt ? new Date(body.expiresAt).toISOString() : null;
      if (body.expiresAt && Number.isNaN(Date.parse(body.expiresAt))) return json({ ok: false, error: "Expiry date is not readable." }, 400, cors);
      if (expiresAt && expiresAt <= new Date().toISOString()) return json({ ok: false, error: "Expiry must be in the future." }, 400, cors);
      const appliesSlug = body.appliesSlug ? String(body.appliesSlug).slice(0, 64) : null;
      await env.DB.prepare(`INSERT INTO promo_codes (code, percent_off_deposit, max_discount_minor, applies_slug, expires_at, max_redemptions, active, note)
        VALUES (?, ?, ?, ?, ?, ?, 1, ?)
        ON CONFLICT(code) DO UPDATE SET percent_off_deposit = excluded.percent_off_deposit,
          max_discount_minor = excluded.max_discount_minor, applies_slug = excluded.applies_slug,
          expires_at = excluded.expires_at, max_redemptions = excluded.max_redemptions, active = 1, note = excluded.note`)
        .bind(code, percent, body.maxDiscountMinor == null ? null : Math.max(0, Math.floor(Number(body.maxDiscountMinor))),
          appliesSlug, expiresAt, maxRedemptions, String(body.note || "").slice(0, 200)).run();
      return json({ ok: true, promoCode: code, percent, maxRedemptions, expiresAt, appliesSlug }, 200, cors);
    }

    if (path === "/api/outcomes/checkout" && request.method === "POST") {
      if (!env.DB) return json({ ok: false, error: "Database binding is missing. Nothing was stored." }, 503, cors);
      if (!(await checkRateLimit(env, "checkout", clientIp(request), 10, 3600))) return rateLimited(cors);
      const parsedCheckout = await readJsonBody(request, 32768);
      if (parsedCheckout.error) return json({ ok: false, error: "Checkout details could not be read." }, 400, cors);
      const body = parsedCheckout.body;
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
      const depositBeforePromoMinor = isNg ? chosen.depositNgn * 100 : Math.round((chosen.pilotUsd / 2) * 100);
      const evaluated = await evaluatePromo(env, body.promoCode, body.slug, depositBeforePromoMinor, checkoutCurrency);
      if (!evaluated.ok) return json({ ok: false, error: evaluated.error }, 400, cors);
      const depositMinor = depositBeforePromoMinor - evaluated.discountMinor;
      const isFree = depositBeforePromoMinor === 0;
      if (!isFree && !(depositMinor > 0)) return json({ ok: false, error: "This outcome is not purchasable right now." }, 400, cors);
      const depositDisplay = evaluated.code
        ? (checkoutCurrency === "NGN" ? ngnFormat(depositMinor / 100) : "$" + (depositMinor / 100).toFixed(2))
        : priced.depositDisplay;
      const id = "vo_" + randomHex(12);
      const statusToken = randomToken(32);
      if (evaluated.code && !(await reservePromo(env, evaluated, id, email, checkoutCurrency))) {
        return json({ ok: false, error: PROMO_GENERIC }, 400, cors);
      }
      const promoReady = evaluated.code ? true : await promoTablesReady(env);
      if (promoReady) {
        await env.DB.prepare(`INSERT INTO outcome_orders
          (id, slug, offer_name, name, email, business, role, list_size, details, country, currency,
           pilot_display, deposit_display, deposit_minor, checkout_currency, status, payment_status, token_hash,
           promo_code, promo_discount_minor, deposit_before_promo_minor)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(id, body.slug, chosen.name, name, email, business,
            String(body.role || "").slice(0, 120), String(body.listSize || "").slice(0, 80), details,
            p.country, p.currency, priced.pilotDisplay, depositDisplay,
            depositMinor, checkoutCurrency, isFree ? "queued" : "awaiting_payment", isFree ? "Free" : "Unpaid", await sha256Hex(statusToken),
            evaluated.code, evaluated.discountMinor, depositBeforePromoMinor).run();
      } else {
        await env.DB.prepare(`INSERT INTO outcome_orders
          (id, slug, offer_name, name, email, business, role, list_size, details, country, currency,
           pilot_display, deposit_display, deposit_minor, checkout_currency, status, payment_status, token_hash)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(id, body.slug, chosen.name, name, email, business,
            String(body.role || "").slice(0, 120), String(body.listSize || "").slice(0, 80), details,
            p.country, p.currency, priced.pilotDisplay, depositDisplay,
            depositMinor, checkoutCurrency, isFree ? "queued" : "awaiting_payment", isFree ? "Free" : "Unpaid", await sha256Hex(statusToken)).run();
      }
      if (isFree) await autoAssign(env, id);
      const order = await getOrder(env, id);
      const checkout = isFree ? { checkout_url: null } : await createCheckout(env, order, origin, statusToken);
      if (!checkout.checkout_url && evaluated.code) await releasePromo(env, id);
      return json({
        ok: true, stored: true, id, statusToken,
        status: isFree ? "queued" : "awaiting_payment", statusLabel: isFree ? STATUS_LABELS.queued : STATUS_LABELS.awaiting_payment,
        pilotDisplay: priced.pilotDisplay, depositDisplay,
        promoCode: evaluated.code, promoDiscountMinor: evaluated.discountMinor,
        checkout_url: checkout.checkout_url || null,
        checkout_error: checkout.error || null,
        next: isFree
          ? "Free outcome queued. An agent will claim it, prepare the work, and nothing sends in your name until you approve the first batch."
          : checkout.checkout_url
          ? "Pay the deposit by direct checkout. Your pilot enters the queue the moment payment is verified by webhook. Nothing sends in your name until you approve the first batch."
          : "Your place is saved. Open your dashboard to pay the deposit when checkout is ready.",
      }, isFree || checkout.checkout_url ? 200 : 202, cors);
    }

    if (path === "/api/outcomes/checkout/resume" && request.method === "POST") {
      if (!(await checkRateLimit(env, "checkout-resume", clientIp(request), 20, 3600))) return rateLimited(cors);
      const parsedResume = await readJsonBody(request, 16384);
      if (parsedResume.error) return json({ ok: false, error: "Order not found. Check your status link." }, 404, cors);
      const body = parsedResume.body;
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
      if (!(await checkRateLimit(env, "buyer-status", clientIp(request), 120, 3600))) return rateLimited(cors);
      const row = await getOrder(env, url.searchParams.get("id"));
      const token = url.searchParams.get("token") || "";
      if (!row || !timingSafeEqual(await sha256Hex(token), row.token_hash)) {
        return json({ ok: false, error: "Order not found. Check your status link." }, 404, cors);
      }
      return json({ ok: true, entry: shapeOrder(row, await proofFor(env, row.id), false, await batchesFor(env, row.id)) }, 200, cors);
    }

    if (path === "/api/outcomes/approve" && request.method === "POST") {
      if (!(await checkRateLimit(env, "buyer-approve", clientIp(request), 30, 3600))) return rateLimited(cors);
      const parsedApprove = await readJsonBody(request, 16384);
      if (parsedApprove.error) return json({ ok: false, error: "Order not found. Check your status link." }, 404, cors);
      const body = parsedApprove.body;
      if (body.decision !== "approve" && body.decision !== "reject") {
        return json({ ok: false, error: "Decision must be approve or reject." }, 400, cors);
      }
      const row = await getOrder(env, body.id);
      if (!row || !timingSafeEqual(await sha256Hex(String(body.token || "")), row.token_hash)) {
        return json({ ok: false, error: "Order not found. Check your status link." }, 404, cors);
      }
      if (row.status !== "awaiting_approval") {
        return json({ ok: false, error: "Nothing is waiting for your approval right now. Current status: " + (STATUS_LABELS[row.status] || row.status) }, 409, cors);
      }
      const next = body.decision === "reject" ? "rejected_by_user" : "approved";
      const decided = await env.DB.prepare("UPDATE outcome_orders SET status = ?, decided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'awaiting_approval'").bind(next, row.id).run();
      if (!decided?.meta?.changes) {
        return json({ ok: false, error: "Nothing is waiting for your approval right now." }, 409, cors);
      }
      await ensureAgentRegistry(env);
      await env.DB.prepare(`UPDATE outcome_batches SET status = ?, decided_at = ?
        WHERE id = (SELECT id FROM outcome_batches WHERE order_id = ? ORDER BY seq DESC LIMIT 1)`)
        .bind(next, new Date().toISOString(), row.id).run();
      const fresh = await getOrder(env, row.id);
      return json({ ok: true, entry: shapeOrder(fresh, await proofFor(env, row.id), false, await batchesFor(env, row.id)) }, 200, cors);
    }

    if (path === "/api/outcomes/operator-decide" && request.method === "POST") {
      const auth = await authenticateOperator(request, env, controlRoomAdmin);
      if (!auth) return json({ ok: false, error: "Unauthorized." }, 401, cors);
      const parsed = await readJsonBody(request, 16384);
      if (parsed.error) return json({ ok: false, error: "Could not read decision." }, 400, cors);
      const body = parsed.body;
      if (body.decision !== "approve" && body.decision !== "reject") return json({ ok: false, error: "Decision must be approve or reject." }, 400, cors);
      const row = await getOrder(env, body.id);
      if (!row) return json({ ok: false, error: "Order not found." }, 404, cors);
      if (row.status !== "awaiting_approval") return json({ ok: false, error: "Nothing waiting for approval. Current: " + (STATUS_LABELS[row.status] || row.status) }, 409, cors);
      const next = body.decision === "reject" ? "rejected_by_user" : "approved";
      const decided = await env.DB.prepare("UPDATE outcome_orders SET status = ?, decided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'awaiting_approval'").bind(next, row.id).run();
      if (!decided?.meta?.changes) return json({ ok: false, error: "Already decided." }, 409, cors);
      await ensureAgentRegistry(env);
      await env.DB.prepare("UPDATE outcome_batches SET status = ?, decided_at = ? WHERE id = (SELECT id FROM outcome_batches WHERE order_id = ? ORDER BY seq DESC LIMIT 1)").bind(next, new Date().toISOString(), row.id).run();
      return json({ ok: true, entry: await shapedEntry(env, await getOrder(env, row.id)) }, 200, cors);
    }
    if (path === "/api/outcomes/catalog" && (request.method === "GET" || request.method === "POST")) {
      const auth = await authenticateOperator(request, env, controlRoomAdmin);
      if (!auth) return json({ ok: false, error: "Unauthorized." }, 401, cors);
      if (!isTop(auth)) return json({ ok: false, error: "Catalog management is top-agent or Desk only." }, 403, cors);
      if (!env.DB) return json({ ok: false, error: "Database binding is missing." }, 503, cors);
      await ensureCatalog(env);
      if (request.method === "GET") return json({ ok: true, offers: await catalogOffers(env, true) }, 200, cors);
      const parsedCatalog = await readJsonBody(request, 65536);
      if (parsedCatalog.error) return json({ ok: false, error: "Catalog payload could not be read." }, 400, cors);
      const body = parsedCatalog.body;
      const slug = String(body.slug || "").trim().toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
      if (!slug) return json({ ok: false, error: "A product slug is required." }, 400, cors);
      const current = await env.DB.prepare("SELECT * FROM outcome_catalog WHERE slug = ?").bind(slug).first();
      const base = current ? catalogRow(current) : { slug, rank: 1, name: "New outcome", outcome: "", pain: "", buyer: "", scope: "", pilotNgn: 5000, depositNgn: 5000, pilotUsd: 4, subNgn: [0, 0], subUsd: [0, 0], subNote: "", included: [], notIncluded: [], proof: [], youSupply: "", alternative: "", bundle: false, active: true };
      const merged = { ...base, ...body, slug, subNgn: body.subNgn || base.subNgn, subUsd: body.subUsd || base.subUsd, active: body.active !== false };
      if (!String(merged.name || "").trim() || !String(merged.outcome || "").trim()) return json({ ok: false, error: "Name and outcome are required." }, 400, cors);
      const priceError = validateOfferPrices(merged);
      if (priceError) return json({ ok: false, error: priceError }, 400, cors);
      // M3: shared catalogWrite binds every column including alternative.
      const offer = await catalogWrite(env, merged);
      return json({ ok: true, offer }, 200, cors);
    }

    if (path === "/api/agents" && request.method === "GET") {
      const auth = await authenticateOperator(request, env, controlRoomAdmin);
      if (!auth) return json({ ok: false, error: "Unauthorized." }, 401, cors);
      if (!env.DB) return json({ ok: false, error: "Database binding is missing." }, 503, cors);
      const presence = await agentsPresence(env);
      const visible = isTop(auth) ? presence.agents : presence.agents.filter((a) => a.id === auth.agentId);
      return json({ ok: true, connectedAgents: presence.connected, totalAgents: presence.total, windowMinutes: presence.windowMinutes, agents: visible }, 200, cors);
    }

    // Credential issuance is Desk-session only (Victor). A top agent cannot
    // mint credentials for itself or others.
    if (path === "/api/agents/credentials" && request.method === "POST") {
      if (!controlRoomAdmin) return json({ ok: false, error: "Credentials are issued from the Desk session only." }, 403, cors);
      if (!env.DB) return json({ ok: false, error: "Database binding is missing." }, 503, cors);
      const credTable = await env.DB.prepare("SELECT id FROM agent_credentials LIMIT 1").first().catch(() => undefined);
      if (credTable === undefined) return json({ ok: false, error: "Agent credentials need migration 0013." }, 503, cors);
      const parsedCred = await readJsonBody(request, 16384);
      if (parsedCred.error) return json({ ok: false, error: "Credential request could not be read." }, 400, cors);
      const body = parsedCred.body;
      const agentId = slugId(body.agent_id || body.id);
      const name = String(body.name || "").trim().slice(0, 120);
      const role = body.role === "top" ? "top" : "worker";
      if (!agentId || agentId.length < 3) return json({ ok: false, error: "agent_id is required (at least 3 characters)." }, 400, cors);
      if (name.length < 2) return json({ ok: false, error: "Agent name is required." }, 400, cors);
      const token = "vant_agent_" + randomToken(32);
      const tokenHash = await sha256Hex(token);
      await ensureAgentRegistry(env);
      const now = new Date().toISOString();
      await env.DB.prepare(`INSERT INTO mcp_agents (id, name, status, last_seen_at, first_seen_at, updated_at)
        VALUES (?, ?, 'offline', '1970-01-01T00:00:00.000Z', ?, ?)
        ON CONFLICT(id) DO UPDATE SET name = excluded.name, revoked_at = NULL, revoke_reason = NULL, updated_at = excluded.updated_at`)
        .bind(agentId, name, now, now).run().catch(async () => {
          await env.DB.prepare(`INSERT INTO mcp_agents (id, name, status, last_seen_at, first_seen_at, updated_at)
            VALUES (?, ?, 'offline', '1970-01-01T00:00:00.000Z', ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at`)
            .bind(agentId, name, now, now).run();
        });
      try { await env.DB.prepare("UPDATE mcp_agents SET role = ? WHERE id = ?").bind(role, agentId).run(); } catch { /* pre-0013 */ }
      await env.DB.prepare(`INSERT INTO agent_credentials (id, agent_id, name, role, token_hash)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(agent_id) DO UPDATE SET name = excluded.name, role = excluded.role,
          token_hash = excluded.token_hash, revoked_at = NULL`)
        .bind("cred_" + randomHex(10), agentId, name, role, tokenHash).run();
      const pack = buildConnectionPack(url.origin, token, { agentId, name, role });
      return json({ ok: true, agent_id: agentId, name, role, token, ...pack }, 200, cors);
    }

    // Approval issuance is Desk-session only (Victor signs the exact payload).
    if (path === "/api/approvals" && request.method === "POST") {
      if (!controlRoomAdmin) return json({ ok: false, error: "Approvals are issued from the Desk session only." }, 403, cors);
      if (!env.DB) return json({ ok: false, error: "Database binding is missing." }, 503, cors);
      const parsedApproval = await readJsonBody(request, 65536);
      if (parsedApproval.error) return json({ ok: false, error: "Approval request could not be read." }, 400, cors);
      const body = parsedApproval.body;
      const kind = body.kind === "invoice" ? "invoice" : body.kind === "catalog" ? "catalog" : null;
      if (!kind) return json({ ok: false, error: "kind must be catalog or invoice." }, 400, cors);
      if (!body.payload || typeof body.payload !== "object" || Array.isArray(body.payload)) {
        return json({ ok: false, error: "payload must be the exact JSON object being approved." }, 400, cors);
      }
      const ttlMinutes = Math.min(60, Math.max(5, Math.floor(Number(body.ttlMinutes) || 30)));
      const token = "vant_approve_" + randomToken(32);
      const expiresAt = new Date(Date.now() + ttlMinutes * 60000).toISOString();
      await env.DB.prepare(`INSERT INTO approval_tokens (id, kind, token_hash, payload_hash, agent_id, expires_at)
        VALUES (?, ?, ?, ?, ?, ?)`)
        .bind("apr_" + randomHex(10), kind, await sha256Hex(token), await payloadHash(body.payload),
          slugId(body.agent_id) || null, expiresAt).run();
      return json({ ok: true, kind, approval_token: token, expires_at: expiresAt, payload: body.payload }, 200, cors);
    }

    if ((path === "/api/agents/disconnect" || path === "/api/agents/reconnect" || path === "/api/agents/delete") && request.method === "POST") {
      const auth = await authenticateOperator(request, env, controlRoomAdmin);
      if (!auth) return json({ ok: false, error: "Unauthorized." }, 401, cors);
      if (!isTop(auth)) return json({ ok: false, error: "Disconnect control is top-agent or Desk only." }, 403, cors);
      if (!env.DB) return json({ ok: false, error: "Database binding is missing." }, 503, cors);
      await ensureAgentRegistry(env);
      if (!agentHasUsageColumns) return json({ ok: false, error: "Disconnect control needs migration 0010. Run migrations, then retry." }, 503, cors);
      const parsedControl = await readJsonBody(request, 16384);
      if (parsedControl.error) return json({ ok: false, error: "Control request could not be read." }, 400, cors);
      const body = parsedControl.body;
      const agentId = slugId(body.id || body.agent_id);
      if (!agentId) return json({ ok: false, error: "Agent id is required." }, 400, cors);
      const existing = await env.DB.prepare("SELECT * FROM mcp_agents WHERE id = ?").bind(agentId).first();
      if (!existing) return json({ ok: false, error: "Agent not found." }, 404, cors);
      if (path.endsWith("/delete")) {
        if (!existing.revoked_at) return json({ ok: false, error: "Disconnect the agent first, then delete its card." }, 409, cors);
        try { await env.DB.prepare("DELETE FROM agent_credentials WHERE agent_id = ?").bind(agentId).run(); } catch { /* pre-0013 */ }
        await env.DB.prepare("DELETE FROM mcp_agents WHERE id = ?").bind(agentId).run();
        return json({ ok: true, deleted: true, id: agentId }, 200, cors);
      }
      const disconnect = path.endsWith("/disconnect");
      let releasedClaims = 0;
      if (disconnect) {
        await env.DB.prepare("UPDATE mcp_agents SET revoked_at = ?, revoke_reason = ?, status = 'disconnected', current_order_id = NULL, current_batch_title = NULL, current_batch_status = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
          .bind(new Date().toISOString(), String(body.reason || "Disconnected by operator").slice(0, 300), agentId).run();
        // C1/M7: revoke the credential itself, so MCP and REST both die.
        try {
          await env.DB.prepare("UPDATE agent_credentials SET revoked_at = CURRENT_TIMESTAMP WHERE agent_id = ?").bind(agentId).run();
        } catch { /* pre-0013 */ }
        if (await hasClaimColumns(env)) {
          const released = await env.DB.prepare("UPDATE outcome_orders SET assigned_agent_id = NULL, assigned_agent_name = NULL, claimed_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE assigned_agent_id = ?").bind(agentId).run();
          releasedClaims = Number(released?.meta?.changes || 0);
        }
      } else {
        await env.DB.prepare("UPDATE mcp_agents SET revoked_at = NULL, revoke_reason = NULL, status = 'offline', updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(agentId).run();
        try {
          await env.DB.prepare("UPDATE agent_credentials SET revoked_at = NULL WHERE agent_id = ?").bind(agentId).run();
        } catch { /* pre-0013 */ }
      }
      const row = await env.DB.prepare("SELECT * FROM mcp_agents WHERE id = ?").bind(agentId).first();
      return json({ ok: true, disconnected: disconnect, releasedClaims, agent: shapeAgent(row) }, 200, cors);
    }

    if (path === "/api/outcomes/operator/queue" && request.method === "GET") {
      const auth = await authenticateOperator(request, env, controlRoomAdmin);
      if (!auth) return json({ ok: false, error: "Unauthorized. Send your per-agent credential or sign in to the Desk." }, 401, cors);
      const status = url.searchParams.get("status") || "";
      const scope = isTop(auth) ? "" :
        " AND payment_status IN ('Successful','Free') AND (assigned_agent_id IS NULL OR assigned_agent_id = '' OR assigned_agent_id = ?)";
      const scopeBind = isTop(auth) ? [] : [auth.agentId];
      const rows = status
        ? await env.DB.prepare(`SELECT * FROM outcome_orders WHERE status = ?${scope} ORDER BY created_at DESC LIMIT 200`).bind(status, ...scopeBind).all()
        : await env.DB.prepare(`SELECT * FROM outcome_orders WHERE 1 = 1${scope} ORDER BY created_at DESC LIMIT 200`).bind(...scopeBind).all();
      const entries = [];
      for (const row of rows.results || []) entries.push(shapeOrder(row, await proofFor(env, row.id), true, await batchesFor(env, row.id)));
      let presence = { connected: 0, total: 0, windowMinutes: 5, agents: [] }; try { presence = await agentsPresence(env); } catch { /* queue still loads */ }
      if (!isTop(auth)) presence = { ...presence, agents: presence.agents.filter((a) => a.id === auth.agentId) };
      return json({ ok: true, count: entries.length, entries, agents: presence }, 200, cors);
    }

    if (path === "/api/outcomes/operator/update" && request.method === "POST") {
      const auth = await authenticateOperator(request, env, controlRoomAdmin);
      if (!auth) return json({ ok: false, error: "Unauthorized. Send your per-agent credential or sign in to the Desk." }, 401, cors);
      const parsedUpdate = await readJsonBody(request, 65536);
      if (parsedUpdate.error) return json({ ok: false, error: "Update could not be read." }, 400, cors);
      const body = parsedUpdate.body;
      // Identity from the credential (M7). Desk session keeps human override.
      const identity = auth.kind === "agent" ? agentIdentity(request, body, null, auth) : null;
      if (identity && identity.role !== "top") {
        const row = await getOrder(env, body.id);
        if (row && row.assigned_agent_id && row.assigned_agent_id !== identity.id) {
          return json({ ok: false, error: "Order is claimed by another agent." }, 409, cors);
        }
      }
      const r = await applyOperatorUpdate(env, body.id, body, identity);
      if (identity) {
        await heartbeat(env, identity, "operator/update", {
          orderId: body.id, batchTitle: body.preparedBatch?.title || null, batchStatus: body.status || null,
          countBatch: Boolean(body.preparedBatch) && r.httpStatus === 200,
          countProof: Boolean(body.proof) && r.httpStatus === 200,
        });
      }
      return json(r.payload, r.httpStatus, cors);
    }

    return json({ ok: false, error: "Unknown outcomes route." }, 404, cors);
  } catch (err) {
    return json({ ok: false, error: "Something failed on our side. If you paid, payment is verified by webhook before work starts. Email bigvik.dev@gmail.com with your order id." }, 500, cors);
  }
}
