import { Component, useEffect, useMemo, useState, type ErrorInfo, type FormEvent, type ReactNode } from 'react'
import './desk.css'
import './control-room.css'
import { Mark } from './logo'

type InvoiceStatus = 'Draft' | 'Issued' | 'Partially Paid' | 'Paid' | 'Overdue' | 'Cancelled'
type LineItem = { name: string; description: string; quantity: number; unitPrice: number }
type Invoice = {
  id: string; number: string; client: string; email: string; title: string; description: string
  issueDate: string; dueDate: string; currency: string; items: LineItem[]; discount: number; tax: number
  charges: number; paid: number; status: InvoiceStatus; token: string; createdAt: string
}
type DeskView = 'overview' | 'invoices' | 'outcomes' | 'agents' | 'catalog' | 'settings'
type Agent = { id: string; name: string; version?: string; status: string; presence?: 'connected' | 'idle' | 'offline' | 'unknown'; connected?: boolean; secondsAgo?: number | null; currentAction?: string; lastMethod?: string; lastError?: string; lastSeenAt: string; firstSeenAt: string; currentOrderId?: string | null; currentBatchTitle?: string | null; currentBatchStatus?: string | null; batchesPrepared?: number; proofsUploaded?: number; calls?: number; tokensSpent?: number; inputTokens?: number; outputTokens?: number; tokensReportedAt?: string | null; revokedAt?: string | null; revokeReason?: string | null; role?: 'worker' | 'top' }
type PreparedBatch = { title?: string; summary?: string; count?: number | null }
type ProofItem = { title: string; detail?: string; link?: string; uploadedAt?: string }
type BatchRecord = { id: string; seq: number; title: string; summary?: string; count?: number | null; status: string; agentName?: string; preparedAt?: string; proofAt?: string | null }
type OutcomeEntry = { id: string; offerName: string; business: string; name: string; email: string; status: string; statusLabel: string; pilotDisplay: string; depositDisplay: string; createdAt: string; updatedAt?: string; operatorNote?: string; preparedBatch?: PreparedBatch | null; proof?: ProofItem[]; batches?: BatchRecord[]; currentBatch?: BatchRecord | null; assignment?: { agentName: string; claimedAt?: string | null } | null }
type CatalogOffer = { slug: string; rank: number; name: string; outcome: string; pain?: string; scope?: string; pilotNgn: number; depositNgn: number; pilotUsd: number; active: boolean; bundle?: boolean; subNote?: string }

