import { handleOutcomes, outcomesPaymentEvent } from './outcomes.js'
const json = (data, status = 200, extra = {}) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...extra } })
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64 = (value) => { const normalized = value.replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(normalized + '='.repeat((4 - normalized.length % 4) % 4)), (char) => char.charCodeAt(0)) }
const bytes = (value) => new TextEncoder().encode(value)
const sha256 = async (value) => b64(await crypto.subtle.digest('SHA-256', bytes(value)))
const hmac = async (value, secret) => b64(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', bytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), bytes(value)))
const hmacHex = async (value, secret) => Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', bytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), bytes(value))), (byte) => byte.toString(16).padStart(2, '0')).join('')
const equal = (a, b) => { if (!a || !b || a.length !== b.length) return false; let result = 0; for (let i = 0; i < a.length; i += 1) result |= a.charCodeAt(i) ^ b.charCodeAt(i); return result === 0 }
const id = () => crypto.randomUUID()
const cookieName = 'vco_desk_session'
const buildVersion = 'checkout-diagnostics-2'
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
  try { const data = JSON.parse(new TextDecoder().decode(unb64(payload))); return data.exp > Date.now() ? data : null } catch { return null }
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
  const requestedDays = Number(configuredValue(env.SESSION_MAX_AGE_DAYS) || 30)
  const days = Number.isFinite(requestedDays) ? Math.min(365, Math.max(1, requestedDays)) : 30
  return Math.round(days * 24 * 60 * 60)
}
async function verifyPassword(password, env) {
  try {
    const configuredPassword = configuredValue(env.ADMIN_PASSWORD)
    if (configuredPassword) return equal(password, configuredPassword)
    const parts = configuredValue(env.ADMIN_PASSWORD_HASH).split('$')
    if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false
    const [, iterations, salt, expected] = parts
    const count = Number(iterations)
    if (!Number.isInteger(count) || count < 10000 || !salt || !expected) return false
    const key = await crypto.subtle.importKey('raw', bytes(password), 'PBKDF2', false, ['deriveBits'])
    const actual = b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64(salt), iterations: count, hash: 'SHA-256' }, key, 256))
    return equal(actual, expected)
  } catch { return false }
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
async function checkout(request, env, origin) {
  const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-operator-key', Vary: 'Origin' }
  if (!env.DB || !env.BACHS_API_KEY) return json({ error: 'Payment provider is not configured' }, 503, cors)
  const body = await request.json().catch(() => null); const invoice = await getPublicInvoice(env, body?.token)
  if (!invoice || invoice.status === 'Draft' || invoice.status === 'Cancelled') return json({ error: 'Invoice is not payable' }, 400, cors)
  const amount = Number(invoice.total_minor) - Number(invoice.paid_minor); if (amount <= 0) return json({ error: 'Invoice is already paid' }, 400, cors)
  const reference = `vco_${id().replaceAll('-', '')}`
  const response = await fetch('https://api.bachs.io/v1/checkout-sessions', { method: 'POST', headers: { Authorization: `Bearer ${env.BACHS_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ pricing: { currency: invoice.currency, amount: moneyString(amount) }, customer: invoice.client_email ? { email: invoice.client_email, name: invoice.client_name } : undefined, reference, metadata: { invoice_id: invoice.id }, success_url: `${origin}/invoice/${encodeURIComponent(body.token)}?checkout_id={CHECKOUT_ID}`, cancel_url: `${origin}/invoice/${encodeURIComponent(body.token)}` }) })
  const result = await response.json().catch(() => ({})); const checkoutUrl = result.checkout_url || result.checkoutUrl; const checkoutId = result.checkout_id || result.checkoutId
  if (!response.ok || !checkoutUrl) {
    const providerMessage = result.error?.message || result.message || result.detail || `Provider returned HTTP ${response.status}`
    return json({ error: `Bachs checkout could not be created [${buildVersion}]: ${providerMessage}` }, 502, cors)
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
  const body = JSON.parse(raw); const event = body.data || {}; if (!env.DB || !body.id) return new Response('Accepted', { status: 200 })
  try { await env.DB.prepare('INSERT INTO payment_events (id, provider_event_id, event_type, payload_json, verified) VALUES (?, ?, ?, ?, 1)').bind(id(), body.id, body.type || 'unknown', JSON.stringify(body)).run() } catch { return new Response('Accepted', { status: 200 }) }
  await outcomesPaymentEvent(env, body, event)
  const payment = await env.DB.prepare('SELECT * FROM payments WHERE provider_reference = ? OR payment_reference = ?').bind(event.checkout_id || '', event.reference || '').first(); if (!payment) return new Response('Accepted', { status: 200 })
  if (body.type === 'collection.succeeded' && event.status === 'SUCCEEDED' && Number(event.amount) * 100 === Number(payment.amount_minor) && event.currency === payment.currency) await env.DB.prepare("UPDATE payments SET status = 'Successful', successful_at = CURRENT_TIMESTAMP WHERE id = ?").bind(payment.id).run()
  if (body.type === 'collection.failed') await env.DB.prepare("UPDATE payments SET status = 'Failed', failed_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'Pending'").bind(payment.id).run()
  return new Response('Accepted', { status: 200 })
}
async function listInvoices(env) {
  const rows = await env.DB.prepare("SELECT i.*, c.name AS client_name, c.email AS client_email, COALESCE((SELECT SUM(amount_minor) FROM payments p WHERE p.invoice_id = i.id AND p.status = 'Successful'), 0) AS paid_minor FROM invoices i JOIN clients c ON c.id = i.client_id ORDER BY i.created_at DESC").all()
  return Promise.all(rows.results.map(async (row) => {
    if (!row.public_token && row.status !== 'Draft' && row.status !== 'Cancelled') {
      const rawToken = id(); const tokenHash = await sha256(rawToken)
      await env.DB.prepare('UPDATE invoices SET public_token = ?, public_token_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').bind(rawToken, tokenHash, row.id).run()
      row = { ...row, public_token: rawToken }
    }
    return { ...row, items: (await env.DB.prepare('SELECT name, description, quantity, unit_price_minor, line_total_minor FROM invoice_items WHERE invoice_id = ? ORDER BY position').bind(row.id).all()).results }
  }))
}
async function createInvoice(request, env) {
  const body = await request.json().catch(() => null); if (!body?.client || !Array.isArray(body.items) || !body.items.length) return json({ error: 'Client and line items are required' }, 400)
  const invoiceId = id(); const clientId = id(); const rawToken = id(); const tokenHash = await sha256(rawToken); const currency = body.currency || 'NGN'; const items = body.items.map((item) => { const quantity = String(item.quantity || 1); const unit = minorUnits(item.unitPrice ?? item.unit_price_minor / 100); return { name: String(item.name || '').trim(), description: item.description || '', quantity, unit, line: Math.round(Number(quantity) * unit) } }).filter((item) => item.name && item.unit > 0)
  if (!items.length) return json({ error: 'At least one priced item is required' }, 400)
  const subtotal = items.reduce((sum, item) => sum + item.line, 0); const discount = minorUnits(body.discount || 0); const tax = minorUnits(body.tax || 0); const charges = minorUnits(body.charges || 0); const total = Math.max(0, subtotal - discount + tax + charges); const number = body.number || `VCO-${new Date(body.issueDate || Date.now()).getFullYear()}-${Date.now().toString().slice(-6)}`
  await env.DB.batch([
    env.DB.prepare('INSERT INTO clients (id, name, email) VALUES (?, ?, ?)').bind(clientId, body.client, body.email || null),
    env.DB.prepare('INSERT INTO invoices (id, invoice_number, client_id, public_token_hash, public_token, issue_date, due_date, currency, title, description, notes, subtotal_minor, discount_minor, tax_minor, charges_minor, total_minor, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(invoiceId, number, clientId, tokenHash, rawToken, body.issueDate, body.dueDate, currency, body.title || null, body.description || null, body.notes || null, subtotal, discount, tax, charges, total, body.status === 'Issued' ? 'Issued' : 'Draft'),
    ...items.map((item, index) => env.DB.prepare('INSERT INTO invoice_items (id, invoice_id, position, name, description, quantity, unit_price_minor, line_total_minor) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id(), invoiceId, index, item.name, item.description, item.quantity, item.unit, item.line)),
  ])
  return json({ id: invoiceId, number, token: rawToken, status: body.status === 'Issued' ? 'Issued' : 'Draft' })
}
async function publicLink(request, env, invoiceId) {
  const error = await adminOnly(request, env); if (error) return error
  const invoice = await env.DB.prepare('SELECT id, status, public_token FROM invoices WHERE id = ?').bind(invoiceId).first()
  if (!invoice || invoice.status === 'Draft' || invoice.status === 'Cancelled') return json({ error: 'Invoice is not available for public sharing' }, 400)
  if (invoice.public_token) return json({ token: invoice.public_token })
  const rawToken = id(); const tokenHash = await sha256(rawToken)
  await env.DB.prepare('UPDATE invoices SET public_token = ?, public_token_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').bind(rawToken, tokenHash, invoiceId).run()
  return json({ token: rawToken })
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url); const origin = env.FRONTEND_ORIGIN || '*'; const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-operator-key', Vary: 'Origin' }
    if (request.method === 'OPTIONS' && (url.pathname.startsWith('/api/') || url.pathname === '/mcp')) return new Response(null, { status: 204, headers: cors })
    if (url.pathname === '/api/health' && request.method === 'GET') { const response = { worker: 'ok', version: buildVersion, database: 'missing', bachs: env.BACHS_API_KEY ? 'configured' : 'missing' }; if (env.DB) { try { const result = await env.DB.prepare("SELECT count(*) AS count FROM sqlite_master WHERE type = 'table' AND name IN ('invoices','payments','payment_events')").first(); response.database = Number(result?.count || 0) === 3 ? 'connected' : 'incomplete' } catch { response.database = 'error' } } return json(response, response.database === 'connected' && response.bachs === 'configured' ? 200 : 503, cors) }
    if (url.pathname === '/api/auth/status' && request.method === 'GET') return json({ emailConfigured: Boolean(configuredValue(env.ADMIN_EMAIL)), configuredEmail: configuredValue(env.ADMIN_EMAIL).toLowerCase() || null, passwordConfigured: Boolean(configuredValue(env.ADMIN_PASSWORD)), passwordHashConfigured: passwordHashLooksValid(env), authMethod: configuredValue(env.ADMIN_PASSWORD) ? 'ADMIN_PASSWORD' : 'ADMIN_PASSWORD_HASH', sessionSecretConfigured: Boolean(configuredValue(env.SESSION_SECRET)), version: buildVersion }, 200, cors)
    if (url.pathname === '/api/auth/login' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}))
      const configuredEmail = configuredValue(env.ADMIN_EMAIL).toLowerCase()
      const submittedEmail = String(body.email || '').trim().toLowerCase()
      if (!configuredEmail || !configuredValue(env.SESSION_SECRET) || !adminPasswordConfigured(env)) return json({ error: 'Administrator authentication is not configured correctly' }, 503, cors)
      if (submittedEmail !== configuredEmail || !await verifyPassword(String(body.password ?? ''), env)) return json({ error: 'Invalid credentials' }, 401, cors)
      const maxAge = sessionLifetimeSeconds(env)
      const payload = b64(bytes(JSON.stringify({ email: configuredEmail, exp: Date.now() + maxAge * 1000 })))
      const signature = await hmac(payload, env.SESSION_SECRET)
      return json({ ok: true }, 200, { ...cors, 'Set-Cookie': `${cookieName}=${payload}.${signature}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=${maxAge}` })
    }
    if (url.pathname === '/api/auth/logout' && request.method === 'POST') return json({ ok: true }, 200, { ...cors, 'Set-Cookie': `${cookieName}=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0` })
    if (url.pathname === '/api/auth/me' && request.method === 'GET') return json({ authenticated: Boolean(await sessionFor(request, env)) }, 200, cors)
    if (url.pathname.startsWith('/api/public/invoices/') && request.method === 'GET') { const invoice = await getPublicInvoice(env, decodeURIComponent(url.pathname.split('/').pop() || '')); return invoice ? json(invoice, 200, cors) : json({ error: 'Invoice not found' }, 404, cors) }
    if (url.pathname === '/api/payments/checkout' && request.method === 'POST') return checkout(request, env, origin)
    if (url.pathname === '/api/webhooks/bachs' && request.method === 'POST') return bachsWebhook(request, env)
    if (url.pathname === '/api/invoices' && request.method === 'GET') { const error = await adminOnly(request, env); return error || json(await listInvoices(env), 200, cors) }
    if (url.pathname === '/api/invoices' && request.method === 'POST') { const error = await adminOnly(request, env); return error || createInvoice(request, env) }
    if (url.pathname.match(/^\/api\/invoices\/[^/]+\/public-link$/) && request.method === 'POST') return publicLink(request, env, url.pathname.split('/')[3])
    if (url.pathname.match(/^\/api\/invoices\/[^/]+\/issue$/) && request.method === 'POST') { const error = await adminOnly(request, env); if (error) return error; const invoiceId = url.pathname.split('/')[3]; await env.DB.prepare("UPDATE invoices SET status = 'Issued', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'Draft'").bind(invoiceId).run(); return json({ ok: true }, 200, cors) }
    if (url.pathname === '/mcp' || url.pathname.startsWith('/api/outcomes/') || url.pathname === '/api/agents') return handleOutcomes(request, env, url, cors, Boolean(await sessionFor(request, env)))
    if (url.pathname.startsWith('/api/')) { const error = await adminOnly(request, env); return error || json({ error: 'API route not found' }, 404, cors) }
    if (!env.ASSETS) return new Response('Static Assets binding is missing for this Worker environment.', { status: 503, headers: { 'Cache-Control': 'no-store' } })
    return env.ASSETS.fetch(request)
  },
}
