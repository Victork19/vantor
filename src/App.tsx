import { useEffect, useState, type ReactNode } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import './styles.css'
import './typing-fix.css'
import { DeskRouter } from './desk'
import { OutcomesPage } from './outcomes'

gsap.registerPlugin(ScrollTrigger)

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
  ['Dropimus', 'Engineering product', '01', 'https://dropimus.com/'],
  ['Vesper', 'Engineering product', '02', 'https://vesper-scar.pages.dev/'],
  ['DeptPay', 'Engineering product', '03', 'https://deptpay.futo.edu.ng/'],
  ['MoviePal', 'E-commerce platform · Live', '04', 'https://moviepal-app.pages.dev/'],
  ['iTradeX', 'Engineering case study', '05', ''],
]

const Arrow = () => <span className="arrow" aria-hidden="true">↗</span>
const Mark = () => <span className="mark" aria-hidden="true"><i /><i /><i /></span>

function App() {
  const path = window.location.pathname
  if (path === '/outcomes' || path === '/outcomes/') return <OutcomesPage />
  if (path === '/desk' || path.startsWith('/invoice/')) return <DeskRouter />
  if (path === '/privacy' || path === '/terms') return <LegalPage type={path.slice(1) as 'privacy' | 'terms'} />
  if (path === '/contact') return <ContactPage />
  if (path === '/work/itradex') return <ItradeXPage />

  const [menu, setMenu] = useState(false)
  const [openProject, setOpenProject] = useState(0)

  useEffect(() => {
    let cancelled = false
    const primary = document.querySelector<HTMLElement>('.typed-line-primary')
    const secondary = document.querySelector<HTMLElement>('.typed-line-secondary')
    if (!primary || !secondary) return

    const type = async (element: HTMLElement, text: string, delay: number) => {
      element.textContent = ''
      element.style.width = 'auto'
      await new Promise((resolve) => window.setTimeout(resolve, delay))
      for (let index = 1; index <= text.length; index += 1) {
        if (cancelled) return
        element.textContent = text.slice(0, index)
        await new Promise((resolve) => window.setTimeout(resolve, 52))
      }
    }

    void (async () => {
      await type(primary, 'OPERATIONS / IN MOTION', 700)
      await type(secondary, 'FROM FRICTION / TO FLOW', 260)
    })()

    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const context = gsap.context(() => {
      gsap.from('.hero-reveal', { y: 34, opacity: 0, duration: 1, stagger: .12, ease: 'power3.out', delay: .1 })
      gsap.utils.toArray<HTMLElement>('.reveal').forEach((element) => {
        gsap.from(element, { y: 28, opacity: 0, duration: .8, ease: 'power3.out', scrollTrigger: { trigger: element, start: 'top 84%' } })
      })
      gsap.from('.work-row', { x: -80, opacity: 0, duration: .8, stagger: .12, ease: 'power3.out', scrollTrigger: { trigger: '.work-list', start: 'top 76%' } })
      gsap.from('.approach-step', { x: 50, opacity: 0, duration: .7, stagger: .14, ease: 'power3.out', scrollTrigger: { trigger: '.approach-steps', start: 'top 78%' } })
      gsap.to('.hero-mark', { y: -24, ease: 'none', scrollTrigger: { trigger: '.hero-new', start: 'top top', end: 'bottom top', scrub: 1 } })
      gsap.to('.work-index', { yPercent: -18, ease: 'none', scrollTrigger: { trigger: '.work-section', start: 'top bottom', end: 'bottom top', scrub: true } })
    })
    return () => context.revert()
  }, [])

  return <div className="site-shell">
    <header className={`nav ${menu ? 'menu-open' : ''}`}>
      <a className="brand" href="#top"><Mark /><span>VANTOR</span></a>
      <nav className="nav-links" aria-label="Primary navigation"><a href="/outcomes/">Outcomes</a><a href="#work" onClick={() => setMenu(false)}>Work</a><a href="#approach" onClick={() => setMenu(false)}>Approach</a><a href="#clients" onClick={() => setMenu(false)}>Websites</a></nav>
      <a className="nav-cta" href="#contact">Start a conversation <Arrow /></a>
      <button className="menu-toggle" onClick={() => setMenu(!menu)} aria-expanded={menu}>{menu ? 'Close' : 'Menu'}</button>
    </header>

    <main id="top">
      <section className="hero-new"><div className="hero-content"><p className="eyebrow hero-reveal">Intelligent business systems</p><h1 className="hero-reveal">Make the moving parts of your business <em>work together.</em></h1><p className="hero-lede hero-reveal">VANTOR designs and operates the software, workflows and automations that make a complex business easier to run.</p><div className="hero-actions hero-reveal"><a className="button button-dark" href="#work">See the work <Arrow /></a><a className="text-link" href="#approach">How we work <Arrow /></a></div></div><div className="hero-mark" aria-hidden="true"><span className="typed-graphic"><span className="typed-line typed-line-primary">OPERATIONS / IN MOTION</span><span className="typed-line typed-line-secondary">FROM FRICTION / TO FLOW</span><span className="typed-cursor">SYSTEM READY_</span></span></div><div className="hero-footer hero-reveal"><span>BUILD · OPERATE · EVOLVE</span><span>Independent systems studio</span><span>Scroll to explore ↓</span></div></section>

      <section className="work-section" id="work"><div className="section-intro reveal"><p className="eyebrow">Flagship engineering</p><h2>Depth you can<br /><em>see and use.</em></h2><p>Products and platforms engineered around real operational problems.</p></div><div className="work-list">{flagshipProjects.map(([name, type, number, href], index) => href ? <a className="work-row work-row-link" href={href} target="_blank" rel="noreferrer" key={name}><span className="work-number">{number}</span><span className="work-name">{name}</span><span className="work-type">{type} · Live</span><Arrow /></a> : <div className="work-item" key={name}><button className={`work-row ${openProject === index ? 'active' : ''}`} aria-expanded={openProject === index} onClick={() => setOpenProject(openProject === index ? -1 : index)}><span className="work-number">{number}</span><span className="work-name">{name}</span><span className="work-type">{type} · Private</span><Arrow /></button>{openProject === index && <div className="work-detail"><span>Private case study</span><span>Repository access is restricted.</span><a href="/work/itradex">Read case study <Arrow /></a></div>}</div>)}</div><div className="work-index" aria-hidden="true">V</div></section>

      <section className="approach-section" id="approach"><div className="section-intro reveal"><p className="eyebrow">The approach</p><h2>Less friction.<br /><em>More momentum.</em></h2></div><div className="approach-steps">{[['Understand', 'We start with how the business actually works.'], ['Engineer', 'We build the connective tissue that makes the work move.'], ['Operate', 'We stay close enough to keep the system useful as things change.']].map(([title, copy], index) => <article className="approach-step reveal" key={title}><span>0{index + 1}</span><h3>{title}</h3><p>{copy}</p></article>)}</div></section>

      <section className="clients-section" id="clients"><div className="client-heading reveal"><div><p className="eyebrow">Client websites</p><h2>Digital experiences<br /><em>built for businesses.</em></h2></div><p>A compact selection of websites delivered across interiors, property, automotive and media.</p></div><div className="client-list">{clientProjects.map(([name, category, href]) => <div className="client-row reveal" key={name}><a className="client-name" href={href} target="_blank" rel="noreferrer">{name}</a><span className="client-category">{category}</span><a className="client-view" href={href} target="_blank" rel="noreferrer">View website <Arrow /></a></div>)}</div></section>

      <section className="contact-section" id="contact"><div className="contact-top"><Mark /><span>VANTOR / SYSTEMS STUDIO</span></div><div className="contact-content"><p className="eyebrow">Start a conversation</p><h2>Make your business<br /><em>easier to run.</em></h2><p>Tell us where work gets stuck and what you want the business to do better.</p><a className="button button-light" href="mailto:bigvik.dev@gmail.com">bigvik.dev@gmail.com <Arrow /></a></div></section>
    </main>
    <footer className="footer"><a className="brand" href="#top"><Mark /><span>VANTOR</span></a><span>Built by Victor Uko · Founder &amp; Full-Stack Engineer, VANTOR.</span><div><a href="/privacy">Privacy</a><a href="/terms">Terms</a></div></footer>
  </div>
}