const STORAGE_KEY = 'vantor-desk-invoices-v1'
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')
let activePublicToken = ''
const alert = (message: string) => {
  if (message === 'Payment provider configuration is required before checkout can be enabled.') return void startBachsCheckout(activePublicToken)
  window.alert(message)
}
const today = new Date().toISOString().slice(0, 10)
const money = (value: number, currency = 'NGN') => { try { return new Intl.NumberFormat('en-NG', { style: 'currency', currency: /^[A-Z]{3}$/.test(currency) ? currency : 'NGN', maximumFractionDigits: 2 }).format(Number.isFinite(value) ? value : 0) } catch { return `NGN ${Number(value || 0).toFixed(2)}` } }
const dateLabel = (value: string) => { const date = new Date(`${value || ''}T12:00:00`); return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).format(date) }
const totalOf = (invoice: Pick<Invoice, 'items' | 'discount' | 'tax' | 'charges'>) => invoice.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0) - invoice.discount + invoice.tax + invoice.charges
const token = () => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  if (globalThis.crypto?.getRandomValues) {
    const bytes = new Uint8Array(24)
    globalThis.crypto.getRandomValues(bytes)
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  }
  throw new Error('Secure randomness is unavailable in this browser.')
}
const readInvoices = (): Invoice[] => [] // legacy local invoices retired: public invoices load from the API only
const fromApiInvoice = (row: any): Invoice => ({ id: row.id, number: row.invoice_number || row.number, client: row.client_name || row.client || '', email: row.client_email || row.email || '', title: row.title || '', description: row.description || '', issueDate: row.issue_date || row.issueDate, dueDate: row.due_date || row.dueDate, currency: row.currency || 'NGN', items: (row.items || []).map((item: any) => ({ name: item.name, description: item.description || '', quantity: Number(item.quantity), unitPrice: Number(item.unit_price_minor || 0) / 100 })), discount: Number(row.discount_minor || 0) / 100, tax: Number(row.tax_minor || 0) / 100, charges: Number(row.charges_minor || 0) / 100, paid: Number(row.paid_minor || 0) / 100, status: row.status, token: row.token || row.public_token || '', createdAt: row.created_at || new Date().toISOString() })
async function deskApi(path: string, options?: RequestInit) { const response = await fetch(`${API_BASE_URL}${path}`, { ...options, credentials: 'include', headers: { 'Content-Type': 'application/json', 'x-vantor-desk': '1', ...(options?.headers || {}) } }); const payload = await response.json().catch(() => ({})); if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`); return payload }

function statusFor(invoice: Invoice): InvoiceStatus {
  const total = totalOf(invoice)
  if (invoice.status === 'Draft' || invoice.status === 'Cancelled') return invoice.status
  if (invoice.paid >= total) return 'Paid'
  if (invoice.paid > 0) return 'Partially Paid'
  if (invoice.dueDate < today) return 'Overdue'
  return 'Issued'
}

const Icon = ({ name }: { name: 'grid' | 'receipt' | 'settings' | 'queue' | 'network' | 'catalog' }) => <svg className="nav-icon-svg" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{name === 'grid' && <><rect x="3" y="3" width="5" height="5" /><rect x="12" y="3" width="5" height="5" /><rect x="3" y="12" width="5" height="5" /><rect x="12" y="12" width="5" height="5" /></>}{name === 'receipt' && <><path d="M5 3h10v14l-2-1.5L10 17l-3-1.5L5 17V3Z" /><path d="M8 7h4M8 10h4" /></>}{name === 'settings' && <><circle cx="10" cy="10" r="3" /><path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M15.7 4.3l-1.4 1.4M5.7 14.3l-1.4 1.4" /></>}{name === 'queue' && <><path d="M4 5h12M4 10h8M4 15h5" /><path d="m14 13 3 3-3 3" /></>}{name === 'network' && <><circle cx="10" cy="4" r="2" /><circle cx="4" cy="15" r="2" /><circle cx="16" cy="15" r="2" /><path d="m8.8 5.7-3.6 7.5M11.2 5.7l3.6 7.5M6 15h8" /></>}{name === 'catalog' && <><path d="M4 5h12M4 10h12M4 15h8" /><path d="M15 13v4M13 15h4" /></>}</svg>

export function DeskRouter() {
  const path = window.location.pathname
  if (path.startsWith('/invoice/')) {
    let invoiceToken = ''
    try { invoiceToken = decodeURIComponent(path.split('/').pop() || '') } catch { invoiceToken = '' }
    activePublicToken = invoiceToken
    return <PublicInvoice tokenValue={invoiceToken} />
  }
  return <DeskErrorBoundary><DeskApp /></DeskErrorBoundary>
}

class DeskErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('VantorCo Desk render error', error, info) }
  render() {
    if (this.state.error) return <div className="desk-error-screen"><h1>Desk could not load</h1><p>{this.state.error.message || 'An unexpected dashboard error occurred.'}</p><button className="desk-primary" onClick={() => window.location.reload()}>Reload Desk</button></div>
    return this.props.children
  }
}

function LoginScreen({ onLogin }: { onLogin: () => void }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false)
  const submit = async (event: FormEvent) => { event.preventDefault(); setBusy(true); setError(''); try { await deskApi('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }); onLogin() } catch (err) { setError(err instanceof Error ? err.message : 'Login failed') } finally { setBusy(false) } }
  return <div className="desk-login"><div className="desk-login-card"><a className="desk-brand" href="/"><Mark /><span>VantorCo <small>Desk</small></span></a><h1>Sign in</h1><p>Approve batches, watch agents, and check proof as work moves.</p><form onSubmit={submit}><label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoFocus autoComplete="email" /></label><label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required autoComplete="current-password" /></label>{error && <p className="form-error" role="alert">{error}</p>}<button className="desk-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></form></div></div>
}

function DeskApp() {
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [authenticated, setAuthenticated] = useState<boolean | null>(null)
  const [view, setView] = useState<DeskView>('overview')
  const [showCreate, setShowCreate] = useState(false)
  const [notice, setNotice] = useState('')
  const [loadError, setLoadError] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'All' | InvoiceStatus>('All')
  const [agents, setAgents] = useState<Agent[]>([])
  const [outcomes, setOutcomes] = useState<OutcomeEntry[]>([])
  const [controlRoomError, setControlRoomError] = useState('')
  const [catalog, setCatalog] = useState<CatalogOffer[]>([])
  const loadInvoices = () => deskApi('/api/invoices').then((rows) => { if (!Array.isArray(rows)) throw new Error('The Worker returned an invalid invoice response.') ; setInvoices(rows.map(fromApiInvoice)); setLoadError('') }).catch((error: Error) => setLoadError(error.message || 'Invoices could not be loaded.'))
  const loadControlRoom = async () => {
    setControlRoomError('')
    const results = await Promise.allSettled([deskApi('/api/agents'), deskApi('/api/outcomes/operator/queue')])
    const agentResult = results[0]
    const outcomeResult = results[1]
    if (agentResult.status === 'fulfilled') setAgents(Array.isArray(agentResult.value.agents) ? agentResult.value.agents : [])
    else { setAgents([]); setControlRoomError(agentResult.reason instanceof Error ? agentResult.reason.message : 'The agent registry could not be loaded.') }
    if (outcomeResult.status === 'fulfilled') setOutcomes(Array.isArray(outcomeResult.value.entries) ? outcomeResult.value.entries : [])
    else { setOutcomes([]); setControlRoomError(outcomeResult.reason instanceof Error ? outcomeResult.reason.message : 'The outcomes queue could not be loaded.') }
  }
  const loadCatalog = async () => { try { const payload = await deskApi('/api/outcomes/catalog'); setCatalog(Array.isArray(payload.offers) ? payload.offers : []) } catch (error) { setControlRoomError(error instanceof Error ? error.message : 'The catalog could not be loaded.') } }
  useEffect(() => { if (!authenticated) return; const timer = window.setInterval(() => { void loadControlRoom() }, 15000); return () => window.clearInterval(timer) }, [authenticated])
  useEffect(() => { deskApi('/api/auth/me').then((result) => { setAuthenticated(Boolean(result.authenticated)); if (result.authenticated) { loadInvoices(); void loadControlRoom(); void loadCatalog() } }).catch(() => setAuthenticated(false)) }, [])
  const totals = useMemo(() => invoices.reduce((acc, invoice) => { const total = totalOf(invoice); const status = statusFor(invoice); acc.value += total; acc.received += invoice.paid; if (status === 'Paid') acc.paid += 1; if (status === 'Overdue') acc.overdue += 1; return acc }, { value: 0, received: 0, paid: 0, overdue: 0 }), [invoices])
  if (authenticated === null) return <div className="desk-loading">Checking secure workspace…</div>
  if (!authenticated) return <LoginScreen onLogin={() => { setAuthenticated(true); loadInvoices(); void loadControlRoom(); void loadCatalog() }} />
  const save = (next: Invoice[]) => setInvoices(next)
  const persistInvoice = async (invoice: Invoice) => { const saved = await deskApi('/api/invoices', { method: 'POST', body: JSON.stringify(invoice) }); const rows = await deskApi('/api/invoices'); setInvoices(rows.map((row: any) => { const next = fromApiInvoice(row); return next.id === saved.id ? { ...next, token: saved.token } : next })); setNotice(saved.status === 'Issued' ? 'Invoice issued and ready to share' : 'Draft invoice saved'); window.setTimeout(() => setNotice(''), 2600) }
  const visible = invoices.filter((invoice) => {
    const matchesQuery = `${invoice.number} ${invoice.client} ${invoice.title}`.toLowerCase().includes(query.toLowerCase())
    return matchesQuery && (filter === 'All' || statusFor(invoice) === filter)
  })
  const issue = async (invoice: Invoice) => { await deskApi(`/api/invoices/${invoice.id}/issue`, { method: 'POST' }); const rows = await deskApi('/api/invoices'); setInvoices(rows.map(fromApiInvoice)); setNotice('Invoice issued and ready to share'); window.setTimeout(() => setNotice(''), 2400) }
  const updateOutcome = async (id: string, payload: Record<string, unknown>) => { try { await deskApi('/api/outcomes/operator/update', { method: 'POST', body: JSON.stringify({ id, ...payload }) }); setNotice('Outcome updated'); await loadControlRoom() } catch (error) { setNotice(error instanceof Error ? error.message : 'Outcome could not be updated') } window.setTimeout(() => setNotice(''), 2600) }
  const ensureToken = async (invoice: Invoice) => { if (invoice.token) return invoice.token; const result = await deskApi(`/api/invoices/${invoice.id}/public-link`, { method: 'POST' }); setInvoices((current) => current.map((item) => item.id === invoice.id ? { ...item, token: result.token } : item)); return result.token }
  const copyLink = async (invoice: Invoice) => { try { if (!navigator.clipboard) throw new Error('Clipboard unavailable'); const invoiceToken = await ensureToken(invoice); await navigator.clipboard.writeText(`${window.location.origin}/invoice/${invoiceToken}`); setNotice('Fresh public invoice link copied. Any older copied link for this invoice no longer works.') } catch { setNotice('Copy failed — use the View link to copy it manually') } window.setTimeout(() => setNotice(''), 2400) }
  const openInvoice = async (invoice: Invoice) => { try { const invoiceToken = await ensureToken(invoice); window.location.href = `/invoice/${invoiceToken}` } catch { setNotice('Invoice link could not be generated') } }
  const viewTitle = view === 'overview' ? 'Overview' : view === 'invoices' ? 'Invoices' : view === 'outcomes' ? 'Outcome queue' : view === 'agents' ? 'Agents' : view === 'catalog' ? 'Catalog' : 'Settings'
  const liveAgents = agents.filter((agent) => agent.presence === 'connected' || agent.connected).length
  return <div className="desk-shell">
    <aside className="desk-sidebar">
      <a className="desk-brand" href="/"><Mark /><span>VantorCo <small>Desk</small></span></a>
      <nav className="desk-nav" aria-label="Desk navigation">
        <button className={view === 'overview' ? 'active' : ''} onClick={() => setView('overview')}><span><Icon name="grid" /></span>Overview</button>
        <button className={view === 'outcomes' ? 'active' : ''} onClick={() => setView('outcomes')}><span><Icon name="queue" /></span>Outcome queue <b>{outcomes.length}</b></button>
        <button className={view === 'agents' ? 'active' : ''} onClick={() => setView('agents')}><span><Icon name="network" /></span>Agents <b>{liveAgents}/{agents.length}</b></button>
        <button className={view === 'invoices' ? 'active' : ''} onClick={() => setView('invoices')}><span><Icon name="receipt" /></span>Invoices <b>{invoices.length}</b></button>
        <button className={view === 'catalog' ? 'active' : ''} onClick={() => setView('catalog')}><span><Icon name="catalog" /></span>Catalog <b>{catalog.length}</b></button>
        <button className={view === 'settings' ? 'active' : ''} onClick={() => setView('settings')}><span><Icon name="settings" /></span>Settings</button>
      </nav>
      <div className="desk-side-bottom"><div className="desk-admin"><span>VK</span><div><strong>Vantor Admin</strong><small>Administrator</small></div></div><a href="/">Back to website</a></div>
    </aside>
    <main className="desk-main">
      <header className="desk-header"><div><h1>{viewTitle}</h1></div><div className="desk-header-actions">{agents.length > 0 && <span className="desk-live"><i className={liveAgents ? 'live' : ''} />{liveAgents} of {agents.length} agents connected</span>}{(view === 'overview' || view === 'invoices') && <button className="desk-primary" onClick={() => setShowCreate(true)}>New invoice</button>}</div></header>
      {notice && <div className="desk-toast">{notice}</div>}
      {loadError && <div className="desk-alert">{loadError} <button onClick={loadInvoices}>Retry</button></div>}
      {view === 'overview' && <Overview invoices={invoices} totals={totals} outcomes={outcomes} agents={agents} onOpen={() => setView('invoices')} onCreate={() => setShowCreate(true)} onOpenOutcomes={() => setView('outcomes')} onOpenAgents={() => setView('agents')} />}
      {view === 'invoices' && <InvoiceRegister invoices={visible} query={query} setQuery={setQuery} filter={filter} setFilter={setFilter} onIssue={issue} onCopy={copyLink} onCreate={() => setShowCreate(true)} />}
      {view === 'outcomes' && <OutcomesQueue entries={outcomes} error={controlRoomError} onRefresh={loadControlRoom} onUpdate={updateOutcome} />}
      {view === 'agents' && <AgentsView agents={agents} error={controlRoomError} onRefresh={loadControlRoom} />}
      {view === 'catalog' && <CatalogView offers={catalog} onSaved={loadCatalog} />}
      {view === 'settings' && <Settings />}
    </main>
    {showCreate && <CreateInvoice onClose={() => setShowCreate(false)} onSave={async (invoice) => { setNotice('Saving invoice…'); setShowCreate(false); setView('invoices'); try { await persistInvoice(invoice); setNotice('Invoice created successfully') } catch (error) { setNotice(error instanceof Error ? error.message : 'Invoice could not be created') } window.setTimeout(() => setNotice(''), 3000) }} />}
  </div>
}

const WorkIcon = ({ name }: { name: string }) => { const paths: Record<string, string> = { check: 'M4 12l5 5L20 6', x: 'M6 6l12 12M18 6L6 18', clock: 'M12 6v6l4 2', bolt: 'M13 2L4 14h6l-1 8 9-12h-6l1-8z', proof: 'M6 3h9l4 4v14H6z M15 3v4h4', queue: 'M4 6h16M4 12h16M4 18h10', agent: 'M12 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8z M4 21c1-4 4-6 8-6s7 2 8 6', refresh: 'M20 12a8 8 0 1 1-2-5.7M20 3v5h-5' }; return <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{name === 'clock' && <circle cx="12" cy="12" r="9" />}<path d={paths[name] || paths.check} /></svg> }
const STATUS_PRIORITY: Record<string, number> = { awaiting_approval: 0, needs_info: 1, rejected_by_user: 2, proof_ready: 3, agent_working: 4, in_delivery: 5, queued: 6, approved: 7, awaiting_payment: 8, payment_failed: 9 }
const statusTone = (status: string) => status === 'awaiting_approval' ? 'status-awaiting' : status === 'proof_ready' ? 'status-paid' : status === 'needs_info' || status === 'payment_failed' || status === 'rejected_by_user' ? 'status-overdue' : status === 'agent_working' || status === 'in_delivery' ? 'status-issued' : 'status-draft'
const batchLine = (entry: OutcomeEntry) => entry.currentBatch ? `Batch ${entry.currentBatch.seq}: ${entry.currentBatch.title}` : entry.preparedBatch?.title ? `Batch: ${entry.preparedBatch.title}` : ''

function Overview({ invoices, totals, outcomes, agents, onOpen, onCreate, onOpenOutcomes, onOpenAgents }: { invoices: Invoice[]; totals: { value: number; received: number; paid: number; overdue: number }; outcomes: OutcomeEntry[]; agents: Agent[]; onOpen: () => void; onCreate: () => void; onOpenOutcomes: () => void; onOpenAgents: () => void }) {
  const outstanding = totals.value - totals.received
  const live = agents.filter((agent) => agent.presence === 'connected' || agent.connected).length
  const awaiting = outcomes.filter((entry) => entry.status === 'awaiting_approval').length
  const proofs = outcomes.reduce((sum, entry) => sum + (entry.proof?.length || 0), 0)
  const attention = [...outcomes].sort((a, b) => (STATUS_PRIORITY[a.status] ?? 10) - (STATUS_PRIORITY[b.status] ?? 10)).slice(0, 5)
  return <div className="desk-content">
    <section className="desk-panel attention-panel" aria-label="Needs a decision">
      <div className="desk-panel-head"><div><h3>Needs a decision</h3><p>{awaiting ? `${awaiting} batch${awaiting === 1 ? '' : 'es'} waiting on buyer approval.` : 'Nothing is blocked on approval right now.'}</p></div><button className="desk-text-button" onClick={onOpenOutcomes}>Open outcome queue</button></div>
      {attention.length ? <div className="attention-list">{attention.map((entry) => <button key={entry.id} onClick={onOpenOutcomes}>
        <span className={`status ${statusTone(entry.status)}`}>{entry.statusLabel}</span>
        <span className="attention-main"><strong>{entry.offerName}</strong><small>{entry.business} · {entry.name}</small></span>
        <span className="attention-meta">{batchLine(entry) || (entry.proof?.length ? `${entry.proof.length} proof item${entry.proof.length === 1 ? '' : 's'} uploaded` : entry.pilotDisplay)}</span>
      </button>)}</div> : <div className="desk-empty compact"><h4>The queue is clear.</h4><p>New outcome orders will land here, sorted by what needs you first.</p></div>}
    </section>
    <section className="summary-strip" aria-label="Workspace summary">
      <button onClick={onOpenOutcomes}><span>Outcome work</span><strong>{outcomes.length}</strong><small>{awaiting} awaiting approval</small></button>
      <button onClick={onOpenAgents}><span>Agents connected</span><strong>{live} of {agents.length}</strong><small>{agents.reduce((sum, agent) => sum + (agent.batchesPrepared || 0), 0)} batches prepared</small></button>
      <button onClick={onOpenOutcomes}><span>Proof uploaded</span><strong>{proofs}</strong><small>across all pilots</small></button>
      <button onClick={onOpen}><span>Invoices outstanding</span><strong>{money(outstanding)}</strong><small>{totals.overdue ? `${totals.overdue} overdue` : 'nothing overdue'}</small></button>
    </section>
    <section className="desk-panel"><div className="desk-panel-head"><div><h3>Recent invoices</h3></div><button className="desk-text-button" onClick={onOpen}>View all invoices</button></div>{invoices.length ? <InvoiceTable invoices={invoices.slice(0, 5)} compact /> : <EmptyInvoices onCreate={onCreate} />}</section>
  </div>
}

function OutcomesQueue({ entries, error, onRefresh, onUpdate }: { entries: OutcomeEntry[]; error: string; onRefresh: () => Promise<unknown>; onUpdate: (id: string, payload: Record<string, unknown>) => Promise<void> }) {
  const count = (status: string) => entries.filter((entry) => entry.status === status).length
  const sorted = [...entries].sort((a, b) => (STATUS_PRIORITY[a.status] ?? 10) - (STATUS_PRIORITY[b.status] ?? 10))
  const decide = async (entry: OutcomeEntry, decision: string) => { await deskApi('/api/outcomes/operator-decide', { method: 'POST', body: JSON.stringify({ id: entry.id, decision }) }); await onRefresh() }
  const stateOf = (e: OutcomeEntry): [string, string] => e.status === 'awaiting_approval' ? ['waiting', 'Batch ready. Waiting for approval.'] : e.status === 'approved' || e.status === 'in_delivery' ? ['working', `${e.assignment?.agentName || 'Agent'} delivering approved work`] : e.status === 'agent_working' ? ['working', `${e.assignment?.agentName || 'Agent'} preparing batch`] : e.status === 'proof_ready' ? ['done', 'Completed. Proof uploaded. Ready for next work.'] : e.status === 'queued' ? ['waiting', e.assignment ? `${e.assignment.agentName} assigned, starting` : 'Waiting for an agent'] : e.status === 'rejected_by_user' ? ['working', 'Rejected. Agent revising.'] : ['waiting', e.statusLabel]
  return <div className="desk-content">
    <div className="page-lead"><p>Every pilot in one queue. Batches wait for buyer approval before anything sends, and proof stays attached to the record.</p><button className="desk-secondary" onClick={() => void onRefresh()}>Refresh</button></div>
    <section className="summary-strip" aria-label="Queue by state">
      <div><span>Awaiting approval</span><strong>{count('awaiting_approval')}</strong><small>buyer decision pending</small></div>
      <div><span>Agent working</span><strong>{count('agent_working') + count('in_delivery')}</strong><small>batch in preparation or delivery</small></div>
      <div><span>Queued</span><strong>{count('queued')}</strong><small>not started yet</small></div>
      <div><span>Proof ready</span><strong>{count('proof_ready')}</strong><small>{entries.reduce((sum, entry) => sum + (entry.proof?.length || 0), 0)} proof items total</small></div>
    </section>
    {error && <div className="desk-alert inline" role="alert">{error}<button onClick={() => void onRefresh()}>Retry</button></div>}
    <section className="desk-panel">
      <div className="desk-panel-head"><div><h3>Outcome queue</h3><p>Sorted by what needs a decision first.</p></div><span className="desk-table-note">{entries.length} record{entries.length === 1 ? '' : 's'}</span></div>
      {error ? <div className="desk-empty"><h4>Queue unavailable.</h4><p>The desk could not read the Worker. Retry once the service is back.</p></div>
      : sorted.length ? <div className="outcome-queue-list">{sorted.map((entry) => <article className="outcome-queue-row" key={entry.id}>
        <div className="outcome-queue-main">
          <div className="queue-title"><span className={`status ${statusTone(entry.status)}`}>{entry.statusLabel}</span><h4>{entry.offerName}</h4></div>
          <p>{entry.business} · {entry.name} · {entry.email}</p>{entry.assignment ? <p className="operator-note">Agent: {entry.assignment.agentName} · started {entry.assignment.claimedAt ? new Date(entry.assignment.claimedAt).toLocaleString() : 'just now'} · {entry.statusLabel}</p> : <p className="operator-note">No agent yet</p>}
          {(entry.currentBatch || entry.preparedBatch) && <div className="batch-block">
            <strong>{batchLine(entry)}{entry.currentBatch?.count ?? entry.preparedBatch?.count ? ` · ${entry.currentBatch?.count ?? entry.preparedBatch?.count} items` : ''}</strong>
            {(entry.currentBatch?.summary || entry.preparedBatch?.summary) && <p>{entry.currentBatch?.summary || entry.preparedBatch?.summary}</p>}
            <small>{entry.currentBatch ? `${entry.currentBatch.status.replaceAll('_', ' ')}${entry.currentBatch.agentName ? ` · prepared by ${entry.currentBatch.agentName}` : ''}` : 'Prepared for buyer approval'}{entry.batches && entry.batches.length > 1 ? ` · ${entry.batches.length} batches so far` : ''}</small>
          </div>}
          {entry.proof && entry.proof.length > 0 && <div className="proof-block">
            <strong><WorkIcon name="proof" /> Proof</strong>
            {entry.proof.map((proof, index) => <div className="proof-row" key={`${proof.title}-${index}`}><span>{proof.title}</span>{proof.uploadedAt && <small>{dateLabel(proof.uploadedAt.slice(0, 10))}</small>}{proof.detail && <p>{proof.detail}</p>}{proof.link && <a href={proof.link} target="_blank" rel="noreferrer">Open proof</a>}</div>)}
          </div>}
          {entry.operatorNote && <p className="operator-note">{entry.operatorNote}</p>}
          <div className={`work-state ${stateOf(entry)[0]}`}><span className="work-indicator" aria-hidden="true">{stateOf(entry)[0] === 'done' ? <WorkIcon name="check" /> : stateOf(entry)[0] === 'working' ? <><i /><i /><i /></> : <WorkIcon name="clock" />}</span><strong>{stateOf(entry)[1]}</strong></div>
          {entry.status === 'awaiting_approval' && <div className="queue-actions"><button className="desk-primary" onClick={() => void decide(entry, 'approve')}><WorkIcon name="check" /> Approve batch</button><button className="desk-secondary" onClick={() => void decide(entry, 'reject')}><WorkIcon name="x" /> Reject</button></div>}
        </div>
        <div className="outcome-queue-meta">
          <strong>{entry.pilotDisplay}</strong>
          <span>{entry.depositDisplay} deposit</span>
          <span>Started {dateLabel(entry.createdAt.slice(0, 10))}</span>
          <div className="queue-actions">
            {entry.status === 'queued' && <button onClick={() => void onUpdate(entry.id, { status: 'agent_working', note: 'Your operator is working your list now.' })}>Start work</button>}
            {entry.status === 'agent_working' && <button onClick={() => void onUpdate(entry.id, { status: 'awaiting_approval', preparedBatch: { title: 'Prepared batch', summary: 'The agent prepared work for your approval.', count: null } })}>Prepare approval</button>}
            {entry.status === 'awaiting_approval' && <span>Waiting on buyer</span>}
            {entry.status === 'proof_ready' && <span>Proof delivered</span>}
          </div>
        </div>
      </article>)}</div>
      : <div className="desk-empty"><h4>No pilots in the queue.</h4><p>New outcome orders will appear here after intake.</p></div>}
    </section>
  </div>
}

function AgentsView({ agents, error, onRefresh }: { agents: Agent[]; error: string; onRefresh: () => Promise<unknown> }) {
  const [control, setControl] = useState<{ id: string; action: 'disconnect' | 'reconnect' | 'delete' } | null>(null)
  const [toast, setToast] = useState<{ type: 'loading' | 'success' | 'error'; title: string; detail: string } | null>(null)
  const act = async (agent: Agent, action: 'disconnect' | 'reconnect' | 'delete') => {
    setToast({ type: 'loading', title: action === 'disconnect' ? 'Disconnecting agent' : action === 'delete' ? 'Deleting agent card' : 'Allowing reconnect', detail: `${agent.name} (${agent.id})` })
    try {
      const payload = await deskApi(`/api/agents/${action}`, { method: 'POST', body: JSON.stringify({ id: agent.id, reason: 'Disconnected by operator from Desk' }) })
      setControl(null); await onRefresh()
      setToast({ type: 'success', title: action === 'disconnect' ? 'Agent disconnected' : action === 'delete' ? 'Agent card deleted' : 'Reconnect allowed', detail: action === 'delete' ? `${agent.name} card removed.` : action === 'disconnect' ? `${agent.name} is blocked from heartbeat, claiming and all MCP tools.${payload.releasedClaims ? ` ${payload.releasedClaims} claim${payload.releasedClaims === 1 ? '' : 's'} released.` : ''}` : `${agent.name} can heartbeat and claim work again.` })
      window.setTimeout(() => setToast((c) => c?.type === 'success' ? null : c), 5600)
    } catch (err) { setToast({ type: 'error', title: 'Control failed', detail: err instanceof Error ? err.message : 'Agent control failed.' }) }
  }
  const presenceOf = (agent: Agent) => agent.revokedAt ? 'disconnected' : agent.presence || (Date.now() - new Date(agent.lastSeenAt).getTime() <= 5 * 60000 ? 'connected' : Date.now() - new Date(agent.lastSeenAt).getTime() <= 30 * 60000 ? 'idle' : 'offline')
  const rank = (agent: Agent) => presenceOf(agent) === 'connected' ? 0 : presenceOf(agent) === 'idle' ? 1 : presenceOf(agent) === 'disconnected' ? 3 : 2
  const sorted = [...agents].sort((a, b) => rank(a) - rank(b) || String(b.lastSeenAt).localeCompare(String(a.lastSeenAt)))
  const live = agents.filter((agent) => presenceOf(agent) === 'connected').length
  const idle = agents.filter((agent) => presenceOf(agent) === 'idle').length
  const seenLabel = (agent: Agent) => {
    const seconds = agent.secondsAgo ?? Math.max(0, Math.round((Date.now() - new Date(agent.lastSeenAt).getTime()) / 1000))
    if (!Number.isFinite(seconds)) return 'last seen unknown'
    if (seconds < 60) return 'seen just now'
    if (seconds < 3600) return `seen ${Math.round(seconds / 60)} min ago`
    if (seconds < 86400) return `seen ${Math.round(seconds / 3600)} hr ago`
    return `seen ${dateLabel(String(agent.lastSeenAt).slice(0, 10))}`
  }
  return <div className="desk-content">
    <div className="page-lead"><p>Agents heartbeat on every MCP call. Connected means seen in the last 5 minutes, idle up to 30 minutes, then offline.</p><button className="desk-secondary" onClick={() => void onRefresh()}>Refresh</button></div>
    <ConnectAgentPanel />
    <ApprovalsPanel />
    <section className="summary-strip" aria-label="Agent presence summary">
      <div><span>Connected</span><strong>{live}</strong><small>{idle} idle, {agents.length - live - idle} offline</small></div>
      <div><span>Batches prepared</span><strong>{agents.reduce((sum, agent) => sum + (agent.batchesPrepared || 0), 0)}</strong><small>across all agents</small></div>
      <div><span>Proof uploaded</span><strong>{agents.reduce((sum, agent) => sum + (agent.proofsUploaded || 0), 0)}</strong><small>across all agents</small></div>
      <div><span>Tokens spent</span><strong>{agents.reduce((sum, agent) => sum + (agent.tokensSpent || 0), 0).toLocaleString('en-NG')}</strong><small>reported by agents, never estimated</small></div>
    </section>
    {error && <div className="desk-alert inline" role="alert">{error}<button onClick={() => void onRefresh()}>Retry</button></div>}
    {error ? <section className="desk-panel"><div className="desk-empty"><h4>Agent registry unavailable.</h4><p>This is a Worker or database issue, not an empty agent network.</p></div></section>
    : sorted.length ? <section className="agent-grid" aria-label="Agents">{sorted.map((agent) => { const presence = presenceOf(agent); return <article className="agent-card" key={agent.id}>
      <div className="agent-card-head"><span className={`agent-dot ${presence}`} /><div><h4>{agent.name}</h4><p>{agent.role === 'top' ? 'Top agent · ' : 'Worker · '}{agent.version ? `Version ${agent.version} · ` : ''}{seenLabel(agent)}</p></div><span className={`status ${presence === 'connected' ? 'status-paid' : presence === 'idle' ? 'status-idle' : 'status-draft'}`}>{presence === 'connected' ? 'Connected' : presence === 'idle' ? 'Idle' : presence === 'disconnected' ? 'Disconnected' : 'Offline'}</span></div>
      <div className="agent-current">
        <strong>{agent.revokedAt ? 'Disconnected' : agent.currentBatchStatus === 'proof_ready' ? 'Completed. Ready for next work' : agent.currentBatchStatus === 'awaiting_approval' ? 'Batch ready, waiting approval' : agent.currentBatchStatus === 'approved' || agent.currentBatchStatus === 'in_delivery' ? `Working: delivering ${agent.currentBatchTitle || 'approved work'}` : agent.currentBatchStatus === 'agent_working' || agent.currentBatchStatus === 'queued' ? `Working: ${agent.currentBatchTitle || 'preparing batch'}` : presence === 'connected' ? 'Ready, waiting for next work' : presence === 'idle' ? 'Idle, waiting for next work' : 'Offline'}</strong>
        <p>{agent.currentBatchStatus === 'proof_ready' ? `Last completed: ${agent.currentBatchTitle || 'proof uploaded'}` : agent.currentBatchStatus ? agent.currentBatchStatus.replaceAll('_', ' ') : agent.lastMethod ? `Last call: ${agent.lastMethod}` : 'No call recorded yet'}{agent.currentOrderId ? ` · Order ${agent.currentOrderId}` : ''}</p>
        {agent.lastError && <p className="agent-error">Last error: {agent.lastError}</p>}
      </div>
      <div className="agent-tokens"><span>Tokens spent</span><strong>{(agent.tokensSpent ?? 0).toLocaleString('en-NG')}</strong><small>{agent.tokensReportedAt ? `${(agent.inputTokens ?? 0).toLocaleString('en-NG')} in · ${(agent.outputTokens ?? 0).toLocaleString('en-NG')} out · reported ${new Date(agent.tokensReportedAt).toLocaleString('en-GB')}` : 'Not reported yet. Agent reports cumulative tokens on heartbeat.'}</small></div>
      <div className="agent-counters">
        <div><strong>{agent.batchesPrepared ?? 0}</strong><span>Batches</span></div>
        <div><strong>{agent.proofsUploaded ?? 0}</strong><span>Proof</span></div>
        <div><strong>{agent.calls ?? 0}</strong><span>Calls</span></div>
      </div>
      {agent.revokedAt
        ? <div className="agent-control"><p>Disconnected{agent.revokeReason ? `: ${agent.revokeReason}` : ''}. Heartbeat, claiming and tools are blocked.</p><button className="desk-secondary" onClick={() => void act(agent, 'reconnect')} disabled={toast?.type === 'loading'}>Allow reconnect</button><button className="agent-disconnect" onClick={() => void act(agent, 'delete')} disabled={toast?.type === 'loading'}>Delete card</button></div>
        : control?.id === agent.id
          ? <div className="agent-control confirm"><p>Disconnect {agent.name}? Its claims release and every MCP call is blocked until you allow reconnect.</p><div><button className="desk-secondary" onClick={() => setControl(null)}>Cancel</button><button className="agent-disconnect" onClick={() => void act(agent, 'disconnect')} disabled={toast?.type === 'loading'}>{toast?.type === 'loading' ? 'Disconnecting…' : 'Disconnect agent'}</button></div></div>
          : <div className="agent-control"><button className="agent-disconnect quiet" onClick={() => setControl({ id: agent.id, action: 'disconnect' })}>Disconnect agent</button></div>}
    </article> })}</section>
    : <section className="desk-panel"><div className="desk-empty"><h4>No agents registered.</h4><p>When an agent connects over MCP and heartbeats, it will appear here with its presence, current batch, and proof count.</p></div></section>}
    {toast && <div className={`vantor-toast ${toast.type}`} role={toast.type === 'error' ? 'alert' : 'status'} aria-live="polite"><span className="vantor-toast-mark" aria-hidden="true">{toast.type === 'loading' ? <i className="vantor-spinner" /> : toast.type === 'success' ? '✓' : '!'}</span><div><strong>{toast.title}</strong><p>{toast.detail}</p></div>{toast.type !== 'loading' && <button onClick={() => setToast(null)} aria-label="Dismiss">×</button>}</div>}
  </div>
}


type McpConnection = { url: string; tools: string[]; note?: string }
type IssuedPack = { agent_id: string; name: string; role: string; pack: string; config: string; prompt: string; url: string; tools: string[] }
function ConnectAgentPanel() {
  const [connection, setConnection] = useState<McpConnection | null>(null)
  const [state, setState] = useState('Loading secure connection…')
  const [copied, setCopied] = useState('')
  const [agentId, setAgentId] = useState('')
  const [agentName, setAgentName] = useState('')
  const [role, setRole] = useState<'worker' | 'top'>('worker')
  const [issued, setIssued] = useState<IssuedPack | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    deskApi('/api/mcp-connection')
      .then((payload) => { setConnection(payload); setState('') })
      .catch((error: Error) => setState(error.message || 'MCP connection could not be loaded.'))
  }, [])
  const copy = async (label: string, text?: string) => {
    if (!text) return
    try { await navigator.clipboard.writeText(text); setCopied(`${label} copied. Give it to the agent, then watch this page: it appears here after its first heartbeat.`) }
    catch { setCopied('Copy failed in this browser. Select the text in the box and copy it manually.') }
  }
  const issue = async () => {
    if (busy) return
    setBusy(true); setCopied('')
    try {
      const payload = await deskApi('/api/agents/credentials', { method: 'POST', body: JSON.stringify({ agent_id: agentId.trim(), name: agentName.trim(), role }) })
      setIssued(payload)
      setCopied(`Credential issued for ${payload.name} (${payload.agent_id}), role ${payload.role}. The pack below is shown once. Issuing again for the same agent_id rotates and kills the old token.`)
    } catch (error) { setCopied(error instanceof Error ? error.message : 'Credential could not be issued.') }
    finally { setBusy(false) }
  }
  return <section className="desk-panel connect-agent" aria-label="Connect an AI agent">
    <div className="desk-panel-head"><div><h3>Connect an AI agent</h3></div>{connection && <span className="status status-paid">MCP ready</span>}</div>
    <div className="connect-agent-body">
      {state && <p className="connect-state" role="status">{state}</p>}
      {connection && <>
        <label className="connect-url">MCP endpoint<input readOnly value={connection.url} onFocus={(e) => e.currentTarget.select()} /></label>
        <div className="form-grid">
          <label>Agent id<input value={agentId} onChange={(e) => setAgentId(e.target.value)} placeholder="jacky-main" autoComplete="off" /></label>
          <label>Agent name<input value={agentName} onChange={(e) => setAgentName(e.target.value)} placeholder="Jacky" autoComplete="off" /></label>
          <label>Role<select value={role} onChange={(e) => setRole(e.target.value as 'worker' | 'top')}><option value="worker">Worker: queue only</option><option value="top">Top agent: invoice and catalog with approval</option></select></label>
        </div>
        <div className="connect-actions">
          <button className="desk-primary" onClick={() => void issue()} disabled={busy || !agentId.trim() || !agentName.trim()}>{busy ? 'Issuing…' : 'Issue credential and pack'}</button>
          {issued && <button className="desk-secondary" onClick={() => void copy('Connection pack', issued.pack)}>Copy connection pack</button>}
          {issued && <button className="desk-secondary" onClick={() => void copy('MCP config', issued.config)}>Copy MCP config JSON</button>}
          {issued && <button className="desk-secondary" onClick={() => void copy('Agent prompt', issued.prompt)}>Copy agent prompt</button>}
        </div>
        {issued && <details className="connect-details" open><summary>Pack for {issued.name} ({issued.role}), shown once</summary><pre>{issued.pack}</pre></details>}
        <p className="connect-note">Treat each pack like a password for that one agent.</p>
      </>}
      {copied && <p className="connect-copied" role="status">{copied}</p>}
    </div>
  </section>
}

function ApprovalsPanel() {
  const [kind, setKind] = useState<'catalog' | 'invoice'>('invoice')
  const [payloadText, setPayloadText] = useState('{\n  "client_name": "",\n  "currency": "NGN",\n  "expected_total_minor": 0,\n  "terms": ""\n}')
  const [agentId, setAgentId] = useState('')
  const [issued, setIssued] = useState<{ approval_token: string; expires_at: string } | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const issue = async () => {
    if (busy) return
    let payload: unknown
    try { payload = JSON.parse(payloadText) } catch { setMessage('Payload is not valid JSON. Nothing was issued.'); return }
    setBusy(true); setMessage('')
    try {
      const result = await deskApi('/api/approvals', { method: 'POST', body: JSON.stringify({ kind, payload, agent_id: agentId.trim() || undefined }) })
      setIssued(result)
      setMessage(`Approval issued for one exact ${kind} payload. Single use, expires ${new Date(result.expires_at).toLocaleTimeString('en-GB')}. Give the token to the top agent with the exact payload.`)
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Approval could not be issued.') }
    finally { setBusy(false) }
  }
  const copyToken = async () => {
    if (!issued) return
    try { await navigator.clipboard.writeText(issued.approval_token); setMessage('Approval token copied.') }
    catch { setMessage('Copy failed. Select the token and copy it manually.') }
  }
  return <section className="desk-panel connect-agent" aria-label="Signed approvals">
    <div className="desk-panel-head"><div><h3>Signed approvals</h3><p>Catalog changes and MCP invoices need your single-use approval token, bound to the exact payload. An agent saying you approved is no longer enough.</p></div></div>
    <div className="connect-agent-body">
      <div className="form-grid">
        <label>Kind<select value={kind} onChange={(e) => setKind(e.target.value as 'catalog' | 'invoice')}><option value="invoice">Invoice: client_name, currency, expected_total_minor, terms</option><option value="catalog">Catalog: action, slug, offer or patch and snapshot</option></select></label>
        <label>Bound agent id (optional)<input value={agentId} onChange={(e) => setAgentId(e.target.value)} placeholder="jacky-main" autoComplete="off" /></label>
        <label className="span-2">Exact payload JSON<textarea rows={7} value={payloadText} onChange={(e) => setPayloadText(e.target.value)} spellCheck={false} /></label>
      </div>
      <div className="connect-actions">
        <button className="desk-primary" onClick={() => void issue()} disabled={busy}>{busy ? 'Issuing…' : 'Issue approval token'}</button>
        {issued && <button className="desk-secondary" onClick={() => void copyToken()}>Copy approval token</button>}
      </div>
      {issued && <label className="connect-url">Approval token, shown once<input readOnly value={issued.approval_token} onFocus={(e) => e.currentTarget.select()} /></label>}
      {message && <p className="connect-copied" role="status">{message}</p>}
    </div>
  </section>
}

function CatalogView({ offers, onSaved }: { offers: CatalogOffer[]; onSaved: () => Promise<void> }) {
  const blank: CatalogOffer = { slug: '', rank: offers.length + 1, name: '', outcome: '', pain: '', scope: '', pilotNgn: 0, depositNgn: 0, pilotUsd: 0, active: true }
  const [draft, setDraft] = useState<CatalogOffer | null>(null)
  const [toast, setToast] = useState<{ type: 'loading' | 'success' | 'error'; title: string; detail: string } | null>(null)
  const saving = toast?.type === 'loading'
  const showError = (detail: string) => setToast({ type: 'error', title: 'Product not saved', detail })
  const save = async () => {
    if (!draft || saving) return
    if (!draft.name.trim() || !draft.slug.trim()) { showError('Add a slug and product name before saving.'); return }
    if (!(draft.pilotNgn > 0)) { showError('Pilot price must be above zero. Clear the field and type the full price, for example 10000.'); return }
    if (draft.depositNgn < 0 || draft.depositNgn > draft.pilotNgn) { showError('Deposit cannot be higher than the pilot price.'); return }
    const name = draft.name.trim()
    setToast({ type: 'loading', title: 'Saving product', detail: `${name} is being written to the catalog.` })
    try {
      const payload = await deskApi('/api/outcomes/catalog', { method: 'POST', body: JSON.stringify(draft) })
      if (!payload.ok) throw new Error(payload.error || 'Catalog update failed.')
      await onSaved()
      setDraft(null)
      setToast({ type: 'success', title: 'Product saved', detail: `${name} is live in the catalog. Public pricing now uses this version.` })
      window.setTimeout(() => setToast((current) => current?.type === 'success' ? null : current), 5200)
    } catch (error) { showError(error instanceof Error ? error.message : 'Catalog update failed.') }
  }
  return <div className="desk-content"><section className="control-intro catalog-intro"><div><h2>Catalog</h2><p>Change the price, sharpen the promise, or add a new outcome. The public marketplace reads this catalog.</p></div><button className="desk-primary" onClick={() => setDraft(blank)}>Add outcome</button></section><section className="catalog-list">{offers.map((offer) => <article className={`catalog-row ${offer.active ? '' : 'inactive'}`} key={offer.slug}><div className="catalog-row-index">{String(offer.rank).padStart(2, '0')}</div><div className="catalog-row-main"><div><h3>{offer.name}</h3><p>{offer.outcome}</p></div><span className={`status ${offer.active ? 'status-paid' : 'status-draft'}`}>{offer.active ? 'Live' : 'Hidden'}</span></div><div className="catalog-row-price"><strong>₦{offer.pilotNgn.toLocaleString('en-NG')}</strong><span>₦{offer.depositNgn.toLocaleString('en-NG')} deposit</span></div><button className="desk-secondary" onClick={() => setDraft({ ...offer })}>Edit</button></article>)}</section>{draft && <div className="modal-backdrop"><section className="invoice-form-modal catalog-modal" role="dialog" aria-modal="true" aria-labelledby="catalog-editor-title"><header><div><h2 id="catalog-editor-title">{draft.slug ? 'Edit outcome' : 'Add outcome'}</h2></div><button className="modal-close" onClick={() => setDraft(null)} aria-label="Close">×</button></header><div className="form-scroll"><div className="form-grid"><label>Slug<input value={draft.slug} onChange={(e) => setDraft({ ...draft, slug: e.target.value })} placeholder="fee-collection" disabled={Boolean(offers.find((item) => item.slug === draft.slug))} /></label><label>Rank<input type="number" min="1" inputMode="numeric" placeholder="1" value={draft.rank || ''} onChange={(e) => setDraft({ ...draft, rank: e.target.value === '' ? 0 : Number(e.target.value) })} /></label><label className="span-2">Product name<input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Fee collection pilot" /></label><label className="span-2">Outcome promise<textarea rows={3} value={draft.outcome} onChange={(e) => setDraft({ ...draft, outcome: e.target.value })} placeholder="What changes for the buyer?" /></label><label className="span-2">Cost of inaction<textarea rows={3} value={draft.pain || ''} onChange={(e) => setDraft({ ...draft, pain: e.target.value })} placeholder="What keeps costing them money or time?" /></label><label>NGN pilot price<input type="number" min="0" inputMode="numeric" placeholder="10000" value={draft.pilotNgn || ''} onChange={(e) => setDraft({ ...draft, pilotNgn: e.target.value === '' ? 0 : Number(e.target.value) })} /></label><label>NGN deposit<input type="number" min="0" inputMode="numeric" placeholder="5000" value={draft.depositNgn || ''} onChange={(e) => setDraft({ ...draft, depositNgn: e.target.value === '' ? 0 : Number(e.target.value) })} /></label><label>USD anchor<input type="number" min="0" inputMode="numeric" placeholder="50" value={draft.pilotUsd || ''} onChange={(e) => setDraft({ ...draft, pilotUsd: e.target.value === '' ? 0 : Number(e.target.value) })} /></label><label>Scope<input value={draft.scope || ''} onChange={(e) => setDraft({ ...draft, scope: e.target.value })} placeholder="14 days · up to 100 names" /></label><label className="outcome-consent span-2"><input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} /><span>Show this outcome in the public marketplace.</span></label></div></div><footer><span className="currency-note">Changes publish to the marketplace after save.</span><div><button className="desk-secondary" onClick={() => setDraft(null)}>Cancel</button><button className="desk-primary" onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save product'}</button></div></footer></section></div>}{toast && <div className={`vantor-toast ${toast.type}`} role={toast.type === 'error' ? 'alert' : 'status'} aria-live="polite"><span className="vantor-toast-mark" aria-hidden="true">{toast.type === 'loading' ? <i className="vantor-spinner" /> : toast.type === 'success' ? '✓' : '!'}</span><div><strong>{toast.title}</strong><p>{toast.detail}</p></div>{toast.type !== 'loading' && <button onClick={() => setToast(null)} aria-label="Dismiss">×</button>}</div>}</div>
}

function Metric({ label, value, note, tone }: { label: string; value: string; note: string; tone?: string }) { return <article className={`metric-card ${tone || ''}`}><div className="metric-top"><span>{label}</span><i /></div><strong>{value}</strong><small>{note}</small></article> }
function EmptyInvoices({ onCreate }: { onCreate: () => void }) { return <div className="desk-empty"><div className="empty-glyph">＋</div><h4>Your register is clear.</h4><p>Create your first invoice to start tracking what is owed, received and overdue.</p><button className="desk-secondary" onClick={onCreate}>Create first invoice</button></div> }

function InvoiceRegister({ invoices, query, setQuery, filter, setFilter, onIssue, onCopy, onCreate }: { invoices: Invoice[]; query: string; setQuery: (v: string) => void; filter: 'All' | InvoiceStatus; setFilter: (v: 'All' | InvoiceStatus) => void; onIssue: (invoice: Invoice) => void; onCopy: (invoice: Invoice) => void; onCreate: () => void }) { return <div className="desk-content"><section className="desk-toolbar"><label className="desk-search">⌕<input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search invoices or clients" /></label><select value={filter} onChange={(e) => setFilter(e.target.value as 'All' | InvoiceStatus)}><option>All</option><option>Draft</option><option>Issued</option><option>Partially Paid</option><option>Paid</option><option>Overdue</option><option>Cancelled</option></select><button className="desk-secondary" onClick={onCreate}>＋ New invoice</button></section><section className="desk-panel register-panel"><div className="desk-panel-head"><div><h3>All invoices</h3></div><span className="desk-table-note">Sorted by newest first</span></div>{invoices.length ? <InvoiceTable invoices={invoices} onIssue={onIssue} onCopy={onCopy} /> : <EmptyInvoices onCreate={onCreate} />}</section></div> }

function InvoiceTable({ invoices, compact, onIssue, onCopy }: { invoices: Invoice[]; compact?: boolean; onIssue?: (invoice: Invoice) => void; onCopy?: (invoice: Invoice) => void }) { return <div className="invoice-table-wrap"><table className="invoice-table"><thead><tr><th>Invoice</th><th>Client</th><th>Issued</th><th>Due</th><th>Total</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{invoices.map((invoice) => { const total = totalOf(invoice); const status = statusFor(invoice); return <tr key={invoice.id}><td><strong>{invoice.number}</strong><small>{invoice.title || 'No description'}</small></td><td>{invoice.client || 'Unnamed client'}</td><td>{dateLabel(invoice.issueDate)}</td><td>{dateLabel(invoice.dueDate)}</td><td><strong>{money(total, invoice.currency)}</strong><small>{invoice.paid ? `${money(invoice.paid, invoice.currency)} paid` : 'Unpaid'}</small></td><td><span className={`status status-${status.toLowerCase().replaceAll(' ', '-')}`}>{status}</span></td><td><div className="row-actions">{!compact && invoice.status === 'Draft' && <button onClick={() => onIssue?.(invoice)}>Issue</button>}{!compact && invoice.status !== 'Draft' && <button onClick={() => onCopy?.(invoice)}>Copy link</button>}<a href={invoice.status === 'Draft' ? '#' : `/invoice/${invoice.token}`} onClick={(e) => invoice.status === 'Draft' && e.preventDefault()}>View</a></div></td></tr> })}</tbody></table></div> }

function CreateInvoice({ onClose, onSave }: { onClose: () => void; onSave: (invoice: Invoice) => void }) {
  const [client, setClient] = useState(''); const [email, setEmail] = useState(''); const [title, setTitle] = useState(''); const [dueDate, setDueDate] = useState(new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)); const [issueDate, setIssueDate] = useState(today); const [items, setItems] = useState<LineItem[]>([{ name: '', description: '', quantity: 1, unitPrice: 0 }]); const [discount, setDiscount] = useState(0); const [tax, setTax] = useState(0); const [charges, setCharges] = useState(0); const [error, setError] = useState('')
  const subtotal = items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0); const total = subtotal - discount + tax + charges
  const updateItem = (index: number, key: keyof LineItem, value: string) => setItems(items.map((item, i) => i === index ? { ...item, [key]: key === 'quantity' || key === 'unitPrice' ? Number(value) : value } : item))
  const submit = (status: 'Draft' | 'Issued') => { if (!client.trim() || !items.some((item) => item.name.trim() && item.unitPrice > 0)) { setError('Add a client and at least one line item with a unit price.'); return } const year = new Date(issueDate).getFullYear(); const next = `VCO-${year}-${String(Date.now()).slice(-4)}`; onSave({ id: token(), number: next, client: client.trim(), email, title, description: '', issueDate, dueDate, currency: 'NGN', items, discount, tax, charges, paid: 0, status, token: token(), createdAt: new Date().toISOString() }) }
  return <div className="modal-backdrop"><section className="invoice-form-modal" role="dialog" aria-modal="true" aria-labelledby="new-invoice-title"><header><div><h2 id="new-invoice-title">Create invoice</h2></div><button className="modal-close" onClick={onClose} aria-label="Close">×</button></header><div className="form-scroll"><div className="form-grid"><label>Client name<input value={client} onChange={(e) => setClient(e.target.value)} placeholder="Client or business name" autoFocus /></label><label>Client email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="client@example.com" /></label><label>Invoice title<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Website build — phase one" /></label><label>Currency<select defaultValue="NGN"><option>NGN — Nigerian Naira</option><option>USD — US Dollar</option><option>GBP — Pound Sterling</option></select></label><label>Issue date<input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} /></label><label>Due date<input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></label></div><div className="items-editor"><div className="editor-head"><span>Line items</span><button onClick={() => setItems([...items, { name: '', description: '', quantity: 1, unitPrice: 0 }])}>＋ Add item</button></div>{items.map((item, index) => <div className="item-row" key={index}><input value={item.name} onChange={(e) => updateItem(index, 'name', e.target.value)} placeholder="Item or service" /><input className="item-description" value={item.description} onChange={(e) => updateItem(index, 'description', e.target.value)} placeholder="Description (optional)" /><input className="qty" type="number" min="1" value={item.quantity || ''} placeholder="1" onChange={(e) => updateItem(index, 'quantity', e.target.value)} aria-label="Quantity" /><input className="price" type="number" min="0" step="0.01" value={item.unitPrice || ''} onChange={(e) => updateItem(index, 'unitPrice', e.target.value)} placeholder="0.00" aria-label="Unit price" /><strong>{money(item.quantity * item.unitPrice)}</strong>{items.length > 1 && <button className="remove-item" onClick={() => setItems(items.filter((_, i) => i !== index))} aria-label="Remove item">×</button>}</div>)}</div><div className="totals-editor"><label>Discount<input type="number" min="0" value={discount || ''} onChange={(e) => setDiscount(Number(e.target.value))} placeholder="0.00" /></label><label>Tax<input type="number" min="0" value={tax || ''} onChange={(e) => setTax(Number(e.target.value))} placeholder="0.00" /></label><label>Additional charges<input type="number" min="0" value={charges || ''} onChange={(e) => setCharges(Number(e.target.value))} placeholder="0.00" /></label><div className="total-preview"><span>Total due</span><strong>{money(total)}</strong></div></div>{error && <p className="form-error">{error}</p>}</div><footer><span className="currency-note">Amounts are calculated from line items.</span><div><button className="desk-secondary" onClick={() => submit('Draft')}>Save draft</button><button className="desk-primary" onClick={() => submit('Issued')}>Issue invoice</button></div></footer></section></div>
}

function PublicInvoice({ tokenValue }: { tokenValue: string }) { const [invoice, setInvoice] = useState<Invoice | null | undefined>(undefined); useEffect(() => { deskApi(`/api/public/invoices/${encodeURIComponent(tokenValue)}`).then((row) => setInvoice(fromApiInvoice(row))).catch(() => setInvoice(readInvoices().find((item) => item.token === tokenValue) || null)) }, [tokenValue]); if (invoice === undefined) return <div className="desk-loading">Loading invoice…</div>; return <LocalPublicInvoice tokenValue={tokenValue} override={invoice} /> }
function LocalPublicInvoice({ tokenValue, override }: { tokenValue: string; override?: Invoice | null }) { const invoice = override === undefined ? readInvoices().find((item) => item.token === tokenValue) : override; if (!invoice) return <div className="public-shell public-missing"><Mark /><h1>We couldn’t find that invoice.</h1><p>The link may be incomplete or the invoice may no longer be available.</p><a href="/">Return to Vantor</a></div>; const total = totalOf(invoice); const status = statusFor(invoice); return <div className="public-shell"><header className="public-header"><a className="desk-brand" href="/"><Mark /><span>VANTORCO<br /><small>DESK</small></span></a><button onClick={() => window.print()}>Print / save PDF</button></header><main className="invoice-paper"><div className="paper-top"><div><h1>{invoice.number}</h1></div><span className={`status status-${status.toLowerCase().replaceAll(' ', '-')}`}>{status}</span></div><div className="paper-meta"><div><small>Issued to</small><strong>{invoice.client}</strong>{invoice.email && <span>{invoice.email}</span>}</div><div><small>Issue date</small><strong>{dateLabel(invoice.issueDate)}</strong></div><div><small>Due date</small><strong>{dateLabel(invoice.dueDate)}</strong></div></div><div className="paper-title"><p>Thank you for your business. Please find the details of your invoice below.</p></div><table className="paper-table"><thead><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead><tbody>{invoice.items.map((item, index) => <tr key={index}><td><strong>{item.name}</strong>{item.description && <small>{item.description}</small>}</td><td>{item.quantity}</td><td>{money(item.unitPrice, invoice.currency)}</td><td>{money(item.quantity * item.unitPrice, invoice.currency)}</td></tr>)}</tbody></table><div className="paper-bottom"><div><small>Payment terms</small><p>Payment is due by {dateLabel(invoice.dueDate)}.</p></div><div className="paper-totals"><span>Subtotal <strong>{money(invoice.items.reduce((s, i) => s + i.quantity * i.unitPrice, 0), invoice.currency)}</strong></span>{invoice.discount > 0 && <span>Discount <strong>−{money(invoice.discount, invoice.currency)}</strong></span>}{invoice.tax > 0 && <span>Tax <strong>{money(invoice.tax, invoice.currency)}</strong></span>}<span className="grand-total">Total due <strong>{money(total, invoice.currency)}</strong></span>{invoice.paid > 0 && <span>Paid to date <strong>{money(invoice.paid, invoice.currency)}</strong></span>}</div></div><div className="paper-pay"><div><small>Outstanding balance</small><strong>{money(Math.max(0, total - invoice.paid), invoice.currency)}</strong></div>{status !== 'Paid' && status !== 'Cancelled' && <button className="desk-primary" onClick={() => alert('Payment provider configuration is required before checkout can be enabled.')}>Pay invoice</button>}{status === 'Paid' && <span className="paid-note">✓ Payment complete</span>}</div></main><footer className="public-footer">VANTORCO / INTELLIGENT BUSINESS SYSTEMS <span>Questions? bigvik.dev@gmail.com</span></footer></div> }

async function startBachsCheckout(tokenValue: string) {
  try {
    const result = await deskApi('/api/payments/checkout', { method: 'POST', body: JSON.stringify({ token: tokenValue }) })
    if (!result.checkout_url) throw new Error('Bachs did not return a checkout URL.')
    window.location.assign(result.checkout_url)
  } catch (error) {
    alert(error instanceof Error ? error.message : 'Payment could not be started.')
  }
}

type DeskSettings = { businessName: string; businessEmail: string; businessAddress: string; invoicePrefix: string; defaultCurrency: string; paymentTerms: string; defaultNotes: string }
function Settings() {
  const [health, setHealth] = useState<{ database?: string; bachs?: string } | null>(null)
  const [healthError, setHealthError] = useState('')
  const [settings, setSettings] = useState<DeskSettings>({ businessName: 'VANTORCO', businessEmail: '', businessAddress: '', invoicePrefix: 'VCO', defaultCurrency: 'NGN', paymentTerms: '14 days', defaultNotes: '' })
  const [settingsState, setSettingsState] = useState<'loading' | 'ready' | 'saving' | 'saved' | 'error'>('loading')
  const [settingsError, setSettingsError] = useState('')
  useEffect(() => {
    fetch(`${API_BASE_URL}/api/health`, { credentials: 'include' })
      .then(async (response) => {
        const contentType = response.headers.get('content-type') || ''
        if (!contentType.includes('application/json')) throw new Error(`Health endpoint returned ${response.status} ${response.statusText || 'an unexpected response'}`)
        const payload = await response.json()
        setHealth(payload)
        if (!response.ok) setHealthError(`Worker health check returned ${response.status}`)
      })
      .catch((error: Error) => setHealthError(error.message || 'Health endpoint could not be reached'))
    deskApi('/api/settings')
      .then((payload) => { if (payload.settings) setSettings(payload.settings); setSettingsState('ready') })
      .catch((error: Error) => { setSettingsState('error'); setSettingsError(error.message || 'Settings could not be loaded.') })
  }, [])
  const update = (key: keyof DeskSettings, value: string) => { setSettings((current) => ({ ...current, [key]: value })); setSettingsState('ready'); setSettingsError('') }
  const save = async () => {
    setSettingsState('saving'); setSettingsError('')
    try {
      const payload = await deskApi('/api/settings', { method: 'PUT', body: JSON.stringify(settings) })
      if (payload.settings) setSettings(payload.settings)
      setSettingsState('saved')
    } catch (error) {
      setSettingsState('error')
      setSettingsError(error instanceof Error ? error.message : 'Settings could not be saved.')
    }
  }
  const bachsReady = health?.bachs === 'configured'
  const databaseReady = health?.database === 'connected'
  const busy = settingsState === 'loading' || settingsState === 'saving'
  return <div className="desk-content settings-content"><section className="settings-intro"><h2>Settings</h2><p>Keep your business details and invoice preferences in one place. Changes are saved to your Desk database when you press Save settings.</p></section><section className="desk-panel settings-panel"><div className="settings-section"><h3>Business identity</h3><p>Your saved business details.</p><div className="form-grid"><label>Business name<input value={settings.businessName} onChange={(e) => update('businessName', e.target.value)} disabled={busy} /></label><label>Business email<input type="email" value={settings.businessEmail} onChange={(e) => update('businessEmail', e.target.value)} disabled={busy} placeholder="you@business.com" /></label><label className="span-2">Business address<textarea rows={3} value={settings.businessAddress} onChange={(e) => update('businessAddress', e.target.value)} disabled={busy} placeholder="Your business address" /></label></div></div><div className="settings-section"><h3>Invoice preferences</h3><p>Your saved preferences for issuing invoices.</p><div className="form-grid"><label>Invoice prefix<input value={settings.invoicePrefix} onChange={(e) => update('invoicePrefix', e.target.value)} disabled={busy} /></label><label>Default currency<select value={settings.defaultCurrency} onChange={(e) => update('defaultCurrency', e.target.value)} disabled={busy}><option value="NGN">NGN — Nigerian Naira</option><option value="USD">USD — US Dollar</option><option value="GBP">GBP — Pound Sterling</option></select></label><label>Payment terms<input value={settings.paymentTerms} onChange={(e) => update('paymentTerms', e.target.value)} disabled={busy} /></label><label>Default notes<input value={settings.defaultNotes} onChange={(e) => update('defaultNotes', e.target.value)} disabled={busy} placeholder="A short thank-you or payment note" /></label></div></div>{settingsError && <p className="form-error" role="alert">{settingsError}</p>}<div className="settings-actions"><span>{settingsState === 'loading' ? 'Loading saved settings…' : settingsState === 'saved' ? 'Settings saved.' : 'Unsaved changes stay on this screen until you save.'}</span><button className="desk-primary" onClick={() => void save()} disabled={busy}>{settingsState === 'saving' ? 'Saving…' : 'Save settings'}</button></div><div className="provider-note"><span className={bachsReady ? 'provider-ok' : ''}>◉</span><div><strong>Payment provider</strong><p>{healthError || (health ? bachsReady ? 'Bachs is connected and ready for checkout.' : 'The Worker cannot see BACHS_API_KEY in this environment.' : 'Checking the Worker configuration…')}</p><p className="provider-detail">D1: {databaseReady ? 'connected' : health ? health.database || 'unavailable' : healthError ? 'unreachable' : 'checking'} · Bachs: {bachsReady ? 'configured' : health ? 'not configured' : healthError ? 'unreachable' : 'checking'}</p></div><span className={`status ${bachsReady ? 'status-paid' : healthError ? 'status-overdue' : 'status-draft'}`}>{bachsReady ? 'Configured' : healthError ? 'Unavailable' : 'Checking'}</span></div></section></div>
}
