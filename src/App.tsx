import type { ReactNode } from 'react'
import './styles.css'
import { DeskRouter } from './desk'
import { OutcomesPage } from './outcomes'

const clientProjects = [
  ['The Interior Genie', 'Interior design', 'https://opnr-preview.pages.dev/interior-genie'],
  ['Tarom', 'Luxury apartments', 'https://opnr-preview.pages.dev/tarom-luxury'],
  ['Bryan Autos', 'Automotive', 'https://opnr-preview.pages.dev/bryan-autos'],
  ['Leadway Property', 'Property development & interiors', 'https://opnr-preview.pages.dev/leadway-property'],
  ['Royal Autos', 'Automotive', 'https://opnr-preview.pages.dev/royal-autos'],
  ['Armany Autos', 'Automotive', 'https://opnr-preview.pages.dev/armany-autos'],
  ['Buy & Drive', 'Automotive', 'https://opnr-preview.pages.dev/buyanddrive'],
  ['CarsByKay', 'Automotive', 'https://opnr-preview.pages.dev/carsbykay'],
  ['Jeff Autos', 'Automotive', 'https://opnr-preview.pages.dev/jeffautos'],
  ['Kingford Homes', 'Real estate', 'https://opnr-preview.pages.dev/kingfordhomes'],
  ["Jaja's Empire", 'Film & media', 'https://opnr-preview.pages.dev/jajasempire'],
  ['Sorec Properties', 'Real estate', 'https://opnr-preview.pages.dev/sorec-properties'],
  ['Weiss Properties', 'Real estate', 'https://opnr-preview.pages.dev/weissprops'],
  ['W Motors', 'Automotive', 'https://opnr-preview.pages.dev/wmotors'],
  ['Viva Bella', 'Interior design', 'https://opnr-preview.pages.dev/vivabella'],
  ['Motion Metal', 'Automotive', 'https://opnr-preview.pages.dev/motionmetal'],
]

const flagshipProjects = [
  ['Dropimus', 'Engineering product · Live', '01', 'https://dropimus.com/'],
  ['Vesper', 'Engineering product · Live', '02', 'https://vesper-scar.pages.dev/'],
  ['DeptPay', 'Engineering product · Live', '03', 'https://deptpay.futo.edu.ng/'],
  ['MoviePal', 'E-commerce platform · Live', '04', 'https://moviepal-app.pages.dev/'],
  ['iTradeX', 'Engineering case study', '05', '/work/itradex'],
]

const Arrow = () => <span className="arrow" aria-hidden="true">↗</span>
const Mark = () => <span className="mark" aria-hidden="true"><i /><i /><i /></span>

/* Proof sits below the outcomes marketplace on the homepage: the offer leads,
   the engineering record supports it. */
function ProofSections() {
  return (
    <>
      <section className="work-section" id="work">
        <div className="section-intro">
          <p className="eyebrow">Proof of work</p>
          <h2>Built, shipped, <em>live.</em></h2>
          <p>Products and platforms engineered around real operational problems. The same standard runs every outcome pilot.</p>
        </div>
        <div className="work-list">
          {flagshipProjects.map(([name, type, number, href]) => (
            <a
              className="work-row work-row-link"
              href={href}
              key={name}
              {...(href.startsWith('http') ? { target: '_blank', rel: 'noreferrer' } : {})}
            >
              <span className="work-number">{number}</span>
              <span className="work-name">{name}</span>
              <span className="work-type">{type}</span>
              <Arrow />
            </a>
          ))}
        </div>
      </section>

      <section className="clients-section" id="clients">
        <div className="client-heading">
          <div>
            <p className="eyebrow">Client websites</p>
            <h2>Digital experiences <em>built for businesses.</em></h2>
          </div>
          <p>A compact selection of websites delivered across interiors, property, automotive and media.</p>
        </div>
        <div className="client-list">
          {clientProjects.map(([name, category, href]) => (
            <div className="client-row" key={name}>
              <a className="client-name" href={href} target="_blank" rel="noreferrer">{name}</a>
              <span className="client-category">{category}</span>
              <a className="client-view" href={href} target="_blank" rel="noreferrer">View website <Arrow /></a>
            </div>
          ))}
        </div>
      </section>

      <section className="contact-section" id="contact">
        <div className="contact-top">
          <Mark />
          <span>VantorCo</span>
        </div>
        <div className="contact-content">
          <p className="eyebrow">Start a conversation</p>
          <h2>Tell us where work <em>gets stuck.</em></h2>
          <p>Not sure which outcome fits? Describe the list sitting on your desk and we will point you to the right pilot, or say plainly if none fits.</p>
          <a className="button button-light" href="mailto:bigvik.dev@gmail.com">bigvik.dev@gmail.com <Arrow /></a>
        </div>
        <div className="contact-foot">
          <span>Built by Victor Uko · Founder &amp; Full-Stack Engineer, VantorCo.</span>
          <div>
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
          </div>
        </div>
      </section>
    </>
  )
}

