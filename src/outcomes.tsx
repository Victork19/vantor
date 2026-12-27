import { useEffect, useMemo, useState, type FormEvent } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import './outcomes.css'
import { Mark } from './logo'

gsap.registerPlugin(ScrollTrigger)

type Offer = {
  slug: string; rank: number; name: string; outcome: string; buyer: string; pain: string; scope: string
  pilotDisplay: string; depositDisplay: string; subDisplay: string; subNote: string
  included: string[]; notIncluded: string[]; proof: string[]; youSupply: string; alternative?: string; bundle: boolean
}

const OFFERS: Offer[] = [
  { slug: 'admissions', rank: 1, name: 'Admissions Push Pilot', outcome: 'Every unanswered parent enquiry is a lost seat. We follow up the list you already paid to acquire and push qualified parents to a school tour.', buyer: 'Private school proprietors and registrars', pain: 'A parent enquires, nobody follows up twice, and the child enrols at the school that replied. One empty seat is a full year of fees lost.', scope: '14 days · up to 100 parent enquiries', pilotDisplay: '₦75,000', depositDisplay: '₦37,500', subDisplay: '₦100,000 to ₦150,000', subNote: 'per month in admissions season', included: ['Enquiry list cleaned and segmented by class', '3 follow-up touches drafted for approval', 'Replies triaged daily', 'Tour invites sent and no-shows re-invited once', 'End-of-pilot proof pack'], notIncluded: ['Advertising or bought parent lists', 'Promising enrolments', 'Fee collection'], proof: ['Enquiries contacted', 'Replies received', 'Tours booked', 'Tours attended', 'Still-warm list with next action'], youSupply: 'Your enquiry list: parent name, contact, class sought, date of enquiry, and how it arrived.', alternative: 'A virtual assistant doing WhatsApp follow-up charges from ₦100,000 a month, and a follow-up automation build starts around ₦450,000. This pilot works your actual enquiry list for 14 days at a fixed ₦75,000.', bundle: true },
  { slug: 'fee-collection', rank: 2, name: 'Fee Collection Cycle Pilot', outcome: 'Unpaid fees are a cash-flow problem, not a screenshot problem. We turn the debtor list into a controlled follow-up and matching cycle.', buyer: 'Schools, associations, estates and cooperatives', pain: 'Term starts, half the fees are unpaid, staff chase parents, and screenshots may be fake.', scope: '21 days · up to 200 debtors', pilotDisplay: '₦75,000', depositDisplay: '₦37,500', subDisplay: '₦100,000 to ₦150,000', subNote: 'per month in term', included: ['Debtor list checked and cleaned', 'Polite reminder sequence drafted', 'Batches sent after approval', 'Payments matched to evidence', 'Receipts drafted for approval', 'Weekly unpaid list with next action'], notIncluded: ['Holding your money', 'Threatening messages', 'Marking anyone paid on a screenshot alone', 'Legal recovery'], proof: ['Reminders sent with dates', 'Payments matched with evidence', 'Receipts issued after approval', 'Unpaid list movement'], youSupply: 'Your debtor list: name, contact, amount owed, class or membership, and the payment account.', alternative: 'Recovery firms charge 10 to 25 percent of what they recover. On ₦2,000,000 recovered that is ₦200,000 to ₦500,000. This pilot is a fixed ₦75,000, and your money never passes through us.', bundle: true },
  { slug: 'delivery-recovery', rank: 3, name: 'Delivery Recovery Pilot', outcome: 'Every failed delivery burns fuel twice and creates another angry call. We recover the exceptions before they become returns.', buyer: 'Dispatch and courier company owners', pain: 'Failed deliveries, customers calling for updates, riders unreachable, and returns piling up.', scope: '14 days · one dispatch operation · up to 100 parcels a day', pilotDisplay: '₦100,000', depositDisplay: '₦50,000', subDisplay: '₦100,000 to ₦200,000', subNote: 'per month by parcel volume', included: ['Daily delivery sheet checked', 'Customer updates drafted by status', 'Failed-delivery reasons collected', 'Redelivery slots offered after approval', 'Daily exception summary'], notIncluded: ['Rider management', 'Inventing parcel locations', 'Refund promises', 'Handling cash-on-delivery money'], proof: ['Updates sent with dates', 'Customer replies', 'Failure reasons by category', 'Redeliveries booked', 'Failed-rate movement'], youSupply: 'One real daily delivery sheet. If the sheet is fiction, there is no sale.', alternative: 'Dispatch software with customer updates runs ₦15,000 to ₦120,000 a month, and your team still works the exceptions by hand. This pilot works the exceptions for you at a fixed ₦100,000.', bundle: false },
  { slug: 'document-chase', rank: 4, name: 'Month-End Document Chase', outcome: 'Every missing document pushes close later and keeps accountants chasing. We turn the month-end list into a visible completion cycle.', buyer: 'Accounting and bookkeeping firm partners', pain: 'Month-end close is blocked because clients have not sent invoices, bank statements, or receipts.', scope: 'One month-end cycle · up to 30 clients', pilotDisplay: '₦125,000', depositDisplay: '₦62,500', subDisplay: '₦100,000 to ₦250,000', subNote: 'per month by client count', included: ['Missing-document list checked', 'Escalating chases drafted for approval', 'Received documents logged', 'Weekly still-missing report'], notIncluded: ['Tax or accounting advice', 'Filing anything', 'Touching client bank accounts', 'Judging document correctness'], proof: ['Chases sent with dates', 'Documents received per client', 'Clients complete', 'Close-delay movement'], youSupply: 'The missing-document list per client, under an agreed confidentiality note.', alternative: 'Outsourced bookkeeping runs about ₦65,000 to ₦300,000 a month, and clients still ignore the document requests. This pilot chases the documents in at a fixed ₦125,000.', bundle: false },
  { slug: 'dead-list-revival', rank: 5, name: 'Dead List Revival', outcome: 'You already paid for these enquiries. We wake the list up and put booked calls back on the calendar.', buyer: 'Real estate, tours, clinics, training, and other high-ticket services', pain: 'Months of enquiries sit cold because the team is busy with today.', scope: '14 days · one dead list · up to 200 enquiries', pilotDisplay: '₦50,000', depositDisplay: '₦25,000', subDisplay: '₦50,000 to ₦100,000', subNote: 'per month for ongoing revival', included: ['List checked for consent and duplicates', 'Leads segmented by age and value', 'Personal revival message per lead', 'Replies triaged and calls booked'], notIncluded: ['Scraped or bought lists', 'Promising sales', 'Discounting in your name without approval'], proof: ['Messages sent with dates', 'Replies received', 'Calls booked', 'Warm list with next action'], youSupply: 'Your dead list: name, contact, original enquiry, and date.', alternative: 'Appointment setters charge ₦250,000 a month and up, or ₦15,000 to ₦60,000 per booked call. This pilot wakes 200 old enquiries at a fixed ₦50,000.', bundle: false },
]

