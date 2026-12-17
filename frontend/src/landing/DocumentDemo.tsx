import { useState, type CSSProperties } from 'react'
import { m, useReducedMotion } from 'motion/react'
import { Check, CircleCheck, FileText, HeartPulse, Pill, RotateCcw, UserRound } from 'lucide-react'

const fields = [
  {
    label: 'Patient',
    value: 'Elena Brooks',
    icon: UserRound,
    color: '#1974ed',
    tint: '#e4f0ff',
    path: 'M224 175 H302 Q326 175 341 146 T377 118 H396',
    start: 175,
    end: 118,
    x: 396,
  },
  {
    label: 'Medication',
    value: 'Albuterol 90 mcg',
    icon: Pill,
    color: '#009c85',
    tint: '#d9f8ef',
    path: 'M224 260 H305 Q330 260 343 255.5 T376 251 H405',
    start: 260,
    end: 251,
    x: 405,
  },
  {
    label: 'Clinical finding',
    value: 'Asthma',
    icon: HeartPulse,
    color: '#8150df',
    tint: '#efe8ff',
    path: 'M224 345 H290 Q315 345 324 357.5 T358 370 H378',
    start: 345,
    end: 370,
    x: 378,
  },
] as const
const palette = (item: (typeof fields)[number]) =>
  ({ '--accent': item.color, '--tint': item.tint }) as CSSProperties

export function Waves({ gradient = 'cp-tide' }: { gradient?: string }) {
  return (
    <svg className="cp-waves" aria-hidden="true" viewBox="0 0 1600 660" preserveAspectRatio="none">
      <defs>
        <linearGradient id={gradient}>
          <stop stopColor="#3287ff" stopOpacity="0" />
          <stop offset=".28" stopColor="#308bff" stopOpacity=".24" />
          <stop offset=".68" stopColor="#479dff" stopOpacity=".45" />
          <stop offset="1" stopColor="#26bfcf" stopOpacity=".68" />
        </linearGradient>
      </defs>
      <g fill="none" strokeWidth=".85" stroke={`url(#${gradient})`}>
        {Array.from({ length: 34 }, (_, i) => (
          <path
            key={i}
            d={`M 170 ${599 + i * 3} C 710 ${812 - i * 10} 753 ${180 + i * 16} 1170 ${380 + i * 4} S 1510 ${90 + i * 18} 1710 ${120 + i * 11}`}
          />
        ))}
      </g>
    </svg>
  )
}