function RouteShell({ children }: { children: ReactNode }) { return <div className="route-shell"><header className="route-nav"><a className="brand" href="/"><Mark /><span>VANTOR</span></a><a className="text-link" href="/">← Back to home</a></header>{children}<footer className="route-footer">VANTOR / INTELLIGENT BUSINESS SYSTEMS</footer></div> }

function ContactPage() { return <RouteShell><main className="route-main"><p className="eyebrow">Start a conversation</p><h1>Tell us where your<br /><em>business gets stuck.</em></h1><p className="route-intro">We would like to understand how your business operates, what is creating unnecessary friction and where better systems could make a difference.</p><form className="contact-form" action="mailto:bigvik.dev@gmail.com" method="post" encType="text/plain"><label>Full name<input name="full_name" required /></label><label>Business name<input name="business_name" required /></label><label>Work email<input type="email" name="email" required /></label><label>Business type<input name="business_type" /></label><label className="full-field">What would you like to improve?<textarea name="improvement_goal" rows={5} required /></label><button className="button button-dark" type="submit">Send enquiry <Arrow /></button></form><p className="form-note">Submitted information is used only to respond to your enquiry. Read our <a href="/privacy">privacy policy</a>.</p></main></RouteShell> }

function ItradeXPage() {
  return <RouteShell><main className="case-study-main"><div className="case-study-top"><p className="eyebrow">Engineering case study · Private project</p><span>VANTOR / WORK 04</span></div><h1>AI-assisted<br /><em>trading intelligence.</em></h1><p className="case-study-intro">iTradeX is an AI-powered trading journal that interprets trading screenshots and generates personalised feedback to help traders review decisions and recognise patterns.</p><div className="case-study-grid"><section><p className="eyebrow">The product</p><p>iTradeX turns a trader’s visual record into a repeatable review practice: upload a screenshot, receive structured feedback, and build a history of decisions over time.</p></section><section><p className="eyebrow">Engineering contributions</p><ul><li>FastAPI backend</li><li>PostgreSQL data layer</li><li>Vision AI integration</li><li>Image processing workflows</li><li>Trading journal and analysis history</li></ul></section></div><div className="case-study-footer"><span>Founder &amp; Full-Stack Engineer</span><span>Private codebase · Case study available</span><a className="button button-dark" href="mailto:bigvik.dev@gmail.com?subject=iTradeX%20case%20study">Request the case study <Arrow /></a></div></main></RouteShell>
}

