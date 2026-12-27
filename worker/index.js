import { handleOutcomes, outcomesPaymentEvent, checkRateLimit, readJsonBody, MCP_TOOL_NAMES } from './outcomes.js'
const json = (data, status = 200, extra = {}) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...extra } })
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://api.fontshare.com https://fonts.googleapis.com; font-src 'self' data: https://cdn.fontshare.com https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' https://vantor.ukovictor8.workers.dev; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
}
const withSecurityHeaders = (response) => {
  const headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}
// CORS allowlist: the configured frontend and this Worker's own origin.
// Never '*' with credentials.
function corsFor(request, env) {
  const url = new URL(request.url)
  const allowed = new Set([url.origin])
  if (env.FRONTEND_ORIGIN) allowed.add(env.FRONTEND_ORIGIN.replace(/\/$/, ''))
  const origin = request.headers.get('Origin') || ''
  const headers = {
    'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-operator-key, x-vantor-desk',
    Vary: 'Origin',
  }
  if (origin && allowed.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin
    headers['Access-Control-Allow-Credentials'] = 'true'
  }
  return { cors: headers, allowedOrigins: allowed }
}
// CSRF (H1): cookie-authenticated mutations need an allowlisted Origin
// and the custom desk header a cross-site form cannot set. Bearer-token
// API calls are not cookie-authenticated and skip this.
function csrfBlocked(request, allowedOrigins) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) return false
  const hasCookie = (request.headers.get('Cookie') || '').includes(`${cookieName}=`)
  if (!hasCookie) return false
  const origin = request.headers.get('Origin') || ''
  if (origin && !allowedOrigins.has(origin)) return true
  if (request.headers.get('x-vantor-desk') !== '1') return true
  const contentType = request.headers.get('Content-Type') || ''
  if (!contentType.includes('application/json')) return true
  return false
}
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64 = (value) => { const normalized = value.replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(normalized + '='.repeat((4 - normalized.length % 4) % 4)), (char) => char.charCodeAt(0)) }
const bytes = (value) => new TextEncoder().encode(value)
const sha256 = async (value) => b64(await crypto.subtle.digest('SHA-256', bytes(value)))
const hmac = async (value, secret) => b64(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', bytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), bytes(value)))
const hmacHex = async (value, secret) => Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', bytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), bytes(value))), (byte) => byte.toString(16).padStart(2, '0')).join('')
const equal = (a, b) => { if (!a || !b || a.length !== b.length) return false; let result = 0; for (let i = 0; i < a.length; i += 1) result |= a.charCodeAt(i) ^ b.charCodeAt(i); return result === 0 }
const id = () => crypto.randomUUID()
const cookieName = 'vco_desk_session'
const buildVersion = 'auth-login-fix-2026-12-27'
const configuredValue = (value) => {
  const text = String(value ?? '').trim()
  return text.length >= 2 && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) ? text.slice(1, -1).trim() : text
}
const moneyString = (minor) => (Number(minor) / 100).toFixed(2)
const minorUnits = (value) => { const text = String(value ?? '0').trim(); const [whole, fraction = ''] = text.split('.'); return (Number(whole || 0) * 100) + Number((fraction + '00').slice(0, 2)) }

