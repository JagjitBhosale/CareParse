import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { LazyMotion, domAnimation, MotionConfig } from 'motion/react'
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  CirclePlay,
  Github,
  Menu,
  ShieldCheck,
  X,
  LoaderCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { Brand } from '../layouts/Shell'
import { api, setToken, errorText } from '../services/api'
import { DocumentDemo, Waves } from './DocumentDemo'
import { Pipeline, Architecture, Features } from './Workflow'
import { ProductTour, AssistantDemo } from './Tour'
import './landing.css'

const source = 'https://github.com/JagjitBhosale/CareParse'
const sections = [
  ['Features', 'features'],
  ['How It Works', 'how-it-works'],
  ['Architecture', 'architecture'],
] as const
function Source({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <a className={className} href={source} target="_blank" rel="noopener noreferrer">
      <Github />
      {children}
    </a>
  )
}
export default function Landing({ done }: { done: () => void }) {
  const [busy, working] = useState(false)
  const [menu, open] = useState(false)
  useEffect(() => {
    const previousTitle = document.title
    document.title = 'CareParse · Clinical document intelligence'
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') open(false)
    }
    window.addEventListener('keydown', close)
    const anchor = document.getElementById(location.hash.slice(1))
    if (anchor) anchor.scrollIntoView({ behavior: 'instant' })
    return () => {
      document.title = previousTitle
      window.removeEventListener('keydown', close)
    }
  }, [])
  async function demo() {
    if (busy) return
    open(false)
    working(true)
    try {
      const r = await api.post('/auth/demo', {}, { timeout: 75000 })
      setToken(r.data.token)
      window.scrollTo({ top: 0, behavior: 'instant' })
      done()
    } catch (e) {
      toast.error('Could not open the demo', { description: errorText(e) })
      working(false)
    }
  }
  const demoButton = (label: string, compact = false) => (
    <button
      type="button"
      className="cp-btn cp-main"
      onClick={() => void demo()}
      disabled={busy}
      aria-busy={busy}
    >
      {busy ? (
        <>
          <LoaderCircle className="cp-spin" />
          Opening…
        </>
      ) : (
        <>
          {label}
          {compact ? <ArrowUpRight /> : <ArrowRight />}
        </>
      )}
    </button>
  )
  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion="user">
        <div className="cp-landing" id="top">
          <header className="cp-header">
            <div className="cp-wrap cp-bar">
              <div
                onClick={() => {
                  open(false)
                  window.scrollTo({ top: 0 })
                }}
              >
                <Brand />
              </div>
              <nav
                id="cp-menu"
                className={menu ? 'cp-nav cp-open' : 'cp-nav'}
                aria-label="Main"
                onClick={() => open(false)}
              >
                {sections.map(([title, id]) => (
                  <a key={id} href={'#' + id}>
                    {title}
                  </a>
                ))}
                <Source>GitHub</Source>
                <Link to="/signin" className="cp-mobile-signin">
                  Sign In
                </Link>
              </nav>
              <div className="cp-actions">
                <Link className="cp-signin" to="/signin">
                  Sign In
                </Link>
                {demoButton('Explore Demo', true)}
                <button
                  className="cp-menu"
                  aria-label={menu ? 'Close menu' : 'Open menu'}
                  aria-controls="cp-menu"
                  aria-expanded={menu}
                  onClick={() => open(!menu)}
                >
                  {menu ? <X /> : <Menu />}
                </button>
              </div>
            </div>
          </header>
          <main onClick={() => menu && open(false)}>
            <section className="cp-hero" aria-labelledby="cp-title">
              <Waves />
              <div className="cp-wrap cp-hero-grid">
                <div className="cp-copy">
                  <div className="cp-kicker">
                    <Activity /> Clinical document intelligence
                  </div>
                  <h1 id="cp-title">
                    From Clinical
                    <br /> Documents to
                    <br /> <span>Actionable Insights.</span>
                  </h1>
                  <p>
                    Turn medical PDFs and scans into structured patient records. Verify findings
                    against the original page and manage referrals in one workspace.
                  </p>
                  <div className="cp-buttons">
                    {demoButton('Explore Live Demo')}
                    <a className="cp-btn cp-secondary" href="#how-it-works">
                      <CirclePlay /> See How It Works
                    </a>
                  </div>
                  <div className="cp-data">
                    <ShieldCheck /> Synthetic data only <span /> Simulated AI <span /> No sign-up
                    required
                  </div>
                </div>
                <DocumentDemo />
              </div>
            </section>
            <Pipeline />
            <ProductTour />
            <AssistantDemo />
            <Features />
            <Architecture />
            <section className="cp-final">
              <Waves gradient="cp-finish" />
              <div className="cp-wrap">
                <h2>Experience CareParse in Action.</h2>
                <p>Explore a shared workspace with fictional patients and sample reports.</p>
                <div className="cp-buttons">
                  {demoButton('Explore Demo Workspace')}
                  <Source className="cp-btn cp-secondary">View Source Code</Source>
                </div>
              </div>
            </section>
          </main>
          <footer
            className="cp-wrap cp-footer"
            onClick={(event) => {
              if ((event.target as Element).closest('.brand')) window.scrollTo({ top: 0 })
            }}
          >
            <Brand />
            <span>For training with synthetic data only.</span>
            <a href="#product-tour">Product tour</a>
            <a href="#assistant-demo">Try the assistant</a>
            <Link to="/signin">Sign In</Link>
            <a href="/landing-notices.txt" target="_blank" rel="noreferrer">
              Licenses
            </a>
          </footer>
        </div>
      </MotionConfig>
    </LazyMotion>
  )
}