function LegalPage({ type }: { type: 'privacy' | 'terms' }) { const privacy = type === 'privacy'; return <RouteShell><main className="route-main legal"><p className="eyebrow">VANTOR / {privacy ? 'PRIVACY' : 'TERMS'}</p><h1>{privacy ? <>Privacy, by<br /><em>design.</em></> : <>Clear terms for<br /><em>clear work.</em></>}</h1><p className="route-intro">{privacy ? 'This page explains what information VANTOR may receive when you contact us and how we use it.' : 'These terms describe the basis on which VANTOR provides information and services through this website.'}</p><div className="legal-copy"><h2>{privacy ? 'Information we receive' : 'Using this website'}</h2><p>We collect information you choose to provide, such as your name, business details, email address and the contents of your enquiry. We use it to understand your request and respond to you.</p><h2>{privacy ? 'How we handle it' : 'Our services'}</h2><p>We minimise access to enquiry information and do not sell it. Any future service engagement will be governed by separate written terms that set out scope, ownership, confidentiality and responsibilities.</p><h2>{privacy ? 'Questions' : 'Contact'}</h2><p>For questions about this page, contact <a href="mailto:bigvik.dev@gmail.com">bigvik.dev@gmail.com</a>.</p></div></main></RouteShell> }

export default App