async function sessionFor(request, env) {
  const raw = request.headers.get('Cookie')?.match(new RegExp(`${cookieName}=([^;]+)`))?.[1]
  if (!raw || !env.SESSION_SECRET) return null
  const [payload, signature] = raw.split('.')
  if (!payload || !equal(await hmac(payload, env.SESSION_SECRET), signature)) return null
  let data
  try { data = JSON.parse(new TextDecoder().decode(unb64(payload))) } catch { return null }
  if (!(data.exp > Date.now())) return null
  // M4: server-side session record; logout/revocation kills the cookie.
  // Pre-0013 cookies have no jti and are refused once the table exists.
  if (env.DB) {
    try {
      const row = data.jti
        ? await env.DB.prepare('SELECT revoked_at, expires_at FROM admin_sessions WHERE jti = ?').bind(data.jti).first()
        : null
      const table = await env.DB.prepare("SELECT count(*) AS count FROM sqlite_master WHERE type = 'table' AND name = 'admin_sessions'").first()
      if (Number(table?.count || 0) === 1) {
        if (!row || row.revoked_at || Date.parse(row.expires_at) <= Date.now()) return null
      }
    } catch { return null }
  }
  return data
}
async function adminOnly(request, env) { return (await sessionFor(request, env)) ? null : json({ error: 'Unauthorized' }, 401) }
function passwordHashLooksValid(env) {
  const parts = configuredValue(env.ADMIN_PASSWORD_HASH).split('$')
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false
  const iterations = Number(parts[1])
  return Number.isInteger(iterations) && iterations >= 10000 && Boolean(parts[2]) && Boolean(parts[3])
}
function adminPasswordConfigured(env) {
  return Boolean(configuredValue(env.ADMIN_PASSWORD)) || passwordHashLooksValid(env)
}
function sessionLifetimeSeconds(env) {
  const requestedDays = Number(configuredValue(env.SESSION_MAX_AGE_DAYS) || 7)
  const days = Number.isFinite(requestedDays) ? Math.min(30, Math.max(1, requestedDays)) : 7
  return Math.round(days * 24 * 60 * 60)
}
async function verifyPassword(password, env) {
  try {
    // Transitional: when both are configured, accept either. A stale hash
    // beside the live plaintext locked the admin out on 27 Dec 2026 when
    // hash-wins shipped. Remove ADMIN_PASSWORD once the hash is verified
    // against the current password, then this accepts the hash only.
    const parts = configuredValue(env.ADMIN_PASSWORD_HASH).split('$')
    if (parts.length === 4 && parts[0] === 'pbkdf2') {
      const [, iterations, salt, expected] = parts
      const count = Number(iterations)
      if (Number.isInteger(count) && count >= 10000 && salt && expected) {
        const key = await crypto.subtle.importKey('raw', bytes(password), 'PBKDF2', false, ['deriveBits'])
        const actual = b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64(salt), iterations: count, hash: 'SHA-256' }, key, 256))
        if (equal(actual, expected)) return true
      }
    }
    const configuredPassword = configuredValue(env.ADMIN_PASSWORD)
    return configuredPassword ? equal(password, configuredPassword) : false
  } catch { return false }
}
// Login throttle: 10 failures per IP+email in 15 minutes locks that pair
// for 15 minutes. State lives in login_throttle (migration 0008) keyed by
// SHA-256(IP|email), never raw values. If the table is missing (Worker
// deployed before the migration) an in-memory map for this isolate is
// used instead, so throttling degrades instead of locking the admin out.
const LOGIN_MAX_FAILURES = 10
const LOGIN_WINDOW_MS = 15 * 60 * 1000
const loginMemory = new Map()
async function loginThrottleKey(request, submittedEmail) {
  const ip = request.headers.get('cf-connecting-ip') || (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown'
  return sha256(`${ip}|${submittedEmail}`)
}
async function loginRetryAfterSeconds(env, keyHash) {
  const now = Date.now()
  try {
    if (env.DB) {
      const row = await env.DB.prepare('SELECT locked_until FROM login_throttle WHERE key_hash = ?').bind(keyHash).first()
      const lockedUntil = row?.locked_until ? Date.parse(row.locked_until) : 0
      return lockedUntil > now ? Math.ceil((lockedUntil - now) / 1000) : 0
    }
  } catch { /* table missing: fall through to memory */ }
  const entry = loginMemory.get(keyHash)
  return entry && entry.lockedUntil > now ? Math.ceil((entry.lockedUntil - now) / 1000) : 0
}
async function recordLoginFailure(env, keyHash) {
  const now = Date.now()
  try {
    if (env.DB) {
      const row = await env.DB.prepare('SELECT failures, window_started_at FROM login_throttle WHERE key_hash = ?').bind(keyHash).first()
      const windowStart = row?.window_started_at ? Date.parse(row.window_started_at) : 0
      const inWindow = windowStart && now - windowStart < LOGIN_WINDOW_MS
      const failures = (inWindow ? Number(row.failures || 0) : 0) + 1
      const started = new Date(inWindow ? windowStart : now).toISOString()
      const lockedUntil = failures >= LOGIN_MAX_FAILURES ? new Date(now + LOGIN_WINDOW_MS).toISOString() : null
      await env.DB.prepare(`INSERT INTO login_throttle (key_hash, failures, window_started_at, locked_until, updated_at)
        VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(key_hash) DO UPDATE SET failures = excluded.failures, window_started_at = excluded.window_started_at, locked_until = excluded.locked_until, updated_at = CURRENT_TIMESTAMP`)
        .bind(keyHash, failures, started, lockedUntil).run()
      return
    }
  } catch { /* table missing: fall through to memory */ }
  const entry = loginMemory.get(keyHash)
  const inWindow = entry && now - entry.windowStart < LOGIN_WINDOW_MS
  const failures = (inWindow ? entry.failures : 0) + 1
  loginMemory.set(keyHash, { failures, windowStart: inWindow ? entry.windowStart : now, lockedUntil: failures >= LOGIN_MAX_FAILURES ? now + LOGIN_WINDOW_MS : 0 })
}
async function clearLoginFailures(env, keyHash) {
  loginMemory.delete(keyHash)
  try { if (env.DB) await env.DB.prepare('DELETE FROM login_throttle WHERE key_hash = ?').bind(keyHash).run() } catch { /* missing table is fine */ }
}
async function getPublicInvoice(env, rawToken) {
  if (!env.DB || !rawToken) return null
  const hash = await sha256(rawToken)
  const invoice = await env.DB.prepare('SELECT i.*, c.name AS client_name, c.email AS client_email FROM invoices i JOIN clients c ON c.id = i.client_id WHERE i.public_token_hash = ?').bind(hash).first()
  if (!invoice) return null
  const items = await env.DB.prepare('SELECT name, description, quantity, unit_price_minor, line_total_minor FROM invoice_items WHERE invoice_id = ? ORDER BY position').bind(invoice.id).all()
  const paid = await env.DB.prepare("SELECT COALESCE(SUM(amount_minor), 0) AS paid FROM payments WHERE invoice_id = ? AND status = 'Successful'").bind(invoice.id).first()
  return { ...invoice, items: items.results, paid_minor: Number(paid?.paid || 0) }
}
// Public invoice response is a whitelist. Internal ids, the public token
// and its hash, client record fields and operator notes never leave here.
function shapePublicInvoice(invoice) {
  return {
    invoice_number: invoice.invoice_number, status: invoice.status,
    client_name: invoice.client_name,
    title: invoice.title, description: invoice.description,
    issue_date: invoice.issue_date, due_date: invoice.due_date, currency: invoice.currency,
    subtotal_minor: Number(invoice.subtotal_minor), discount_minor: Number(invoice.discount_minor),
    tax_minor: Number(invoice.tax_minor), charges_minor: Number(invoice.charges_minor),
    total_minor: Number(invoice.total_minor), paid_minor: Number(invoice.paid_minor || 0),
    created_at: invoice.created_at,
    items: (invoice.items || []).map((item) => ({
      name: item.name, description: item.description, quantity: item.quantity,
      unit_price_minor: Number(item.unit_price_minor), line_total_minor: Number(item.line_total_minor),
    })),
  }
}
async function checkout(request, env, origin, cors) {
  if (!env.DB || !env.BACHS_API_KEY) return json({ error: 'Payment provider is not configured' }, 503, cors)
  const ip = request.headers.get('cf-connecting-ip') || 'unknown'
  if (!(await checkRateLimit(env, 'invoice-checkout', ip, 20, 3600))) return json({ error: 'Too many checkout attempts. Wait a little and try again.' }, 429, { ...cors, 'Retry-After': '60' })
  const parsed = await readJsonBody(request, 16384)
  const body = parsed.error ? null : parsed.body
  const invoice = await getPublicInvoice(env, body?.token)
  if (!invoice || invoice.status === 'Draft' || invoice.status === 'Cancelled') return json({ error: 'Invoice is not payable' }, 400, cors)
  const amount = Number(invoice.total_minor) - Number(invoice.paid_minor); if (amount <= 0) return json({ error: 'Invoice is already paid' }, 400, cors)
  const reference = `vco_${id().replaceAll('-', '')}`
  const response = await fetch('https://api.bachs.io/v1/checkout-sessions', { method: 'POST', headers: { Authorization: `Bearer ${env.BACHS_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ pricing: { currency: invoice.currency, amount: moneyString(amount) }, customer: invoice.client_email ? { email: invoice.client_email, name: invoice.client_name } : undefined, reference, metadata: { invoice_id: invoice.id }, success_url: `${origin}/invoice/${encodeURIComponent(body.token)}?checkout_id={CHECKOUT_ID}`, cancel_url: `${origin}/invoice/${encodeURIComponent(body.token)}` }) })
  const result = await response.json().catch(() => ({})); const checkoutUrl = result.checkout_url || result.checkoutUrl; const checkoutId = result.checkout_id || result.checkoutId
  if (!response.ok || !checkoutUrl) {
    return json({ error: 'Checkout could not be created. Please try again, or contact us if it keeps failing.' }, 502, cors)
  }
  await env.DB.prepare('INSERT INTO payments (id, invoice_id, payment_reference, provider_reference, provider, amount_minor, currency, status, provider_metadata_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id(), invoice.id, reference, checkoutId || null, 'bachs', amount, invoice.currency, 'Pending', JSON.stringify(result)).run()
  return json({ checkout_url: checkoutUrl, checkout_id: checkoutId }, 200, cors)
}
async function validWebhook(request, raw, env) {
  if (!env.BACHS_WEBHOOK_SECRET) return false
  const header = request.headers.get('X-Bachs-Signature-V2') || ''; const legacySignature = request.headers.get('X-Bachs-Signature') || ''; const timestampHeader = request.headers.get('X-Bachs-Timestamp') || ''; const parts = Object.fromEntries(header.split(',').map((part) => part.trim().split('='))); const timestamp = parts.t || timestampHeader; const signatures = header ? header.split(',').map((part) => part.trim()).filter((part) => part.startsWith('v1=')).map((part) => part.slice(3)) : [legacySignature]
  if (!timestamp || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false
  const expected = await hmacHex(`${timestamp}.${raw}`, env.BACHS_WEBHOOK_SECRET); return signatures.some((signature) => equal(expected, signature))
}
async function bachsWebhook(request, env) {
  const raw = await request.text(); if (!await validWebhook(request, raw, env)) return new Response('Invalid signature', { status: 400 })
  let body; try { body = JSON.parse(raw) } catch { return new Response('Invalid payload', { status: 400 }) }
  const event = body.data || {}; if (!env.DB || !body.id) return new Response('Accepted', { status: 200 })
  // Process first, record after. Every state change below is conditional
  // and idempotent, so a Bachs retry after a 500 safely replays. The old
  // order (record, swallow insert errors) could silently lose a payment.
  try {
    await outcomesPaymentEvent(env, body, event)
    const payment = await env.DB.prepare('SELECT * FROM payments WHERE provider_reference = ? OR payment_reference = ?').bind(event.checkout_id || '', event.reference || '').first()
    if (payment) {
      if (body.type === 'collection.succeeded' && event.status === 'SUCCEEDED' && Math.round(Number(event.amount) * 100) === Number(payment.amount_minor) && event.currency === payment.currency) await env.DB.prepare("UPDATE payments SET status = 'Successful', successful_at = CURRENT_TIMESTAMP WHERE id = ?").bind(payment.id).run()
      if (body.type === 'collection.failed') await env.DB.prepare("UPDATE payments SET status = 'Failed', failed_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'Pending'").bind(payment.id).run()
    }
    await env.DB.prepare('INSERT OR IGNORE INTO payment_events (id, provider_event_id, event_type, payload_json, verified) VALUES (?, ?, ?, ?, 1)').bind(id(), body.id, body.type || 'unknown', JSON.stringify(body)).run()
  } catch {
    return new Response('Processing failed; please retry', { status: 500 })
  }
  return new Response('Accepted', { status: 200 })
}
async function listInvoices(env) {
  const rows = await env.DB.prepare("SELECT i.*, c.name AS client_name, c.email AS client_email, COALESCE((SELECT SUM(amount_minor) FROM payments p WHERE p.invoice_id = i.id AND p.status = 'Successful'), 0) AS paid_minor FROM invoices i JOIN clients c ON c.id = i.client_id ORDER BY i.created_at DESC").all()
  return Promise.all(rows.results.map(async (row) => {
    // M1: token plaintext and hash never leave in the admin list. The Desk
    // copies a link through public-link, which rotates and returns it once.
    const { public_token, public_token_hash, ...safe } = row
    return { ...safe, items: (await env.DB.prepare('SELECT name, description, quantity, unit_price_minor, line_total_minor FROM invoice_items WHERE invoice_id = ? ORDER BY position').bind(row.id).all()).results }
  }))
}
async function createInvoice(request, env) {
  const body = await request.json().catch(() => null); if (!body?.client || !Array.isArray(body.items) || !body.items.length) return json({ error: 'Client and line items are required' }, 400)
  const invoiceId = id(); const clientId = id(); const rawToken = id(); const tokenHash = await sha256(rawToken); const currency = body.currency || 'NGN'; const items = body.items.map((item) => { const quantity = String(item.quantity || 1); const unit = minorUnits(item.unitPrice ?? item.unit_price_minor / 100); return { name: String(item.name || '').trim(), description: item.description || '', quantity, unit, line: Math.round(Number(quantity) * unit) } }).filter((item) => item.name && item.unit > 0)
  if (!items.length) return json({ error: 'At least one priced item is required' }, 400)
  const subtotal = items.reduce((sum, item) => sum + item.line, 0); const discount = minorUnits(body.discount || 0); const tax = minorUnits(body.tax || 0); const charges = minorUnits(body.charges || 0); const total = Math.max(0, subtotal - discount + tax + charges); const number = body.number || `VCO-${new Date(body.issueDate || Date.now()).getFullYear()}-${Date.now().toString().slice(-6)}`
  await env.DB.batch([
    env.DB.prepare('INSERT INTO clients (id, name, email) VALUES (?, ?, ?)').bind(clientId, body.client, body.email || null),
    env.DB.prepare('INSERT INTO invoices (id, invoice_number, client_id, public_token_hash, public_token, issue_date, due_date, currency, title, description, notes, subtotal_minor, discount_minor, tax_minor, charges_minor, total_minor, status) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(invoiceId, number, clientId, tokenHash, body.issueDate || new Date().toISOString().slice(0, 10), body.dueDate || new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10), currency, body.title || null, body.description || null, body.notes || null, subtotal, discount, tax, charges, total, body.status === 'Issued' ? 'Issued' : 'Draft'),
    ...items.map((item, index) => env.DB.prepare('INSERT INTO invoice_items (id, invoice_id, position, name, description, quantity, unit_price_minor, line_total_minor) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id(), invoiceId, index, item.name, item.description, item.quantity, item.unit, item.line)),
  ])
  return json({ id: invoiceId, number, token: rawToken, status: body.status === 'Issued' ? 'Issued' : 'Draft' })
}
async function publicLink(request, env, invoiceId) {
  const error = await adminOnly(request, env); if (error) return error
  const invoice = await env.DB.prepare('SELECT id, status FROM invoices WHERE id = ?').bind(invoiceId).first()
  if (!invoice || invoice.status === 'Draft' || invoice.status === 'Cancelled') return json({ error: 'Invoice is not available for public sharing' }, 400)
  // Hash-only storage (M1): copying a link rotates it. Any previously
  // copied link stops working; send the buyer the fresh one.
  const rawToken = id(); const tokenHash = await sha256(rawToken)
  await env.DB.prepare('UPDATE invoices SET public_token = NULL, public_token_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').bind(tokenHash, invoiceId).run()
  return json({ token: rawToken, rotated: true })
}

function shapeSettings(row) {
  return {
    businessName: row?.business_name || 'VANTORCO', businessEmail: row?.email || '',
    businessAddress: row?.address || '', invoicePrefix: row?.invoice_prefix || 'VCO',
    defaultCurrency: row?.default_currency || 'NGN', paymentTerms: row?.payment_terms || '14 days',
    defaultNotes: row?.default_notes || '',
  }
}
async function getSettings(request, env, cors) {
  const error = await adminOnly(request, env); if (error) return error
  if (!env.DB) return json({ error: 'Database binding is missing.' }, 503, cors)
  const row = await env.DB.prepare('SELECT * FROM business_settings WHERE id = 1').first()
  return json({ ok: true, settings: shapeSettings(row) }, 200, cors)
}
async function saveSettings(request, env, cors) {
  const error = await adminOnly(request, env); if (error) return error
  if (!env.DB) return json({ error: 'Database binding is missing.' }, 503, cors)
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return json({ error: 'Settings payload is required.' }, 400, cors)
  const settings = {
    businessName: String(body.businessName || '').trim().slice(0, 120),
    businessEmail: String(body.businessEmail || '').trim().toLowerCase().slice(0, 200),
    businessAddress: String(body.businessAddress || '').trim().slice(0, 500),
    invoicePrefix: String(body.invoicePrefix || '').trim().toUpperCase(),
    defaultCurrency: String(body.defaultCurrency || '').trim().toUpperCase(),
    paymentTerms: String(body.paymentTerms || '').trim().slice(0, 60) || '14 days',
    defaultNotes: String(body.defaultNotes || '').trim().slice(0, 500),
  }
  if (!settings.businessName) return json({ error: 'Business name is required.' }, 400, cors)
  if (settings.businessEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(settings.businessEmail)) return json({ error: 'Business email does not look valid.' }, 400, cors)
  if (!/^[A-Z0-9-]{1,12}$/.test(settings.invoicePrefix)) return json({ error: 'Invoice prefix must be 1 to 12 letters, numbers or hyphens.' }, 400, cors)
  if (!/^[A-Z]{3}$/.test(settings.defaultCurrency)) return json({ error: 'Default currency must be a 3 letter code.' }, 400, cors)
  await env.DB.prepare(`INSERT INTO business_settings (id, business_name, email, address, invoice_prefix, default_currency, payment_terms, default_notes, updated_at)
    VALUES (1, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(id) DO UPDATE SET business_name = excluded.business_name, email = excluded.email, address = excluded.address,
      invoice_prefix = excluded.invoice_prefix, default_currency = excluded.default_currency,
      payment_terms = excluded.payment_terms, default_notes = excluded.default_notes, updated_at = CURRENT_TIMESTAMP`)
    .bind(settings.businessName, settings.businessEmail || null, settings.businessAddress || null, settings.invoicePrefix, settings.defaultCurrency, settings.paymentTerms, settings.defaultNotes || null).run()
  return json({ ok: true, settings }, 200, cors)
}

async function mcpConnection(request, env, cors) {
  const error = await adminOnly(request, env); if (error) return error
  // No secret here any more (C1). Each agent gets its own scoped credential
  // from POST /api/agents/credentials; the pack is returned once at issue.
  const url = `${new URL(request.url).origin}/mcp`
  return json({
    ok: true, url, tools: MCP_TOOL_NAMES,
    note: 'Issue a per-agent credential below. The connection pack with its token is shown once; disconnecting the agent revokes it everywhere.',
  }, 200, cors)
}

export default {
  async fetch(request, env) {
    return withSecurityHeaders(await handleRequest(request, env))
  },
}

async function handleRequest(request, env) {
    const url = new URL(request.url)
    const origin = (env.FRONTEND_ORIGIN || url.origin).replace(/\/$/, '')
    const { cors, allowedOrigins } = corsFor(request, env)
    if (request.method === 'OPTIONS' && (url.pathname.startsWith('/api/') || url.pathname === '/mcp')) return new Response(null, { status: 204, headers: cors })
    // H1 CSRF: cookie-authenticated mutations from a foreign origin or
    // without the desk header never reach a handler.
    if (csrfBlocked(request, allowedOrigins)) return json({ error: 'Cross-site request blocked.' }, 403, cors)
    // Buyer browser posts: an Origin header, when present, must be ours.
    if (request.method === 'POST' && ['/api/outcomes/checkout', '/api/outcomes/checkout/resume', '/api/outcomes/promo/validate', '/api/outcomes/approve', '/api/payments/checkout', '/api/auth/login'].includes(url.pathname)) {
      const requestOrigin = request.headers.get('Origin') || ''
      if (requestOrigin && !allowedOrigins.has(requestOrigin)) return json({ error: 'Cross-site request blocked.' }, 403, cors)
    }
    if (url.pathname === '/api/health' && request.method === 'GET') { const detail = { worker: 'ok', version: buildVersion, database: 'missing', bachs: env.BACHS_API_KEY ? 'configured' : 'missing' }; if (env.DB) { try { const result = await env.DB.prepare("SELECT count(*) AS count FROM sqlite_master WHERE type = 'table' AND name IN ('invoices','payments','payment_events')").first(); detail.database = Number(result?.count || 0) === 3 ? 'connected' : 'incomplete' } catch { detail.database = 'error' } } const healthy = detail.database === 'connected' && detail.bachs === 'configured'; const isAdmin = Boolean(await sessionFor(request, env)); return json(isAdmin ? { ok: healthy, ...detail } : { ok: healthy, version: buildVersion }, healthy ? 200 : 503, cors) }
    if (url.pathname === '/api/auth/status' && request.method === 'GET') return json({ ok: true, configured: Boolean(configuredValue(env.ADMIN_EMAIL) && configuredValue(env.SESSION_SECRET) && adminPasswordConfigured(env)) }, 200, cors)
    if (url.pathname === '/api/auth/login' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}))
      const configuredEmail = configuredValue(env.ADMIN_EMAIL).toLowerCase()
      const submittedEmail = String(body.email || '').trim().toLowerCase()
      if (!configuredEmail || !configuredValue(env.SESSION_SECRET) || !adminPasswordConfigured(env)) return json({ error: 'Administrator authentication is not configured correctly' }, 503, cors)
      const throttleKey = await loginThrottleKey(request, submittedEmail)
      const retryAfter = await loginRetryAfterSeconds(env, throttleKey)
      if (retryAfter > 0) return json({ error: 'Too many failed sign-in attempts. Try again later.' }, 429, { ...cors, 'Retry-After': String(retryAfter) })
      const loginIp = request.headers.get('cf-connecting-ip') || 'unknown'
      if (!(await checkRateLimit(env, 'login-ip', loginIp, 30, 900))) return json({ error: 'Too many sign-in attempts. Try again later.' }, 429, { ...cors, 'Retry-After': '900' })
      const emailMatches = equal(submittedEmail, configuredEmail)
      const passwordMatches = await verifyPassword(String(body.password ?? ''), env)
      if (!emailMatches || !passwordMatches) { await recordLoginFailure(env, throttleKey); return json({ error: 'Invalid credentials' }, 401, cors) }
      await clearLoginFailures(env, throttleKey)
      const maxAge = sessionLifetimeSeconds(env)
      const jti = id()
      const expiresAt = new Date(Date.now() + maxAge * 1000).toISOString()
      try {
        if (env.DB) await env.DB.prepare('INSERT INTO admin_sessions (jti, expires_at) VALUES (?, ?)').bind(jti, expiresAt).run()
      } catch { /* pre-0013: stateless until migration lands */ }
      const payload = b64(bytes(JSON.stringify({ sub: 'admin', jti, exp: Date.now() + maxAge * 1000 })))
      const signature = await hmac(payload, env.SESSION_SECRET)
      return json({ ok: true }, 200, { ...cors, 'Set-Cookie': `${cookieName}=${payload}.${signature}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=${maxAge}` })
    }
    if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
      const session = await sessionFor(request, env)
      try {
        if (env.DB && session?.jti) await env.DB.prepare('UPDATE admin_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE jti = ?').bind(session.jti).run()
      } catch { /* pre-0013 */ }
      return json({ ok: true }, 200, { ...cors, 'Set-Cookie': `${cookieName}=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0` })
    }
    if (url.pathname === '/api/auth/me' && request.method === 'GET') return json({ authenticated: Boolean(await sessionFor(request, env)) }, 200, cors)
    if (url.pathname.startsWith('/api/public/invoices/') && request.method === 'GET') {
      const ip = request.headers.get('cf-connecting-ip') || 'unknown'
      if (!(await checkRateLimit(env, 'public-invoice', ip, 60, 3600))) return json({ error: 'Too many requests. Wait a little and try again.' }, 429, { ...cors, 'Retry-After': '60' })
      const invoice = await getPublicInvoice(env, decodeURIComponent(url.pathname.split('/').pop() || ''))
      return invoice && invoice.status !== 'Draft' && invoice.status !== 'Cancelled' ? json(shapePublicInvoice(invoice), 200, cors) : json({ error: 'Invoice not found' }, 404, cors)
    }
    if (url.pathname === '/api/payments/checkout' && request.method === 'POST') return checkout(request, env, origin, cors)
    if (url.pathname === '/api/webhooks/bachs' && request.method === 'POST') return bachsWebhook(request, env)
    if (url.pathname === '/api/mcp-connection' && request.method === 'GET') return mcpConnection(request, env, cors)
    if (url.pathname === '/api/settings' && request.method === 'GET') return getSettings(request, env, cors)
    if (url.pathname === '/api/settings' && request.method === 'PUT') return saveSettings(request, env, cors)
    if (url.pathname === '/api/invoices' && request.method === 'GET') { const error = await adminOnly(request, env); return error || json(await listInvoices(env), 200, cors) }
    if (url.pathname === '/api/invoices' && request.method === 'POST') { const error = await adminOnly(request, env); return error || createInvoice(request, env) }
    if (url.pathname.match(/^\/api\/invoices\/[^/]+\/public-link$/) && request.method === 'POST') return publicLink(request, env, url.pathname.split('/')[3])
    if (url.pathname.match(/^\/api\/invoices\/[^/]+\/issue$/) && request.method === 'POST') { const error = await adminOnly(request, env); if (error) return error; const invoiceId = url.pathname.split('/')[3]; await env.DB.prepare("UPDATE invoices SET status = 'Issued', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'Draft'").bind(invoiceId).run(); return json({ ok: true }, 200, cors) }
    if (url.pathname === '/mcp' || url.pathname.startsWith('/api/outcomes/') || url.pathname.startsWith('/api/agents') || url.pathname === '/api/approvals') return handleOutcomes(request, env, url, cors, Boolean(await sessionFor(request, env)))
    if (url.pathname.startsWith('/api/')) { const error = await adminOnly(request, env); return error || json({ error: 'API route not found' }, 404, cors) }
    if (!env.ASSETS) return new Response('Static Assets binding is missing for this Worker environment.', { status: 503, headers: { 'Cache-Control': 'no-store' } })
    return env.ASSETS.fetch(request)
}