const BUNDLE = { slug: 'school-bundle', name: 'School bundle', outcome: 'Admissions in season. Fees in term. One operating rhythm across the year.', pilotDisplay: '₦125,000', depositDisplay: '₦62,500', subDisplay: '₦150,000 to ₦200,000', subNote: 'per month across the year' }
const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/$/, '')
const api = (path: string) => API_BASE + path

function useMotion(hash: string) {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let cleanupPointer: (() => void) | undefined
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } })
      tl.from('.hero-line span', { yPercent: 115, duration: .95, stagger: .1 })
        .from('.outcome-lede, .outcome-actions, .outcome-hero-points li', { y: 24, opacity: 0, duration: .75, stagger: .07 }, '-=.5')
        .from('.hero-console', { y: 56, opacity: 0, duration: .95 }, '-=.65')
        .from('.console-row', { x: 24, opacity: 0, duration: .5, stagger: .07 }, '-=.5')
      gsap.to('.hero-orb-a', { yPercent: 42, xPercent: -18, ease: 'none', scrollTrigger: { trigger: '.outcome-hero', start: 'top top', end: 'bottom top', scrub: 1 } })
      gsap.to('.hero-orb-b', { yPercent: -55, xPercent: 24, ease: 'none', scrollTrigger: { trigger: '.outcome-hero', start: 'top top', end: 'bottom top', scrub: 1 } })
      gsap.to('.hero-giant', { xPercent: -22, ease: 'none', scrollTrigger: { trigger: '.outcome-hero', start: 'top top', end: 'bottom top', scrub: 1 } })
      gsap.to('.hero-console', { y: -56, ease: 'none', scrollTrigger: { trigger: '.outcome-hero', start: 'top top', end: 'bottom top', scrub: 1 } })
      gsap.to('.outcome-hero-copy', { y: 48, opacity: .3, ease: 'none', scrollTrigger: { trigger: '.outcome-hero', start: 'top top', end: 'bottom top', scrub: 1 } })
      gsap.utils.toArray<HTMLElement>('.scroll-reveal').forEach((el) => {
        gsap.from(el, { y: 56, opacity: 0, duration: .95, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 86%' } })
      })
      gsap.utils.toArray<HTMLElement>('.outcome-card').forEach((card, i) => {
        gsap.from(card, { y: 90, opacity: 0, rotate: i % 2 ? .7 : -.7, duration: .9, ease: 'power3.out', scrollTrigger: { trigger: card, start: 'top 92%' } })
        gsap.to(card.querySelector('.outcome-card-index'), { y: -14, ease: 'none', scrollTrigger: { trigger: card, start: 'top bottom', end: 'bottom top', scrub: 1 } })
      })
      gsap.fromTo('.how-progress i', { scaleY: 0 }, { scaleY: 1, ease: 'none', scrollTrigger: { trigger: '.outcome-steps', start: 'top 72%', end: 'bottom 45%', scrub: .6 } })
      gsap.utils.toArray<HTMLElement>('.outcome-step').forEach((step) => {
        gsap.from(step, { x: 70, opacity: 0, duration: .9, ease: 'power3.out', scrollTrigger: { trigger: step, start: 'top 84%' } })
      })
      gsap.to('.guardrail-giant', { xPercent: -18, ease: 'none', scrollTrigger: { trigger: '.outcome-guardrail', start: 'top bottom', end: 'bottom top', scrub: 1 } })
      const hero=document.querySelector<HTMLElement>('.outcome-hero'); const onMove=(e:PointerEvent)=>{ if(!hero) return; const r=hero.getBoundingClientRect(); hero.style.setProperty('--mx',String((e.clientX-r.left)/r.width-.5)); hero.style.setProperty('--my',String((e.clientY-r.top)/r.height-.5)) }; hero?.addEventListener('pointermove',onMove); cleanupPointer=()=>hero?.removeEventListener('pointermove',onMove)
      gsap.to('.scroll-progress i', { scaleX: 1, ease: 'none', scrollTrigger: { start: 0, end: 'max', scrub: .3 } })
    })
    return () => { cleanupPointer?.(); ctx.revert() }
  }, [hash])
}

/* Adaptive app bar contrast, Victor 27 Dec: white background behind the bar
   means black text, dark background means white text, always visible. The bar
   samples what is actually behind it on scroll and flips its theme. */
function useNavContrast() {
  const [onLight, setOnLight] = useState(false)
  useEffect(() => {
    let frame = 0
    const luminance = (color: string) => {
      const parts = color.match(/[\d.]+/g)?.map(Number) || []
      if (parts.length < 3 || (parts[3] !== undefined && parts[3] < 0.55)) return null
      const [r, g, b] = parts.slice(0, 3).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const sample = (x: number, y: number, nav: Element) => {
      for (const el of document.elementsFromPoint(x, y)) {
        if (nav.contains(el) || el.classList.contains('scroll-progress')) continue
        let node: Element | null = el
        while (node && node !== document.body) {
          const style = getComputedStyle(node)
          const lum = luminance(style.backgroundColor)
          if (lum !== null) return lum > 0.32
          /* Gradient sections (paper catalog) carry no background-color;
             read the gradient stops instead of falling through to the shell. */
          const stops = (style.backgroundImage.match(/rgba?\([^)]+\)/g) || [])
            .map(luminance).filter((v) => v !== null) as number[]
          if (stops.length) return stops.reduce((a, b) => a + b, 0) / stops.length > 0.32
          node = node.parentElement
        }
        return null
      }
      return null
    }
    const check = () => {
      frame = 0
      const nav = document.querySelector('.outcomes-nav')
      if (!nav) return
      const rect = nav.getBoundingClientRect()
      const y = rect.top + rect.height / 2
      const votes = [rect.left + 90, rect.left + rect.width / 2, rect.right - 90]
        .map((x) => sample(x, y, nav)).filter((v) => v !== null) as boolean[]
      if (votes.length) setOnLight(votes.filter(Boolean).length > votes.length / 2)
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(check) }
    check()
    const timers = [120, 600].map((ms) => window.setTimeout(check, ms))
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    window.addEventListener('hashchange', schedule)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      timers.forEach((t) => window.clearTimeout(t))
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('hashchange', schedule)
    }
  }, [])
  return onLight
}

