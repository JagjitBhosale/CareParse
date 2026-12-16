import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, FileText, Inbox, Search, X, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from './ui/button'
import { useData } from '../hooks/data'
import { title, initials, name } from '../utils/format'
import type { Page, Row } from '../types'
import { errorText } from '../services/api'
export function Status({ value }: { value: string }) {
  return (
    <span className={'status ' + value}>
      <i />
      {title(value)}
    </span>
  )
}
export function Avatar({ text }: { text: string }) {
  return <span className={'avatar shade' + (text.charCodeAt(0) % 4)}>{initials(text)}</span>
}
export function FileBadge({ mime = 'application/pdf' }: { mime?: string }) {
  return (
    <span className={'file-badge ' + (mime.includes('pdf') ? 'pdf' : 'image')}>
      <FileText size={21} />
    </span>
  )
}
export function Heading({
  text,
  sub,
  children,
}: {
  text: string
  sub?: string
  children?: ReactNode
}) {
  return (
    <header className="heading">
      <div>
        <h1>{text}</h1>
        {sub && <p>{sub}</p>}
      </div>
      <div className="flex gap-2 flex-wrap">{children}</div>
    </header>
  )
}
export function More({ to, label = 'View all' }: { to: string; label?: string }) {
  return (
    <Link className="more" to={to}>
      {label} <ArrowRight size={14} />
    </Link>
  )
}
export function Empty({ text = 'No records yet' }: { text?: string }) {
  return (
    <div className="empty">
      <Inbox size={25} />
      {text}
    </div>
  )
}
export function Loading({ query }: { query: { error: unknown; refetch: () => unknown } }) {
  return query.error ? (
    <div className="empty">
      <TriangleAlert />
      {errorText(query.error)}
      <Button variant="outline" onClick={() => query.refetch()}>
        Try again
      </Button>
    </div>
  ) : (
    <div aria-label="Loading" className="skeleton">
      <div />
      <div />
      <div />
    </div>
  )
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog ref={ref} aria-label={title} onCancel={close}>
      <div className="between mb-4">
        <h2>{title}</h2>
        <Button aria-label="Close" variant="ghost" size="icon" onClick={close}>
          <X />
        </Button>
      </div>
      {children}
    </dialog>
  )
}
export function SearchBox({
  value,
  onChange,
  placeholder = 'Search',
}: {
  value: string
  onChange: (q: string) => void
  placeholder?: string
}) {
  return (
    <label className="search">
      <Search size={16} />
      <input
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}
export function Pager({ data, go }: { data: Page; go: (n: number) => void }) {
  return (
    <div className="between pager">
      <small>
        {data.total
          ? (data.page - 1) * data.limit +
            1 +
            '–' +
            Math.min(data.total, data.page * data.limit) +
            ' of ' +
            data.total
          : '0 records'}
      </small>
      <div className="flex gap-1">
        <Button
          aria-label="Previous page"
          type="button"
          size="icon"
          variant="outline"
          disabled={data.page === 1}
          onClick={() => go(data.page - 1)}
        >
          <ArrowLeft />
        </Button>
        <Button
          aria-label="Next page"
          type="button"
          size="icon"
          variant="outline"
          disabled={data.page * data.limit >= data.total}
          onClick={() => go(data.page + 1)}
        >
          <ArrowRight />
        </Button>
      </div>
    </div>
  )
}
export function PatientSelect({
  value,
  change,
  disabled = false,
}: {
  value: string
  change: (s: string) => void
  disabled?: boolean
}) {
  const [q, setQ] = useState('')
  const list = useData<Page>('/patients?limit=100&q=' + encodeURIComponent(q))
  const sel = useData<Row>(
    value && !list.data?.items.some((p) => p.id === value) ? '/patients/' + value : '',
  )
  return (
    <div className="patient-select">
      {(q || Number(list.data?.total) > 100) && (
        <SearchBox placeholder="Find patient" value={q} onChange={setQ} />
      )}
      <select
        disabled={disabled}
        required
        aria-label="Patient"
        value={value}
        onChange={(e) => change(e.target.value)}
      >
        <option value="">Select patient</option>
        {[...(list.data?.items || []), ...(sel.data ? [sel.data] : [])].map((p) => (
          <option key={p.id} value={p.id}>
            {name(p)} · {p.mrn}
          </option>
        ))}
      </select>
    </div>
  )
}
export function useList(url: string, initial = '', limit = 12, live = false, initialStatus = '') {
  const [q, setQ] = useState(initial),
    [status, setStatus] = useState(initialStatus),
    [type, setType] = useState(''),
    [page, setPage] = useState(1)
  useEffect(() => {
    setPage(1)
    setQ(initial)
  }, [initial])
  const params = new URLSearchParams({
    q,
    page: String(page),
    limit: String(limit),
    ...(status ? { status } : {}),
    ...(type ? { type } : {}),
  })
  const query = useData<Page & { transitions: Record<string, string[]> }>(url + '?' + params, live)
  return {
    q,
    status,
    type,
    page,
    query,
    data: query.data,
    setPage,
    filter: (s: string) => {
      setPage(1)
      setQ(s)
    },
    byStatus: (s: string) => {
      setPage(1)
      setStatus(s)
    },
    byType: (s: string) => {
      setPage(1)
      setType(s)
    },
  }
}
export function Filter({
  value,
  change,
  all,
  options,
}: {
  value: string
  change: (v: string) => void
  all: string
  options: string[]
}) {
  return (
    <select aria-label={all} value={value} onChange={(e) => change(e.target.value)}>
      <option value="">{all}</option>
      {options.map((v) => (
        <option key={v} value={v}>
          {title(v)}
        </option>
      ))}
    </select>
  )
}