function App() {
  const path = window.location.pathname
  if (path === '/desk' || path.startsWith('/invoice/')) return <DeskRouter />
  if (path === '/privacy' || path === '/terms') return <LegalPage type={path.slice(1) as 'privacy' | 'terms'} />
  if (path === '/contact') return <ContactPage />
  if (path === '/work/itradex') return <ItradeXPage />
  /* Outcomes-first: the marketplace is the homepage. /outcomes keeps working
     as the same surface without the proof sections. */
  if (path === '/outcomes' || path === '/outcomes/') return <OutcomesPage />
  return <OutcomesPage proof={<ProofSections />} />
}

function RouteShell({ children }: { children: ReactNode }) {
  return (
    <div className="route-shell">
      <header className="route-nav">
        <a className="brand" href="/"><Mark /><span>VantorCo</span></a>
        <a className="text-link" href="/">← Back to home</a>
      </header>
      {children}
      <footer className="route-footer">VantorCo · Buy the outcome. Approve the work.</footer>
    </div>
  )
}

function ContactPage() {
  return (
    <RouteShell>
      <main className="route-main">
        <p className="eyebrow">Start a conversation</p>
        <h1>Tell us where your<br /><em>business gets stuck.</em></h1>
        <p className="route-intro">We would like to understand how your business operates, what is creating unnecessary friction and where better systems could make a difference.</p>
        <form className="contact-form" action="mailto:bigvik.dev@gmail.com" method="post" encType="text/plain">
          <label>Full name<input name="full_name" required /></label>
          <label>Business name<input name="business_name" required /></label>
          <label>Work email<input type="email" name="email" required /></label>
          <label>Business type<input name="business_type" /></label>
          <label className="full-field">What would you like to improve?<textarea name="improvement_goal" rows={5} required /></label>
          <button className="button button-dark" type="submit">Send enquiry <Arrow /></button>
        </form>
        <p className="form-note">Submitted information is used only to respond to your enquiry. Read our <a href="/privacy">privacy policy</a>.</p>
      </main>
    </RouteShell>
  )
}

function ItradeXPage() {
  return (
    <RouteShell>
      <main className="case-study-main">
        <div className="case-study-top">
          <p className="eyebrow">Engineering case study · Private project</p>
          <span>VantorCo / Work 05</span>
        </div>
        <h1>AI-assisted<br /><em>trading intelligence.</em></h1>
        <p className="case-study-intro">iTradeX is an AI-powered trading journal that interprets trading screenshots and generates personalised feedback to help traders review decisions and recognise patterns.</p>
        <div className="case-study-grid">
          <section>
            <p className="eyebrow">The product</p>
            <p>iTradeX turns a trader’s visual record into a repeatable review practice: upload a screenshot, receive structured feedback, and build a history of decisions over time.</p>
          </section>
          <section>
            <p className="eyebrow">Engineering contributions</p>
            <ul>
              <li>FastAPI backend</li>
              <li>PostgreSQL data layer</li>
              <li>Vision AI integration</li>
              <li>Image processing workflows</li>
              <li>Trading journal and analysis history</li>
            </ul>
          </section>
        </div>
        <div className="case-study-footer">
          <span>Founder &amp; Full-Stack Engineer</span>
          <span>Private codebase · Case study available</span>
          <a className="button button-dark" href="mailto:bigvik.dev@gmail.com?subject=iTradeX%20case%20study">Request the case study <Arrow /></a>
        </div>
      </main>
    </RouteShell>
  )
}

function LegalPage({ type }: { type: 'privacy' | 'terms' }) {
  const privacy = type === 'privacy'
  return (
    <RouteShell>
      <main className="route-main legal">
        <p className="eyebrow">VantorCo / {privacy ? 'Privacy' : 'Terms'}</p>
        <h1>{privacy ? <>Privacy, by<br /><em>design.</em></> : <>Clear terms for<br /><em>clear work.</em></>}</h1>
        <p className="route-intro">{privacy
          ? 'This page explains what information VantorCo may receive when you contact us and how we use it.'
          : 'These terms describe the basis on which VantorCo provides information and services through this website.'}</p>
        <div className="legal-copy">
          <h2>{privacy ? 'Information we receive' : 'Using this website'}</h2>
          <p>We collect information you choose to provide, such as your name, business details, email address and the contents of your enquiry. We use it to understand your request and respond to you.</p>
          <h2>{privacy ? 'How we handle it' : 'Our services'}</h2>
          <p>We minimise access to enquiry information and do not sell it. Any future service engagement will be governed by separate written terms that set out scope, ownership, confidentiality and responsibilities.</p>
          <h2>{privacy ? 'Questions' : 'Contact'}</h2>
          <p>For questions about this page, contact <a href="mailto:bigvik.dev@gmail.com">bigvik.dev@gmail.com</a>.</p>
        </div>
      </main>
    </RouteShell>
  )
}

export default App
