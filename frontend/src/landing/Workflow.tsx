import { useState, type ReactNode, type CSSProperties } from 'react'
import { m, useReducedMotion } from 'motion/react'
import {
  Files,
  ScanLine,
  Sparkles,
  ContactRound,
  ClipboardCheck,
  Waypoints,
  FileScan,
  Search,
  Quote,
  Workflow,
  Building2,
  UserRoundCheck,
  FileOutput,
  Layers3,
  Braces,
  Server,
  Database,
  HardDrive,
  Cpu,
  Network,
} from 'lucide-react'

export function Heading({ label, title, text }: { label: string; title: string; text?: string }) {
  return (
    <div className="cp-heading">
      <span className="cp-overline">{label}</span>
      <h2>{title}</h2>
      {text && <p>{text}</p>}
    </div>
  )
}
function Reveal({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion()
  return (
    <m.div
      initial={reduced ? false : { opacity: 0.75, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.08 }}
      transition={{ duration: 0.42 }}
    >
      {children}
    </m.div>
  )
}
const stages = [
  [
    Files,
    'PDFs & scans',
    'Choose a patient and upload a synthetic PDF, PNG or JPEG. CareParse checks the file and detects duplicate uploads.',
  ],
  [
    ScanLine,
    'OCR processing',
    'CareParse reads the PDF text layer and runs English OCR on image files and scanned pages.',
  ],
  [
    Sparkles,
    'AI extraction',
    'Local rules extract labeled fields and lab results. In AI-enabled workspaces, CareParse merges model output and flags conflicting values.',
  ],
  [
    ContactRound,
    'Patient records',
    'Each finding stays linked to the patient, the document and the exact page that supplied the evidence.',
  ],
  [
    ClipboardCheck,
    'Human review',
    'A reviewer compares each value with the source, makes corrections and approves the record when the checks are complete.',
  ],
  [
    Waypoints,
    'Referrals',
    'Attach documents to a referral, assign a reviewer and track requests for missing information. A person makes the referral decision.',
  ],
] as const
// Animated light travels along each SVG path, based on the Magic UI Animated Beam pattern.
function Beam({ path, delay = 0 }: { path: string; delay?: number }) {
  return (
    <>
      <path
        d={path}
        stroke="#c6dcf6"
        strokeWidth="1.6"
        fill="none"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={path}
        stroke="currentColor"
        strokeWidth="2.3"
        vectorEffect="non-scaling-stroke"
        fill="none"
        strokeLinecap="round"
        pathLength="100"
        strokeDasharray="22 118"
        className="cp-beam"
        style={{ animationDelay: delay + 's' }}
      />
    </>
  )
}
export function Pipeline() {
  const [step, select] = useState(0)
  const [hover, preview] = useState<number | null>(null)
  const active = hover ?? step
  const Icon = stages[active][0]
  return (
    <section id="how-it-works" className="cp-wrap cp-section cp-process">
      <Heading label="How it works" title="From upload to referral" />
      <Reveal>
        <div className="cp-steps" onMouseLeave={() => preview(null)}>
          {stages.map(([Symbol, title], i) => (
            <button
              key={title}
              aria-pressed={active === i}
              aria-controls="cp-stage"
              onClick={() => select(i)}
              onMouseEnter={() => preview(i)}
              onFocus={() => select(i)}
            >
              <span>
                <Symbol />
              </span>
              {title}
              {i < stages.length - 1 && (
                <svg
                  className="cp-link"
                  aria-hidden="true"
                  viewBox="0 0 100 10"
                  preserveAspectRatio="none"
                >
                  <Beam path="M0 5H100" delay={i * 0.25} />
                </svg>
              )}
            </button>
          ))}
        </div>
        <div id="cp-stage" className="cp-stage" aria-live="polite">
          <Icon />
          <strong>{stages[active][1]}</strong>
          <p>{stages[active][2]}</p>
        </div>
      </Reveal>
    </section>
  )
}

const features = [
  [
    FileScan,
    'Clinical document extraction',
    'Pull labeled fields and lab values from PDFs and scans. Keep units and reference ranges with each result.',
    'HbA1c',
    '7.8%',
  ],
  [
    Search,
    'Hybrid RAG search',
    'Combine keyword and vector search to find relevant passages in one patient’s records.',
    'Keywords',
    'Vectors',
  ],
  [
    Quote,
    'Source citations',
    'Open a finding at the page that supports it.',
    'Page 1',
    'Quote matched',
  ],
  [
    Workflow,
    'Background processing',
    'Follow each job from upload through extraction and indexing.',
    'Extracted',
    'Indexed',
  ],
  [
    Building2,
    'Separate workspaces',
    'Each team can access only its own records, files and search results.',
    'Workspace',
    'Isolated',
  ],
  [
    UserRoundCheck,
    'Role-based access',
    'Give admins, reviewers and staff distinct permissions.',
    'Reviewer',
    'Verify',
  ],
  [
    Waypoints,
    'Referral tracking',
    'Assign a reviewer, flag missing information and follow the handoff through to a decision.',
    'Received',
    'Under review',
  ],
  [
    FileOutput,
    'FHIR export',
    'Export verified findings from approved records in a FHIR R4 bundle.',
    'FHIR R4',
    'JSON',
  ],
] as const
export function Features() {
  return (
    <section className="cp-tinted" id="features">
      <div className="cp-wrap cp-section">
        <Heading label="Features" title="Tools for clinical document review" />
        <Reveal>
          <div className="cp-features">
            {features.map(([Icon, title, body, left, right], i) => (
              <article key={title} className={'cp-feature cp-f' + i}>
                <div className="cp-mini">
                  <Icon />
                  <span>{left}</span>
                  <i />
                  <b>{right}</b>
                </div>
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  )
}

const stack = [
  [
    Braces,
    'React',
    'TypeScript',
    'The Vercel frontend renders the workspace, PDF viewer and review controls. It calls the Express API for authenticated data.',
  ],
  [
    Server,
    'Node.js',
    'Express',
    'The API checks sessions, roles and organization membership. It stores files privately, records jobs and queues work for the processor.',
  ],
  [
    Cpu,
    'Processing',
    'Worker',
    'A worker in the Node.js service claims queued jobs, extracts text, checks the source evidence and indexes each page.',
  ],
  [
    HardDrive,
    'Supabase',
    'File storage',
    'The API and worker access the private bucket. Authorized viewers receive short-lived signed URLs for the original files.',
  ],
  [
    Database,
    'PostgreSQL',
    'pgvector',
    'PostgreSQL stores patient records, reviews, text and embeddings. Full-text ranking and cosine similarity power hybrid retrieval.',
  ],
  [
    Layers3,
    'Redis',
    'Cache',
    'Redis caches retrieval IDs scoped to the user, patient and organization. PostgreSQL keeps queued work available if the cache goes offline.',
  ],
  [
    Sparkles,
    'Gemini',
    'Optional AI',
    'Configured workspaces can use model-assisted extraction, embeddings and answers. The shared demo uses local processing.',
  ],
] as const
const edges = [
  [0, 1, 'M165 42H500'],
  [1, 2, 'M500 42H835'],
  [1, 3, 'M500 42V94Q500 112 482 112H143Q125 112 125 130V208'],
  [1, 4, 'M500 42V106Q500 130 476 130H399Q375 130 375 154V208'],
  [1, 5, 'M500 42V106Q500 130 524 130H601Q625 130 625 154V208'],
  [2, 5, 'M835 42V92Q835 112 815 112H645Q625 112 625 132V208'],
  [2, 6, 'M835 42V92Q835 112 855 112Q875 112 875 132V208'],
  [2, 4, 'M835 42V74Q835 92 817 92H393Q375 92 375 110V208'],
  [2, 3, 'M835 42V130Q835 155 810 155H150Q125 155 125 180V208'],
  [1, 6, 'M500 42V80Q500 95 515 95H860Q875 95 875 110V208'],
] as const
// Compact view uses a single vertical bus between the two columns of nodes.
const compactEdges = [
  'M24 49V174',
  'M24 174H76',
  'M24 174V299',
  'M24 174H50V299H76',
  'M24 174H50V424H24',
  'M76 174H50V424H24',
  'M76 174H50V424H76',
  'M76 174V299',
  'M76 174H50V299H24',
  'M24 174H50V424H76',
]
export function Architecture() {
  const [selected, choose] = useState(1)
  const [hover, preview] = useState<number | null>(null)
  const active = hover ?? selected
  return (
    <section className="cp-wrap cp-section" id="architecture">
      <Heading
        label="Architecture"
        title="How the system fits together"
        text="One Node.js service runs the API and worker. Select a component to trace its connections."
      />
      <Reveal>
        <div className="cp-arch">
          <div className="cp-nodes" onMouseLeave={() => preview(null)}>
            <svg
              className="cp-wide-wires"
              aria-hidden="true"
              viewBox="0 0 1000 250"
              preserveAspectRatio="none"
            >
              {edges.map(([from, to, path], i) =>
                active === from || active === to ? (
                  <Beam key={i} path={path} delay={i * 0.25} />
                ) : (
                  <path key={i} d={path} stroke="#d8e5f4" fill="none" strokeWidth="1.2" />
                ),
              )}
            </svg>
            <svg
              className="cp-compact-wires"
              aria-hidden="true"
              viewBox="0 0 100 472"
              preserveAspectRatio="none"
            >
              {edges.map(([from, to], i) =>
                active === from || active === to ? (
                  <Beam key={i} path={compactEdges[i]} delay={i * 0.25} />
                ) : null,
              )}
            </svg>
            {stack.map(([Icon, title, sub], i) => (
              <button
                key={title}
                style={
                  { '--x': [16.5, 50, 83.5, 12.5, 37.5, 62.5, 87.5][i] + '%' } as CSSProperties
                }
                className={
                  edges.some(([a, b]) => (a === active && b === i) || (b === active && a === i))
                    ? 'cp-connected'
                    : ''
                }
                onMouseEnter={() => preview(i)}
                onFocus={() => choose(i)}
                onClick={() => choose(i)}
                aria-pressed={i === active}
                aria-controls="cp-tech"
              >
                <Icon />
                <span>
                  {title}
                  <small>{sub}</small>
                </span>
              </button>
            ))}
          </div>
          <div className="cp-stage" id="cp-tech" aria-live="polite">
            <Network />
            <strong>{stack[active][1]}</strong>
            <p>{stack[active][3]}</p>
          </div>
        </div>
      </Reveal>
    </section>
  )
}