function OutcomeShell({ children }: { children: React.ReactNode }) {
  const navOnLight = useNavContrast()
  return <div className="outcomes-shell"><div className="scroll-progress" aria-hidden="true"><i /></div>
    <header className={`nav outcomes-nav ${navOnLight ? 'nav-on-light' : 'nav-on-dark'}`}>
      <a className="brand" href="/" aria-label="VantorCo home"><Mark /><span>VantorCo</span></a>
      <nav className="nav-links" aria-label="Outcomes navigation">
        <a href="/outcomes/">Outcomes</a>
        <a href="/#demo">The loop</a>
        <a href="/#work">Work</a>
        <a href="/outcomes/#/status">My pilot</a>
      </nav>
      <a className="nav-cta" href="/outcomes/">Choose an outcome</a>
    </header>
    {children}
    <footer className="outcomes-footer"><a className="brand" href="/"><Mark /><span>VantorCo</span></a><span>BUY THE OUTCOME · APPROVE THE WORK · SEE THE PROOF</span><a href="mailto:bigvik.dev@gmail.com">Contact</a></footer>
  </div>
}

function path0(hash: string) { const p = hash.replace(/^#/, '').split('?')[0] || '/'; return p.startsWith('/outcome/') || p.startsWith('/start/') || p === '/status' || p === '/operator' ? p : 'home' }

export function OutcomesPage({ proof, mode = 'catalog' }: { proof?: React.ReactNode; mode?: 'landing' | 'catalog' } = {}) {
  const [hash, setHash] = useState(window.location.hash || '#/')
  const [offers, setOffers] = useState(OFFERS)
  const [bundle, setBundle] = useState(BUNDLE)
  const [currencyNote, setCurrencyNote] = useState('Prices in naira. Deposit is paid by direct checkout. Balance is due when your proof pack is delivered.')
  useEffect(() => { try { const promo = new URLSearchParams(window.location.search).get('promo') || new URLSearchParams(window.location.hash.split('?')[1] || '').get('promo'); if (promo) localStorage.setItem('vo_promo', promo.trim().toUpperCase().slice(0, 32)) } catch { /* storage unavailable */ } }, [])
  useEffect(() => { const onHash = () => setHash(window.location.hash || '#/'); window.addEventListener('hashchange', onHash); return () => window.removeEventListener('hashchange', onHash) }, [])
  useEffect(() => { fetch(api('/api/outcomes/offers')).then((r) => r.ok ? r.json() : null).then((data) => { if (!data) return; setCurrencyNote(data.note); if (Array.isArray(data.offers) && data.offers.length) setOffers((current) => { const incoming = data.offers as Partial<Offer>[]; const merged = current.map((offer) => ({ ...offer, ...(incoming.find((item) => item.slug === offer.slug) || {}) })); return [...merged, ...incoming.filter((item) => !current.some((offer) => offer.slug === item.slug)) as Offer[]] }); setBundle((current) => ({ ...current, ...(data.bundle || {}) })) }).catch(() => undefined) }, [])
  const motionKey = path0(hash)
  useMotion(motionKey)
  useEffect(() => {
    const section = hash.match(/#(outcomes|how|work|clients|contact|demo|story|start)$/)?.[1]
    if (!section) return
    const timer = window.setTimeout(() => document.getElementById(section)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
    return () => window.clearTimeout(timer)
  }, [hash])
  const navigate = (next: string) => { window.location.hash = next }
  const path = hash.replace(/^#/, '').split('?')[0] || '/'
  const selected = offers.find((offer) => `/outcome/${offer.slug}` === path)
  let content: React.ReactNode
  if (path === '/status') content = <StatusPage onNavigate={navigate} />
  else if (path === '/operator') content = <OperatorPage />
  else if (path.startsWith('/start/')) { const slug = path.split('/')[2]; const offer = slug === 'school-bundle' ? { ...offers[0], ...bundle, slug: 'school-bundle' } : offers.find((o) => o.slug === slug); content = offer ? <StartPage offer={offer} currencyNote={currencyNote} onNavigate={navigate} /> : <CatalogPage offers={offers} bundle={bundle} onNavigate={navigate} /> }
  else if (selected) content = <DetailPage offer={selected} bundle={bundle} currencyNote={currencyNote} onNavigate={navigate} />
  else content = mode === 'landing' ? <LandingPage proof={proof} /> : <CatalogPage offers={offers} bundle={bundle} onNavigate={navigate} />
  return <OutcomeShell>{content}</OutcomeShell>
}

function LandingPage({ proof }: { proof?: React.ReactNode }) {
  return <main>
    <section className="outcome-hero">
      <div className="hero-orb hero-orb-a" aria-hidden="true" />
      <div className="hero-orb hero-orb-b" aria-hidden="true" />
      <div className="hero-grid" aria-hidden="true" />
      <div className="hero-giant" aria-hidden="true">OUTCOMES</div>
      <div className="outcome-hero-copy">
        <h1><span className="hero-line"><span>Buy the outcome.</span></span><span className="hero-line"><span><em>Approve the work.</em></span></span></h1>
        <p className="outcome-lede">Bounded pilots for the operational work stuck on your desk. We work the list you already hold, you approve every batch before anything sends, and proof lands as the work moves.</p>
        <div className="outcome-actions">
          <a className="button button-dark" href="/outcomes/">See the outcomes</a>
          <a className="outcome-text-link" href="https://wa.me/2347041146044?text=Hello%20VantorCo%2C%20the%20manual%20work%20stuck%20on%20my%20desk%20is%3A%20" target="_blank" rel="noreferrer">Talk on WhatsApp</a>
        </div>
        <ul className="outcome-hero-points">
          <li>You approve every batch</li>
          <li>Proof you can inspect</li>
          <li>Deposit to start, balance on proof</li>
        </ul>
      </div>
      <aside className="hero-console" aria-label="How an outcome pilot moves">
        <div className="console-head"><span>Work loop</span><span>Approval gated</span></div>
        <div className="console-title">The list becomes<br /><em>movement.</em></div>
        <div className="console-rows">
          <div className="console-row"><b>01</b><div><strong>List received</strong><span>The list you already hold</span></div><em>Queued</em></div>
          <div className="console-row active"><b>02</b><div><strong>Batch prepared</strong><span>Nothing sends in your name yet</span></div><em>Approve</em></div>
          <div className="console-row"><b>03</b><div><strong>Proof uploaded</strong><span>Sent, replied, booked, matched</span></div><em>Inspect</em></div>
        </div>
        <div className="console-foot"><span className="console-agent">Agent working</span><span>Proof</span></div>
      </aside>
    </section>
    <div className="outcome-ticker" aria-hidden="true"><div><span>Admissions</span><span>Fee collection</span><span>Delivery recovery</span><span>Document chase</span><span>Dead list revival</span><span>Admissions</span><span>Fee collection</span><span>Delivery recovery</span><span>Document chase</span><span>Dead list revival</span></div></div>
    <section className="landing-story" id="story">
      <div className="scroll-reveal">
        <h2>The work is already<br /><em>on your desk.</em></h2>
      </div>
      <div className="landing-story-copy scroll-reveal">
        <p>Parents who enquired and heard nothing back. Fees still unpaid halfway through term. Parcels that failed and turned into angry calls. Documents that block month-end close. Leads you paid for, gone cold.</p>
        <p>If you or your staff are doing this by hand today, none of it needs another dashboard to stare at. It needs the list worked, in batches you approve, with proof you can check. That is the whole company.</p>
        <a className="outcome-text-link landing-story-link" href="/outcomes/">See what can be removed from your desk</a>
      </div>
    </section>
    <SignatureDemo />
    <section className="landing-cta" id="start">
      <div className="scroll-reveal">
        <h2>Pick the problem<br /><em>to remove.</em></h2>
        <p>Five bounded pilots. Fixed price, deposit to start, balance when the proof pack lands.</p>
        <div className="outcome-actions"><a className="button button-dark" href="/outcomes/">Choose an outcome</a><a className="outcome-text-link landing-cta-wa" href="https://wa.me/2347041146044?text=Hello%20VantorCo%2C%20the%20manual%20work%20stuck%20on%20my%20desk%20is%3A%20" target="_blank" rel="noreferrer">Or start on WhatsApp</a></div>
      </div>
    </section>
    {proof}
  </main>
}

/* Signature demo: the approval loop, playable. Three workload cards, inner
   panels inset from every edge, approve unlocks proof. */
function SignatureDemo() {
  const [approved, setApproved] = useState(false)
  return <section className="signature-demo" id="demo">
    <div className="demo-head scroll-reveal">
      <h2>Nothing sends<br /><em>without you.</em></h2>
      <p>This is the loop every pilot runs. <strong>Interactive demo:</strong> tap Approve and watch the gate work. Nothing sends, no list is touched.</p>
    </div>
    <div className={`demo-cards ${approved ? 'is-approved' : ''}`}>
      <article className="demo-card">
        <div className="demo-card-top"><span className="stage-number">01</span><em>Queued</em></div>
        <h3>Hand over the list.</h3>
        <div className="demo-inner">
          <div className="demo-row"><span>Parent enquiries</span><b>84 names</b></div>
          <div className="demo-row"><span>Cleaned and segmented</span><b>By class</b></div>
          <div className="demo-row"><span>Duplicates removed</span><b>6</b></div>
        </div>
      </article>
      <article className="demo-card demo-card-approve" aria-label="Interactive demo: approve the batch">
        <div className="demo-card-top"><span className="stage-number">02</span><em>{approved ? 'Approved' : 'Waiting on you'}</em></div>
        <h3>Approve the batch.</h3>
        <div className="demo-inner">
          <p className="demo-message">Good morning Mrs Adeyemi, you asked about Primary 3 admission last month. Tours run this Saturday at 10am. Shall I reserve you a place?</p>
          <div className="demo-row"><span>Batch</span><b>30 parents</b></div>
          <div className="demo-row"><span>Sends in your name</span><b>Only after approval</b></div>
        </div>
        {approved
          ? <p className="demo-stamp" role="status">Approved. Batch released.</p>
          : <><button type="button" className="button button-dark demo-approve" onClick={() => setApproved(true)}>Approve this batch</button><p className="demo-approve-note">Demo only. In a real pilot, nothing sends until you tap this.</p></>}
      </article>
      <article className="demo-card demo-card-proof">
        <div className="demo-card-top"><span className="stage-number">03</span><em>{approved ? 'Proof live' : 'Locked'}</em></div>
        <h3>Receive the proof.</h3>
        <div className="demo-inner">
          <div className="demo-row"><span>Messages sent</span><b>{approved ? '30, with dates' : 'Pending'}</b></div>
          <div className="demo-row"><span>Replies received</span><b>{approved ? '11' : 'Pending'}</b></div>
          <div className="demo-row"><span>Tours booked</span><b>{approved ? '5' : 'Pending'}</b></div>
        </div>
        {approved && <button type="button" className="demo-reset" onClick={() => setApproved(false)}>Run it again</button>}
      </article>
    </div>
  </section>
}

const RELIEF: Record<string, { pain: string; relief: string }> = {
  admissions: { pain: 'Parents enquire. Nobody follows up. The seat goes to the school that replied.', relief: 'Every enquiry followed up, replies triaged, tours booked. You approve each batch.' },
  'fee-collection': { pain: 'Term starts, fees unpaid, staff chasing screenshots.', relief: 'Reminders sent in approved batches, payments matched to evidence, receipts drafted.' },
  'delivery-recovery': { pain: 'Failed deliveries, angry calls, returns piling up.', relief: 'Customers updated before they call. Failures recovered the same week.' },
  'document-chase': { pain: 'Month-end blocked. Clients ignore document requests.', relief: 'Documents chased in before deadline, with a still-missing list you can see.' },
  'dead-list-revival': { pain: 'You paid for these enquiries. They went cold.', relief: 'The list worked again, replies triaged, calls back on your calendar.' },
}

function Accordion({ title, children, open = false }: { title: string; children: React.ReactNode; open?: boolean }) {
  return <details className="acc" open={open}><summary><span>{title}</span><i aria-hidden="true" /></summary><div className="acc-body">{children}</div></details>
}

function OfferAccordions({ offer }: { offer: Offer }) {
  return <div className="acc-stack">
    {offer.alternative && <Accordion title="What the alternative costs"><p>{offer.alternative}</p></Accordion>}
    <Accordion title="What we do"><ul>{offer.included.map((item) => <li key={item}>{item}</li>)}</ul></Accordion>
    <Accordion title="Your proof pack"><ul>{offer.proof.map((item) => <li key={item}>{item}</li>)}</ul><p>Your list stays yours. Your proof is yours to keep and inspect.</p></Accordion>
    <Accordion title="What we never do"><ul className="negative">{offer.notIncluded.map((item) => <li key={item}>{item}</li>)}</ul></Accordion>
    <Accordion title="What you supply"><p>{offer.youSupply}</p></Accordion>
  </div>
}

function FlagshipCard({ offer, onNavigate, flagship = false }: { offer: Offer; onNavigate: (hash: string) => void; flagship?: boolean }) {
  const r = RELIEF[offer.slug] || { pain: offer.pain, relief: offer.outcome }
  return <article className={`flag-card ${flagship ? 'is-flagship' : ''}`}>
    <div className="flag-top"><span className="flag-tag">{flagship ? 'Flagship · For schools' : 'For schools'}</span><span className="flag-scope">{offer.scope}</span></div>
    <h3>{offer.name.replace(' Pilot', '')}</h3>
    <p className="flag-pain">{r.pain}</p>
    <p className="flag-relief">{r.relief}</p>
    <div className="flag-price"><div><span>Pilot</span><strong>{offer.pilotDisplay}</strong></div><div><span>Deposit to start</span><b>{offer.depositDisplay}</b></div><div><span>Balance</span><b>On proof</b></div></div>
    <div className="flag-actions">
      <a className="button button-dark" href={`#/start/${offer.slug}`} onClick={() => onNavigate(`#/start/${offer.slug}`)}>Start this pilot</a>
      <a className="outcome-text-link" href="https://wa.me/2347041146044?text=Hello%20VantorCo%2C%20the%20manual%20work%20stuck%20on%20my%20desk%20is%3A%20" target="_blank" rel="noreferrer">Talk on WhatsApp</a>
    </div>
    <OfferAccordions offer={offer} />
  </article>
}

function CatalogPage({ offers, bundle, onNavigate }: { offers: Offer[]; bundle: typeof BUNDLE; onNavigate: (hash: string) => void }) {
  const flagship = offers.find((o) => o.slug === 'admissions') || offers[0]
  const schoolSecond = offers.find((o) => o.slug === 'fee-collection')
  const rest = offers.filter((o) => o.slug !== flagship?.slug && o.slug !== schoolSecond?.slug)
  return <main className="catalog-page">
    <section className="catalog-hero">
      <div className="hero-orb hero-orb-a" aria-hidden="true" />
      <div className="hero-grid" aria-hidden="true" />
      <div className="catalog-hero-copy">
        <h1><span className="hero-line"><span>One flagship.</span></span><span className="hero-line"><span><em>Attended inspections.</em></span></span></h1>
        <p className="outcome-lede">VantorCo is an outcome-delivery company, not a marketplace of everything. Flagship: qualified buyers who actually attend site inspections. Your approval on every batch, proof you own.</p>
      </div>
    </section>
    <section className="outcome-catalog" id="outcomes">
      <div className="flag-grid">
        <article className="flag-card is-flagship">
          <div className="flag-top"><span className="flag-tag">Flagship · Real estate</span><span className="flag-scope">Developers and registered agents</span></div>
          <h3>Attended Inspections</h3>
          <p className="flag-pain">Enquiries come in. Nobody qualifies them. Inspection day, the buyer does not show.</p>
          <p className="flag-relief">Every enquiry answered fast, qualified, booked, reminded, and no-shows recovered. You pay for buyers who attend, not messages sent.</p>
          <div className="flag-price"><div><span>Priced</span><strong>Per attended inspection</strong></div><div><span>Deposit</span><b>Agreed before work</b></div><div><span>Proof</span><b>Attendance ledger</b></div></div>
          <div className="flag-actions">
            <a className="button button-dark" href="https://wa.me/2347041146044?text=Hello%20VantorCo%2C%20we%20sell%20property%20and%20our%20inspection%20problem%20is%3A%20" target="_blank" rel="noreferrer">Talk on WhatsApp</a>
          </div>
          <div className="acc-stack">
            <Accordion title="What the alternative costs"><p>Agencies package ads, listing pages and follow-up at ₦250,000 to ₦950,000 a month. Qualified leads benchmark at ₦5,000 to ₦25,000 each, attended or not. Commission on a sale runs 5 to 10 percent. We price the attended inspection itself, agreed with you before work starts.</p></Accordion>
            <Accordion title="What we do"><ul><li>Enquiries answered and qualified against your criteria</li><li>Inspection slots booked and reminded</li><li>No-shows recovered and rebooked once</li><li>Attendance ledger you own</li></ul></Accordion>
            <Accordion title="What we never do"><ul className="negative"><li>Act as your estate agent or negotiate price</li><li>Hold client money</li><li>Message people who never enquired</li></ul></Accordion>
          </div>
        </article>
        <article className="flag-card">
          <div className="flag-top"><span className="flag-tag">Proof lane · Ecommerce</span><span className="flag-scope">WhatsApp sellers with ad spend</span></div>
          <h3>WhatsApp Recovery</h3>
          <p className="flag-pain">Ads bring enquiries. Chats go silent, carts abandon, COD orders fail at the door.</p>
          <p className="flag-relief">Silent enquiries followed up, abandoned buyers returned, COD confirmed before dispatch. A weekly recovered-revenue ledger.</p>
          <div className="flag-price"><div><span>Priced</span><strong>On recovered paid orders</strong></div><div><span>Deposit</span><b>Agreed before work</b></div><div><span>Proof</span><b>Recovered-revenue ledger</b></div></div>
          <div className="flag-actions">
            <a className="button button-dark" href="https://wa.me/2347041146044?text=Hello%20VantorCo%2C%20we%20sell%20on%20WhatsApp%20and%20our%20recovery%20problem%20is%3A%20" target="_blank" rel="noreferrer">Talk on WhatsApp</a>
          </div>
          <div className="acc-stack">
            <Accordion title="What the alternative costs"><p>Recovery tools charge ₦29,000 to ₦300,000 a month whether orders recover or not. Failed COD deliveries run an estimated 20 to 40 percent by category, and every one burns rider cost twice.</p></Accordion>
            <Accordion title="What we do"><ul><li>Dead enquiries and abandoned carts followed up in approved batches</li><li>COD orders confirmed before rider dispatch</li><li>Opt-outs honoured, consent source stored</li></ul></Accordion>
            <Accordion title="What we never do"><ul className="negative"><li>Message bought or scraped lists</li><li>Discount in your name without approval</li><li>Promise a recovery rate</li></ul></Accordion>
          </div>
        </article>
      </div>
      <div className="also-head"><h2>Schools, third.</h2><p>Termly revenue desk: fewer empty seats, fees in earlier.</p></div>
      <div className="flag-grid">
        {flagship && <FlagshipCard offer={flagship} onNavigate={onNavigate} />}
        {schoolSecond && <FlagshipCard offer={schoolSecond} onNavigate={onNavigate} />}
      </div>
      <a className="bundle-strip" href="#/start/school-bundle" onClick={() => onNavigate('#/start/school-bundle')}>
        <span className="flag-tag">School bundle</span>
        <strong>Admissions plus fee collection, together.</strong>
        <span className="bundle-price">{bundle.pilotDisplay} pilot · {bundle.depositDisplay} deposit</span>
        <span className="outcome-card-cta">Start the bundle</span>
      </a>
      <div className="also-head"><h2>Also available</h2><p>Same approval gate. Same proof. Open only what you need.</p></div>
      <div className="also-list">
        {rest.map((offer) => { const r = RELIEF[offer.slug] || { pain: offer.pain, relief: offer.outcome }; return <details className="acc also-acc" key={offer.slug}>
          <summary><span className="also-name">{offer.name.replace(' Pilot', '')}</span><span className="also-pain">{r.pain}</span><span className="also-price">{offer.pilotDisplay}</span><i aria-hidden="true" /></summary>
          <div className="acc-body also-body">
            <p className="flag-relief">{r.relief}</p>
            <div className="flag-price"><div><span>Pilot</span><strong>{offer.pilotDisplay}</strong></div><div><span>Deposit to start</span><b>{offer.depositDisplay}</b></div><div><span>Scope</span><b>{offer.scope}</b></div></div>
            <div className="flag-actions"><a className="button button-dark" href={`#/start/${offer.slug}`} onClick={() => onNavigate(`#/start/${offer.slug}`)}>Start this pilot</a></div>
            <OfferAccordions offer={offer} />
          </div>
        </details> })}
      </div>
    </section>
    <section className="outcome-how" id="how">
      <div className="outcome-how-head scroll-reveal">
        <h2>Work moves in a loop.<br /><em>You stay in control.</em></h2>
        <p>You buy the outcome from VantorCo. We are accountable for the work, whoever or whatever executes it. Your list and your proof stay yours.</p>
      </div>
      <div className="outcome-steps"><div className="how-progress" aria-hidden="true"><i /></div>
        <article className="outcome-step"><span className="stage-number">01</span><h3>Hand over the list.</h3><p>The enquiries or debtors you already hold.</p></article>
        <article className="outcome-step"><span className="stage-number">02</span><h3>Approve the batch.</h3><p>Nothing sends in your name until you approve it.</p></article>
        <article className="outcome-step"><span className="stage-number">03</span><h3>Receive the proof.</h3><p>Sent, replied, booked, matched. Yours to inspect and keep.</p></article>
      </div>
    </section>
    <section className="outcome-guardrail"><div className="guardrail-giant" aria-hidden="true">PROOF</div><div className="scroll-reveal"><h2>No guarantees.<br /><em>Just visible work.</em></h2></div><p>No enrolment or collection is guaranteed. What is guaranteed is a properly worked list, your approval on every batch, and proof you own. Lists must be ones you lawfully hold.</p></section>
  </main>
}

function DetailPage({ offer, bundle, currencyNote, onNavigate }: { offer: Offer; bundle: typeof BUNDLE; currencyNote: string; onNavigate: (hash: string) => void }) {
  const r = RELIEF[offer.slug] || { pain: offer.pain, relief: offer.outcome }
  return <main className="outcome-page"><div className="outcome-page-inner"><a className="outcome-back" href="#outcomes" onClick={() => onNavigate('#outcomes')}>All outcomes</a><div className="outcome-detail-head"><h1>{offer.name.replace(' Pilot', '')}.</h1><p className="flag-pain">{r.pain}</p><p className="flag-relief">{r.relief}</p><p>{offer.scope} · For {offer.buyer.toLowerCase()}.</p></div><div className="outcome-detail-grid"><div className="outcome-detail-copy"><OfferAccordions offer={offer} />{offer.bundle && <Accordion title="School bundle"><p>Admissions plus fee collection together are {bundle.pilotDisplay}, with a {bundle.depositDisplay} deposit, then {bundle.subDisplay} {bundle.subNote}.</p></Accordion>}</div><aside className="outcome-buybox"><span className="buybox-label">Pilot price</span><strong>{offer.pilotDisplay}</strong><div><span>Deposit to start</span><b>{offer.depositDisplay}</b></div><div><span>Balance</span><b>On proof pack delivery</b></div><div><span>After the pilot</span><b>{offer.subDisplay}</b></div><a className="button button-dark" href={`#/start/${offer.slug}`} onClick={() => onNavigate(`#/start/${offer.slug}`)}>Start this pilot</a><p>{currencyNote} You approve every batch before anything sends in your name. Your list and proof stay yours.</p></aside></div></div></main>
}

function DetailBlock({ title, children }: { title: string; children: React.ReactNode }) { return <section className="detail-block"><h3 className="detail-title">{title}</h3>{children}</section> }

function StartPage({ offer, currencyNote, onNavigate }: { offer: Offer; currencyNote: string; onNavigate: (hash: string) => void }) {
  const [form, setForm] = useState({ name: '', email: '', business: '', role: '', listSize: '', details: '', consent: false })
  const [state, setState] = useState<{ type: 'idle' | 'loading' | 'error' | 'success'; message: string }>({ type: 'idle', message: '' })
  const [promoCode, setPromoCode] = useState(() => { try { return (new URLSearchParams(window.location.search).get('promo') || new URLSearchParams(window.location.hash.split('?')[1] || '').get('promo') || localStorage.getItem('vo_promo') || '').trim().toUpperCase().slice(0, 32) } catch { return '' } })
  const [promo, setPromo] = useState<{ type: 'idle' | 'checking' | 'applied' | 'invalid'; message: string }>({ type: 'idle', message: '' })
  const applyPromo = async (code: string) => {
    const clean = code.trim().toUpperCase()
    if (!clean) { setPromo({ type: 'idle', message: '' }); return }
    setPromo({ type: 'checking', message: 'Checking code…' })
    try {
      const response = await fetch(api('/api/outcomes/promo/validate'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ slug: offer.slug, promoCode: clean }) })
      const data = await response.json()
      if (!response.ok || !data.ok) throw new Error(data.error || 'That promo code is not valid for this pilot.')
      setPromoCode(data.promoCode)
      try { localStorage.setItem('vo_promo', data.promoCode) } catch { /* storage unavailable */ }
      setPromo({ type: 'applied', message: `${data.promoCode} applied: ${data.discountDisplay} off the deposit. You pay ${data.depositDisplay} to start.` })
    } catch (error) {
      setPromo({ type: 'invalid', message: error instanceof Error ? error.message : 'That promo code is not valid for this pilot.' })
    }
  }
  useEffect(() => { if (promoCode) void applyPromo(promoCode) }, [])
  const update = (key: keyof typeof form, value: string | boolean) => setForm((current) => ({ ...current, [key]: value }))
  const submit = async (event: FormEvent) => { event.preventDefault(); setState({ type: 'loading', message: 'Opening secure checkout…' }); try { const response = await fetch(api('/api/outcomes/checkout'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ slug: offer.slug, ...form, promoCode: promo.type === 'applied' ? promoCode : undefined }) }); const data = await response.json(); if (!response.ok || !data.ok) throw new Error(data.error || 'Checkout could not be started.'); sessionStorage.setItem('vo_status', JSON.stringify({ id: data.id, token: data.statusToken })); if (data.checkout_url) { window.location.assign(data.checkout_url); return } setState({ type: 'success', message: `${data.next} Your place is saved.` }) } catch (error) { setState({ type: 'error', message: error instanceof Error ? error.message : 'Checkout could not be started.' }) } }
  return <main className="outcome-page"><div className="outcome-page-inner"><a className="outcome-back" href={`#/outcome/${offer.slug === 'school-bundle' ? 'admissions' : offer.slug}`} onClick={() => onNavigate(`#/outcome/${offer.slug === 'school-bundle' ? 'admissions' : offer.slug}`)}>Back to the outcome</a><div className="outcome-detail-head start-head"><h1>Start the<br /><em>{offer.name}.</em></h1><p>{offer.pilotDisplay} pilot · {offer.depositDisplay} deposit to start · balance on proof pack delivery.</p></div><form className="outcome-intake" onSubmit={submit}><div className="intake-intro"><span>01</span><h2>Tell us about the list.</h2><p>We use this to confirm the pilot fits the work you already hold.</p></div><label>Your name<input required value={form.name} onChange={(e) => update('name', e.target.value)} autoComplete="name" /></label><label>Email for checkout and proof pack<input required type="email" value={form.email} onChange={(e) => update('email', e.target.value)} autoComplete="email" /></label><label>School or business name<input required value={form.business} onChange={(e) => update('business', e.target.value)} autoComplete="organization" /></label><label>Your role<input value={form.role} onChange={(e) => update('role', e.target.value)} placeholder="Proprietor, owner, partner" /></label><label>Roughly how many names are on the list?<input value={form.listSize} onChange={(e) => update('listSize', e.target.value)} placeholder="About 80 parents" /></label><label className="full-field">Your list, and how you handle it today<textarea required minLength={40} value={form.details} onChange={(e) => update('details', e.target.value)} placeholder="What list do you hold, where did it come from, and who follows up today?" /></label><div className="promo-field full-field"><label>Promo code, if you have one<input value={promoCode} onChange={(e) => { setPromoCode(e.target.value.toUpperCase()); setPromo({ type: 'idle', message: '' }) }} placeholder="From an ad or WhatsApp message" autoComplete="off" /></label><button type="button" className="button button-quiet promo-apply" onClick={() => void applyPromo(promoCode)} disabled={promo.type === 'checking' || !promoCode.trim()}>{promo.type === 'checking' ? 'Checking…' : 'Apply'}</button>{promo.message && <p className={`promo-message ${promo.type}`} role={promo.type === 'invalid' ? 'alert' : 'status'}>{promo.message}</p>}</div><label className="outcome-consent full-field"><input type="checkbox" checked={form.consent} onChange={(e) => update('consent', e.target.checked)} required /><span>I understand the approval gate: nothing sends in my name, and no money decision is made, until I approve it. My list is one I lawfully hold.</span></label>{state.message && <p className={`outcome-message ${state.type}`} role={state.type === 'error' ? 'alert' : 'status'}>{state.message}</p>}<button className="button button-dark full-field" disabled={state.type === 'loading'}>{state.type === 'loading' ? 'Opening checkout…' : 'Pay deposit and start'}</button><p className="intake-note full-field">{currencyNote}</p></form></div></main>
}

function StatusPage({ onNavigate }: { onNavigate: (hash: string) => void }) {
  const saved = useMemo(() => { try { return JSON.parse(sessionStorage.getItem('vo_status') || 'null') as { id?: string; token?: string } | null } catch { return null } }, [])
  const params = new URLSearchParams(window.location.hash.split('?')[1] || '')
  const id = params.get('id') || saved?.id; const token = params.get('token') || saved?.token
  useEffect(() => {
    // M5: keep the buyer token out of the address bar and history after
    // first load; it lives in sessionStorage for this tab only.
    if (id && token) {
      try { sessionStorage.setItem('vo_status', JSON.stringify({ id, token })) } catch { /* storage unavailable */ }
      if (params.get('token')) window.history.replaceState(null, '', `${window.location.pathname}#/status`)
    }
  }, [])
  const [entry, setEntry] = useState<any>(null); const [error, setError] = useState(''); const [loading, setLoading] = useState(true)
  const refresh = async () => { if (!id || !token) { setLoading(false); return } setLoading(true); try { const response = await fetch(api(`/api/outcomes/status?id=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}`)); const data = await response.json(); if (!response.ok || !data.ok) throw new Error(data.error || 'Could not load your pilot.'); setEntry(data.entry); setError('') } catch (e) { setError(e instanceof Error ? e.message : 'Could not load your pilot.') } finally { setLoading(false) } }
  useEffect(() => { void refresh() }, [])
  const decide = async (decision: string) => { const response = await fetch(api('/api/outcomes/approve'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, token, decision }) }); const data = await response.json(); if (!response.ok || !data.ok) { setError(data.error || 'Could not record your decision.'); return } setEntry(data.entry) }
  const resume = async () => { const response = await fetch(api('/api/outcomes/checkout/resume'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, token }) }); const data = await response.json(); if (data.checkout_url) window.location.assign(data.checkout_url); else setError(data.error || 'Checkout could not be opened.') }
  return <main className="outcome-page"><div className="outcome-page-inner"><a className="outcome-back" href="#/" onClick={() => onNavigate('#/')}>Marketplace</a><div className="outcome-detail-head"><h1>Your pilot,<br /><em>in motion.</em></h1><p>Agent working, your approval, proof uploaded. This page is your dashboard.</p></div>{loading ? <div className="outcome-state">Loading your pilot…</div> : error ? <div className="outcome-state error" role="alert">{error}<button className="button button-dark" onClick={refresh}>Try again</button></div> : !entry ? <div className="outcome-state">No pilot found on this device yet.<button className="button button-dark" onClick={() => onNavigate('#outcomes')}>Choose an outcome</button></div> : <div className="status-layout"><section className="status-main"><div className="status-top"><span className="status-pill">{entry.statusLabel}</span><button className="outcome-refresh" onClick={refresh}>Refresh</button></div><h2>{entry.offerName}</h2><p>{entry.business} · pilot {entry.pilotDisplay} · deposit {entry.depositDisplay}</p><div className="status-track">{['In queue', 'Agent working', 'Your approval', 'Proof uploaded'].map((label, index) => <div className={index <= (entry.status === 'queued' ? 0 : entry.status === 'agent_working' || entry.status === 'needs_info' ? 1 : entry.status === 'awaiting_approval' || entry.status === 'rejected_by_user' ? 2 : 3) ? 'on' : ''} key={label}><b>0{index + 1}</b>{label}</div>)}</div>{(entry.status === 'awaiting_payment' || entry.status === 'payment_failed') && <div className="status-callout"><h3>Deposit not paid yet.</h3><p>Your pilot starts once the deposit is verified.</p><button className="button button-dark" onClick={resume}>Pay deposit now</button></div>}{entry.preparedBatch && <div className="status-callout"><h3>Prepared for your approval: {entry.preparedBatch.title}</h3><p>{entry.preparedBatch.summary}</p>{entry.status === 'awaiting_approval' && <div className="status-actions"><button className="button button-dark" onClick={() => decide('approve')}>Approve this batch</button><p className="demo-approve-note">Demo only. In a real pilot, nothing sends until you tap this.</p><button className="button button-quiet" onClick={() => decide('reject')}>Reject</button></div>}</div>}<h3 className="proof-heading">Proof</h3>{entry.proof?.length ? entry.proof.map((proof: any) => <article className="proof-row" key={`${proof.title}-${proof.uploadedAt}`}><b>{proof.title}</b><span>{new Date(proof.uploadedAt).toLocaleString()}</span><p>{proof.detail}</p>{proof.link && <a href={proof.link} target="_blank" rel="noreferrer">Open proof</a>}</article>) : <p className="outcome-state small">No proof uploaded yet. It lands here as work is done.</p>}</section></div>}</div></main>
}

