import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { List, LayoutGrid, CloudUpload, Trash2, ChevronRight, LoaderCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '../components/ui/button'
import {
  Heading,
  SearchBox,
  Filter,
  useList,
  Empty,
  Loading,
  Status,
  Pager,
  PatientSelect,
  FileBadge,
  Modal,
} from '../components/Common'
import { useSession } from '../contexts/session'
import { useAction, useData } from '../hooks/data'
import { api, errorText } from '../services/api'
import { date, fileTypes, size } from '../utils/format'
import type { Page, Row } from '../types'
function UploadPanel() {
  const [params] = useSearchParams(),
    [patient, choose] = useState(params.get('patient') || ''),
    [ok, confirm] = useState(false),
    [drag, hover] = useState(false)
  const options = useData('/auth/options'),
    user = useSession(),
    [progress, set] = useState<Record<string, string>>({}),
    input = useRef<HTMLInputElement>(null)
  const { busy, act } = useAction()
  const assisted = !!options.data?.aiAvailable && !user.demo
  const available = options.data?.demo || assisted
  function upload(files: FileList | null) {
    if (!files?.length || busy) return
    if (!patient || !ok || !available) {
      toast.error('Select a patient and confirm synthetic files first')
      return
    }
    const batch = Array.from(files)
    set({})
    void act(async () => {
      for (const file of batch) {
        const update = (s: string) => set((p) => ({ ...p, [file.name]: s }))
        const form = new FormData()
        form.append('file', file)
        form.append('patientId', patient)
        // Keep local-only uploads local if server configuration changes mid-session.
        form.append('mode', assisted ? 'auto' : 'demo')
        form.append('synthetic', 'true')
        try {
          const { data } = await api.post('/documents/upload', form, {
            onUploadProgress: (p) => update(Math.round((p.progress || 0) * 100) + '%'),
          })
          update(data.duplicate ? 'Duplicate · skipped' : 'Queued')
        } catch (e) {
          update(errorText(e))
        }
      }
      if (input.current) input.current.value = ''
    }, '')
  }
  return (
    <section className="panel stack uploads">
      <h2>Upload documents</h2>
      <PatientSelect
        disabled={busy}
        value={patient}
        change={(p) => {
          choose(p)
          confirm(false)
          set({})
        }}
      />
      <div className="extraction-info">
        <b>Automatic extraction</b>
        {options.isError ? (
          <button className="link" onClick={() => void options.refetch()}>
            Retry loading upload settings
          </button>
        ) : (
          <small>
            {!options.data
              ? 'Checking availability…'
              : assisted
                ? 'Local rules and AI check each page. Document text is sent to Google for analysis.'
                : available
                  ? 'Simulated extraction uses local rules and lab tables.'
                  : 'Extraction is unavailable.'}
          </small>
        )}
      </div>
      <label className="check">
        <input type="checkbox" checked={ok} onChange={(e) => confirm(e.target.checked)} />I confirm
        these files contain synthetic data only.
      </label>
      <div
        className={'drop ' + (drag ? 'drag' : '')}
        onDragOver={(e) => {
          e.preventDefault()
          hover(true)
        }}
        onDragLeave={() => hover(false)}
        onDrop={(e) => {
          e.preventDefault()
          hover(false)
          upload(e.dataTransfer.files)
        }}
      >
        <CloudUpload size={32} />
        <b>Drop files here</b>
        <small>PDF, PNG or JPEG · {options.data?.limit} MB each</small>
        <Button
          disabled={busy || !patient || !ok || !available}
          onClick={() => input.current?.click()}
        >
          {busy ? (
            <>
              <LoaderCircle className="animate-spin" />
              Uploading…
            </>
          ) : (
            'Choose files'
          )}
        </Button>
        <input
          hidden
          type="file"
          ref={input}
          multiple
          accept="image/jpeg,image/png,application/pdf"
          onChange={(e) => upload(e.target.files)}
        />
      </div>
      {Object.entries(progress).map(([name, status]) => (
        <div key={name}>
          <small>{name}</small>
          <b>{status}</b>
          {status.endsWith('%') && <progress value={parseInt(status)} max={100} />}
        </div>
      ))}
    </section>
  )
}
export function Documents({ review = false }: { review?: boolean }) {
  const l = useList('/documents', '', 12, true, review ? 'PENDING' : ''),
    [grid, toggle] = useState(false),
    [deleting, set] = useState<Row>(),
    { admin } = useSession(),
    { act, busy } = useAction()
  const recent = useData<Page>(review ? '' : '/jobs?limit=5', true)
  const data = l.data
  return (
    <>
      <Heading
        text={review ? 'Clinical Review' : 'Documents'}
        sub={
          review
            ? 'Compare extracted findings with the original pages.'
            : 'Browse, upload and track source documents.'
        }
      >
        {review && (
          <Button asChild>
            <Link to="/documents">Document library</Link>
          </Button>
        )}
      </Heading>
      <div className={review ? '' : 'library'}>
        <section className="panel min-w-0">
          <div className="tools">
            <SearchBox placeholder="Find documents" value={l.q} onChange={l.filter} />
            <Filter
              all="All statuses"
              options={
                review
                  ? ['PENDING', 'APPROVED']
                  : ['QUEUED', 'REVIEW_REQUIRED', 'COMPLETED', 'FAILED']
              }
              value={l.status}
              change={l.byStatus}
            />
            <Filter all="All types" options={fileTypes} value={l.type} change={l.byType} />
            <div className="segments ml-auto">
              <button
                aria-label="List view"
                className={!grid ? 'selected' : ''}
                onClick={() => toggle(false)}
              >
                <List size={17} />
              </button>
              <button
                aria-label="Grid view"
                className={grid ? 'selected' : ''}
                onClick={() => toggle(true)}
              >
                <LayoutGrid size={16} />
              </button>
            </div>
          </div>
          {!data ? (
            <Loading query={l.query} />
          ) : (
            <>
              {!data.items.length ? (
                <Empty text="No matching documents" />
              ) : grid ? (
                <div className="tiles">
                  {data.items.map((d) => (
                    <Link className="tile" key={d.id} to={'/review/' + d.id}>
                      <FileBadge mime={d.mime} />
                      <b>{d.filename}</b>
                      <small>
                        {d.patient} · {size(d.bytes)}
                      </small>
                      <Status value={d.review || d.status} />
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Patient</th>
                        <th>Size</th>
                        <th>Status</th>
                        <th>Date</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {data.items.map((d) => (
                        <tr key={d.id}>
                          <td>
                            <Link className="file" to={'/review/' + d.id}>
                              <FileBadge mime={d.mime} />
                              <div>
                                <b>{d.filename}</b>
                                <small>{d.doc_type}</small>
                              </div>
                            </Link>
                          </td>
                          <td>
                            <Link to={'/patients/' + d.patient_id}>{d.patient}</Link>
                          </td>
                          <td>{size(d.bytes)}</td>
                          <td>
                            <Status value={review && d.review ? d.review : d.status} />
                          </td>
                          <td>{date(d.created_at)}</td>
                          <td>
                            {admin && !review ? (
                              <Button
                                aria-label={'Delete ' + d.filename}
                                variant="ghost"
                                size="icon"
                                onClick={() => set(d)}
                              >
                                <Trash2 />
                              </Button>
                            ) : (
                              <Link aria-label="View document" to={'/review/' + d.id}>
                                <ChevronRight size={16} />
                              </Link>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <Pager data={data} go={l.setPage} />
            </>
          )}
        </section>
        {!review && (
          <aside className="stack">
            <UploadPanel />
            <section className="panel">
              <h2>Latest uploads</h2>
              {recent.data?.items.map((j) => (
                <Link key={j.id} className="row" to={'/jobs/' + j.id}>
                  <FileBadge />
                  <div>
                    <b>{j.filename}</b>
                    <Status value={j.status} />
                    {!j.finished_at && <progress max={100} value={j.progress} />}
                  </div>
                </Link>
              ))}
              {!recent.data?.total && <Empty />}
            </section>
          </aside>
        )}
      </div>
      {deleting && (
        <Modal title="Delete document?" close={() => set(undefined)}>
          <div className="stack">
            <p>
              This removes {deleting.filename}, its findings, and conversations that cite this
              document. This cannot be undone.
            </p>
            <Button
              disabled={busy}
              variant="danger"
              onClick={() =>
                void act(async () => {
                  await api.delete('/documents/' + deleting.id)
                  set(undefined)
                }, 'Document deleted')
              }
            >
              Delete document
            </Button>
          </div>
        </Modal>
      )}
    </>
  )
}