export function DocumentDemo() {
  const reduced = useReducedMotion()
  const [run, replay] = useState(0)
  const [picked, pick] = useState<number | null>(null)
  const [hover, preview] = useState<number | null>(null)
  const focus = hover ?? picked
  const delay = (i: number) => (reduced ? 0 : 0.53 + i * 0.44)
  const interaction = (i: number) => ({
    onMouseEnter: () => preview(i),
    onMouseLeave: () => preview(null),
    onFocus: () => preview(i),
    onBlur: () => preview(null),
    onClick: () => {
      preview(null)
      pick(picked === i ? null : i)
    },
    'aria-pressed': picked === i,
  })
  return (
    <div
      className="cp-illustration"
      role="group"
      aria-label="Simulated extraction from a synthetic discharge summary"
    >
      <div className="cp-scene" key={run}>
        <div className="cp-stack" />
        <m.div
          className="cp-paper"
          initial={reduced ? false : { opacity: 0.5, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
        >
          <div className="cp-hospital">
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <path d="M11 2h10v9h9v10h-9v9H11v-9H2V11h9Z" fill="currentColor" />
              <path
                d="M1 16h9l3-5 4 11 3-6h11"
                stroke="white"
                fill="none"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
            </svg>
            Northstar Health
            <div aria-hidden="true" className="cp-barcode" />
          </div>
          <div className="cp-paper-title">Discharge Summary</div>
          <div className="cp-meta">
            Dec 02, 2026 <span /> Page 1 of 1
          </div>
          {fields.map((item, i) => (
            <div
              className="cp-paper-field"
              style={{ ...palette(item), top: (item.start - 53) / 6.2 + 'cqw' }}
              key={item.label}
            >
              <b>{['Patient name', 'Medications', 'Diagnosis'][i]}</b>
              <button
                {...interaction(i)}
                className={focus === i ? 'cp-focused' : ''}
                aria-label={'Trace ' + item.value + ' to the extracted field'}
              >
                <m.span
                  aria-hidden
                  initial={reduced ? false : { scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ delay: delay(i), duration: 0.25 }}
                />
                {item.value}
              </button>
              <div className="cp-rule" />
              <div className="cp-rule" />
            </div>
          ))}
          <div className="cp-paper-end">
            <svg viewBox="0 0 100 30" aria-hidden="true">
              <path
                d="M2 23 Q28 -10 21 5 Q7 33 20 17 Q31 1 27 12 L23 25 Q42 -1 34 15 Q29 24 44 13 Q39 22 58 15 Q65 12 69 16 L92 12 M10 27 L80 20"
                fill="none"
                stroke="#6785ae"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
            <div>
              <div className="cp-rule" />
              <div className="cp-rule" />
            </div>
          </div>
          {!reduced && (
            <m.div
              className="cp-scanner"
              initial={{ opacity: 0 }}
              animate={{ y: ['0cqw', '62cqw'], opacity: [0, 1, 1, 0] }}
              transition={{
                duration: 1.8,
                opacity: { times: [0, 0.1, 0.9, 1], duration: 1.8 },
                ease: 'linear',
              }}
            />
          )}
        </m.div>
        <svg className="cp-traces" aria-hidden="true" viewBox="0 0 620 498">
          {fields.map((item, i) => (
            <m.g
              key={item.label}
              initial={reduced ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: delay(i) + 0.15 }}
            >
              <path
                d={item.path}
                fill="none"
                stroke={item.color}
                strokeWidth={focus === i ? 2.5 : 1.7}
                strokeDasharray={focus === i ? undefined : '4 4'}
              />
              {[
                [224, item.start],
                [item.x, item.end],
              ].map(([x, y]) => (
                <circle
                  key={x}
                  cx={x}
                  cy={y}
                  r={focus === i ? 6 : 4.5}
                  fill={item.color}
                  stroke="white"
                  strokeWidth="2"
                />
              ))}
              {!reduced && (
                <circle fill={item.color} r="3.5">
                  <animateMotion
                    path={item.path}
                    dur="1.75s"
                    repeatCount="indefinite"
                    begin={delay(i) + 's'}
                  />
                </circle>
              )}
            </m.g>
          ))}
        </svg>
        {fields.map((item, i) => (
          <m.button
            key={item.label}
            className={`cp-fact ${focus === i ? 'cp-focused' : ''}`}
            {...interaction(i)}
            aria-label={item.label + ', ' + item.value + '. Highlight on page one'}
            style={{
              ...palette(item),
              left: item.x / 6.2 + '%',
              top: (item.end - 50) / 4.98 + '%',
            }}
            initial={reduced ? false : { opacity: 0, x: -22, scale: 0.94 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            transition={{ delay: delay(i) + 0.28, duration: 0.39, ease: 'easeOut' }}
          >
            <span className="cp-fact-name">
              <i>
                <item.icon />
              </i>
              {item.label}
              <Check className="cp-check" />
            </span>
            <strong>{item.value}</strong>
            <span className="cp-citation">
              <FileText /> Page 1
            </span>
          </m.button>
        ))}
        <m.div
          className="cp-review-status"
          initial={reduced ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: reduced ? 0 : 2.1 }}
        >
          <CircleCheck /> Ready for review
          <button
            aria-label="Replay extraction"
            title="Replay extraction"
            onClick={() => {
              pick(null)
              preview(null)
              replay(run + 1)
            }}
          >
            <RotateCcw />
          </button>
        </m.div>
      </div>
    </div>
  )
}