function OperatorPage() {
  const [key, setKey] = useState(''); const [entries, setEntries] = useState<any[]>([]); const [message, setMessage] = useState('')
  const load = async (event: FormEvent) => { event.preventDefault(); setMessage('Loading queue…'); try { const response = await fetch(api('/api/outcomes/operator/queue'), { headers: { 'x-operator-key': key } }); const data = await response.json(); if (!response.ok || !data.ok) throw new Error(data.error || 'Could not load the queue.'); setEntries(data.entries); setMessage('') } catch (e) { setMessage(e instanceof Error ? e.message : 'Could not load the queue.') } }
  const update = async (id: string, payload: Record<string, unknown>) => { const response = await fetch(api('/api/outcomes/operator/update'), { method: 'POST', headers: { 'content-type': 'application/json', 'x-operator-key': key }, body: JSON.stringify({ id, ...payload }) }); const data = await response.json(); setMessage(response.ok && data.ok ? `Saved. Status: ${data.entry.statusLabel}` : data.error || 'Update failed.') }
  return <main className="outcome-page"><div className="outcome-page-inner"><div className="outcome-detail-head"><h1>Operator<br /><em>queue.</em></h1><p>Human fallback for the same approval-gated workflow used by MCP.</p></div><form className="operator-login" onSubmit={load}><label>Agent credential<input type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" placeholder="vant_agent_…" /></label><button className="button button-dark">Load queue</button>{message && <p role="alert">{message}</p>}</form><div className="operator-list">{entries.map((entry) => <article className="operator-entry" key={entry.id}><div><h3>{entry.offerName} · {entry.business}</h3><p>{entry.name} · {entry.email}</p><details><summary>Buyer details</summary><p>{entry.details}</p></details></div><div className="operator-actions"><button className="button button-dark" onClick={() => update(entry.id, { status: 'agent_working', note: 'Your operator is working your list now.' })}>Mark working</button><button className="button button-quiet" onClick={() => update(entry.id, { status: 'awaiting_approval', preparedBatch: { title: 'Prepared batch', summary: 'Prepared for your approval.', count: null } })}>Prepare approval</button></div></article>)}</div></div></main>
}
