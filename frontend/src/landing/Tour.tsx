import { useRef, useState } from 'react'
import { m, useReducedMotion, useScroll, useMotionValueEvent } from 'motion/react'
import {
  LayoutDashboard,
  FileUp,
  ClipboardCheck,
  ContactRound,
  MessageSquareText,
  Waypoints,
  Maximize2,
  X,
  ArrowUpRight,
  FileText,
  Sparkles,
  Check,
  ChevronRight,
} from 'lucide-react'
import { Heading } from './Workflow'

const screens = [
  [
    'overview',
    'Overview',
    LayoutDashboard,
    'See recent uploads, pending reviews and active referrals at a glance.',
  ],
  [
    'upload',
    'Document upload',
    FileUp,
    'Choose the patient, confirm the file contains synthetic data and follow its progress.',
  ],
  [
    'review',
    'Clinical review',
    ClipboardCheck,
    'Compare extracted findings with the source PDF before you verify, correct or reject them.',
  ],
  [
    'patient',
    'Patient record',
    ContactRound,
    'Find approved results, supporting documents and referral history together.',
  ],
  [
    'assistant',
    'AI assistant',
    MessageSquareText,
    'Ask about one patient and follow citations back to the original pages.',
  ],
  [
    'referrals',
    'Referrals',
    Waypoints,
    'Follow each handoff and see which referrals need more information.',
  ],
] as const

export function ProductTour() {
  const area = useRef<HTMLElement>(null)
  const modal = useRef<HTMLDialogElement>(null)
  const [active, set] = useState(0)
  const [zoom, setZoom] = useState(0)
  const reduced = useReducedMotion()
  const { scrollYProgress } = useScroll({ target: area, offset: ['start 76px', 'end end'] })
  const isSticky = () =>
    area.current &&
    getComputedStyle(area.current).getPropertyValue('--tour-mode').trim() === 'sticky'
  useMotionValueEvent(scrollYProgress, 'change', (v) => {
    if (isSticky() && !modal.current?.open)
      set(Math.round(Math.max(0, Math.min(1, v)) * (screens.length - 1)))
  })
  function go(i: number) {
    const el = area.current
    if (el && isSticky()) {
      const start = window.scrollY + el.getBoundingClientRect().top - 76
      window.scrollTo({
        top: start + ((el.offsetHeight + 76 - window.innerHeight) * i) / (screens.length - 1),
        behavior: 'instant',
      })
    }
    set(i)
  }
  const [, title, , text] = screens[active]
  return (
    <section id="product-tour" className="cp-tour cp-tinted" ref={area}>
      <div className="cp-tour-inner cp-wrap">
        <Heading label="Product tour" title="Inside the CareParse workspace" />
        <div className="cp-tour-body">
          <div className="cp-tour-tabs" aria-label="Product screenshots" role="group">
            {screens.map(([file, label, Icon, desc], i) => (
              <button
                key={file}
                onClick={() => go(i)}
                aria-pressed={active === i}
                aria-controls="cp-screen"
              >
                <Icon />
                <span>
                  {label}
                  {active === i && <small>{desc}</small>}
                </span>
                <ChevronRight />
              </button>
            ))}
          </div>
          <div id="cp-screen">
            <button
              className="cp-browser"
              aria-label={'Enlarge ' + title + ' screenshot'}
              onClick={() => {
                setZoom(active)
                modal.current?.showModal()
              }}
            >
              <span className="cp-chrome">
                <span>
                  <i />
                  <i />
                  <i />
                </span>
                CareParse &nbsp;/&nbsp; {title}
                <Maximize2 />
              </span>
              <span className="cp-shot">
                {screens.map(([file, label], i) => (
                  <m.img
                    src={'/tour/' + file + '.png'}
                    loading="lazy"
                    decoding="async"
                    key={file}
                    alt={label + ' in the synthetic CareParse workspace'}
                    aria-hidden={active !== i}
                    initial={false}
                    animate={{ opacity: active === i ? 1 : 0, y: active === i ? 0 : 5 }}
                    transition={{ duration: reduced ? 0 : 0.26 }}
                  />
                ))}
              </span>
            </button>
            <p className="cp-screen-text">{text}</p>
          </div>
        </div>
      </div>
      <dialog
        ref={modal}
        aria-label={screens[zoom][1] + ' screenshot'}
        className="cp-modal"
        onClick={(e) => {
          if (e.currentTarget === e.target) modal.current?.close()
        }}
      >
        <div>
          <strong>{screens[zoom][1]}</strong>
          <button autoFocus onClick={() => modal.current?.close()} aria-label="Close screenshot">
            <X />
          </button>
        </div>
        <section>
          <img
            src={'/tour/' + screens[zoom][0] + '.png'}
            alt={screens[zoom][1] + ' screenshot'}
            loading="lazy"
          />
        </section>
      </dialog>
    </section>
  )
}

const examples = [
  [
    'What medications are documented for this patient?',
    'The discharge summary lists albuterol 90 mcg.',
    'Medication',
    'Albuterol 90 mcg',
  ],
  [
    'Are any allergies documented?',
    'Latex is listed under allergies in the discharge summary.',
    'Allergy',
    'Latex',
  ],
  [
    'What conditions are mentioned?',
    'The record mentions asthma and notes that it was documented in 2021.',
    'History',
    'Asthma documented in 2021',
  ],
] as const

export function AssistantDemo() {
  const [question, ask] = useState(0)
  const [cited, cite] = useState(false)
  const [turn, advance] = useState(0)
  const source = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  const response = examples[question][1]
  function highlight() {
    cite(true)
    source.current?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'instant' : 'smooth' })
  }
  return (
    <section id="assistant-demo" className="cp-wrap cp-section">
      <Heading
        label="AI assistant"
        title="Ask a question. Check the source."
        text="Choose a sample question, then open the citation to find the answer on the page."
      />
      <div className="cp-assist">
        <div className="cp-conversation">
          <div className="cp-dialog-title">
            <Sparkles /> CareParse Assistant <span>Simulated AI</span>
          </div>
          <div className="cp-questions" role="group" aria-label="Sample questions">
            {examples.map(([title], i) => (
              <button
                key={title}
                onClick={() => {
                  ask(i)
                  cite(false)
                  advance(turn + 1)
                }}
                aria-pressed={question === i}
              >
                {title}
                {question === i ? <Check /> : <ArrowUpRight />}
              </button>
            ))}
          </div>
          <div key={turn} className="cp-answer" aria-live="polite">
            <p aria-label={response}>
              {response.split(' ').map((word, i) => (
                <m.span
                  key={i}
                  initial={turn && !reduced ? { opacity: 0 } : false}
                  animate={{ opacity: 1 }}
                  transition={{ delay: reduced ? 0 : i * 0.04 }}
                >
                  {word}{' '}
                </m.span>
              ))}
            </p>
            <button aria-controls="cp-source" onClick={highlight}>
              <FileText /> Discharge summary · Page 2 <ArrowUpRight />
            </button>
          </div>
        </div>
        <div className="cp-source" id="cp-source" ref={source}>
          <div className="cp-excerpt">
            <div className="cp-dialog-title">
              <FileText /> Discharge summary <small>Page 2</small>
            </div>
            <p>Elena Brooks &nbsp;·&nbsp; CP-10701</p>
            {examples.map(([, , label, value], i) => (
              <div key={label} className={cited && question === i ? 'cp-highlight' : ''}>
                <small>{label}</small>
                <mark>{value}</mark>
              </div>
            ))}
            <span>Synthetic record · Selected excerpts</span>
          </div>
        </div>
      </div>
    </section>
  )
}
