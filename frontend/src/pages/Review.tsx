import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Check, CheckCheck, Plus, X, Pencil, Download, FileSearch } from 'lucide-react'
import { Button } from '../components/ui/button'
import { Status, Empty, Loading, Modal, FileBadge, SearchBox } from '../components/Common'
import { Viewer } from '../components/Viewer'
import { useSession } from '../contexts/session'
import { useData, useAction } from '../hooks/data'
import type { Page, Row } from '../types'
import { title, date, save } from '../utils/format'
import { api } from '../services/api'
const groups = [
  'name',
  'dateOfBirth',
  'gender',
  'medicalRecordNumber',
  'diagnoses',
  'medications',
  'allergies',
  'laboratoryResults',
  'procedures',
  'medicalHistory',
  'reason',
  'referrer',
  'specialty',
  'missingInformation',
  'conflictingInformation',
]
export function Review() {
  const { id } = useParams()
  // A pending confirmation and its note belong only to the selected document.
  return <DocumentReview key={id} />
}
function DocumentReview() {
  const { id } = useParams(),
    [params] = useSearchParams(),
    user = useSession()
  const [q, set] = useState(''),
    [page, go] = useState(Math.max(1, Number(params.get('page')) || 1)),
    [quote, highlight] = useState(''),
    [tab, select] = useState('Findings'),
    [note, write] = useState(''),
    [batch, confirmBatch] = useState<{ version: string; count: number; unsupported: number }>(),
    [edit, show] = useState<Row>()
  const files = useData<Page>('/documents?limit=40&q=' + encodeURIComponent(q))
  const file = useData('/documents/' + id, true),
    d = file.data
  const query = useData(d?.record_id ? '/documents/' + id + '/extraction' : '', true),
    r = query.data,
    { act, busy } = useAction()
  if (!d) return <Loading query={file} />
  const can = user.canReview && r?.record.status === 'PENDING'
  const method = r?.record.original?.processing?.method
  const preview: Row[] = r?.labPreview ?? []
  const pending: Row[] = r?.findings.filter((f: Row) => f.status === 'PENDING') ?? []
  const stale = batch && (!can || batch.version !== r?.pendingVersion)
  const endpoint = '/records/' + d.record_id
  function update(fn: () => Promise<unknown>, text: string) {
    void act(async () => {
      await fn()
      show(undefined)
      confirmBatch(undefined)
      write('')
    }, text)
  }
  function jump(f: Row) {
    go(f.page)
    highlight(f.quote)
  }
  return (
    <>
      <div className="review-title between">
        <Link className="more" to="/review">
          <ArrowLeft size={15} /> Review queue
        </Link>
        <b>{d.filename}</b>
        <Status value={d.review || d.status} />
      </div>
      <div className="workbench">
        <aside>
          <SearchBox placeholder="Find file" value={q} onChange={set} />
          <h3>Source files</h3>
          {files.data?.items.map((f) => (
            <Link
              key={f.id}
              className={'source ' + (f.id === id ? 'current' : '')}
              to={'/review/' + f.id}
            >
              <FileBadge mime={f.mime} />
              <div>
                <b>{f.filename}</b>
                <small>{f.patient}</small>
              </div>
            </Link>
          ))}
        </aside>
        <Viewer
          d={d}
          page={page}
          go={(n) => {
            go(n)
            highlight('')
          }}
          quote={quote}
        />
        <section className="findings">
          <div className="between">
            <h2>Clinical review</h2>
            <small>
              {method === 'fallback'
                ? 'Local fallback'
                : d.mode === 'demo'
                  ? 'Simulated extraction'
                  : 'Automatic extraction'}
            </small>
          </div>
          {!d.record_id ? (
            <div>
              <Empty text={d.error || 'Processing document…'} />
              <Link className="link" to={'/jobs/' + d.job_id}>
                View processing job
              </Link>
            </div>
          ) : !r ? (
            <Loading query={query} />
          ) : (
            <>
              <div className="segments">
                {['Findings', 'Source text', 'JSON', 'History'].map((t) => (
                  <button key={t} className={t === tab ? 'selected' : ''} onClick={() => select(t)}>
                    {t}
                  </button>
                ))}
              </div>
              <div className="review-scroll">
                {tab === 'Source text' ? (
                  <pre>{r.pages.find((p: Row) => p.page === page)?.content}</pre>
                ) : tab === 'JSON' ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        save(
                          new Blob([JSON.stringify(r.record.original, null, 2)]),
                          d.filename + '-unverified.json',
                        )
                      }
                    >
                      <Download />
                      Original extraction
                    </Button>
                    <pre>{JSON.stringify(r.record.original, null, 2)}</pre>
                  </>
                ) : tab === 'History' ? (
                  <>
                    {r.history.map((h: Row) => (
                      <div key={h.id} className="group">
                        <b>
                          {title(h.action)} · {date(h.created_at)}
                        </b>
                        <p>{h.note}</p>
                        {h.before_value !== h.after_value && (
                          <p>
                            {h.before_value} → {h.after_value}
                          </p>
                        )}
                        <small>Reviewer {h.reviewer}</small>
                      </div>
                    ))}
                    {!r.history.length && <Empty text="No reviews yet" />}
                  </>
                ) : (
                  <>
                    <div className="between">
                      <div>
                        <h3>{d.doc_type}</h3>
                        <Link className="link" to={'/patients/' + d.patient_id}>
                          {d.patient}
                        </Link>
                      </div>
                      {can && (
                        <Button variant="outline" size="sm" onClick={() => show({ page })}>
                          <Plus />
                          Add
                        </Button>
                      )}
                    </div>
                    {r.nameMismatch && (
                      <p className="hint mismatch" role="alert">
                        The name on the report differs from the selected patient. Check the
                        association before reviewing any findings.
                      </p>
                    )}
                    <p className="hint">
                      {method === 'fallback'
                        ? 'AI was unavailable. Local rules extracted these findings. '
                        : ''}
                      {r.tableLimit
                        ? 'Local extraction includes the first 100 recognized table rows. '
                        : ''}
                      {r.record.original?.processing?.truncated
                        ? 'Some fields exceeded local extraction limits. Review the full source. '
                        : ''}
                      Check each value against the source before verification.
                    </p>
                    {preview.length > 0 && (
                      <section className="group">
                        <h3>Lab table preview · {preview.length} results</h3>
                        <small>
                          Recovered from saved page text. Select a row to see its source. These
                          results have not been added to the record.
                        </small>
                        {preview.map((row, i) => (
                          <article className="fact between" key={i}>
                            <button
                              className="fact-link"
                              onClick={() => jump({ page: row.sourcePage, quote: row.sourceText })}
                            >
                              <b>
                                {row.test} · {row.result} {row.unit}
                              </b>
                              <small>
                                <FileSearch size={14} /> Page {row.sourcePage}
                                {row.reference && ' · Reference ' + row.reference}
                              </small>
                            </button>
                            {can && !r.nameMismatch && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  const draft = {
                                    category: 'laboratoryResults',
                                    page: row.sourcePage,
                                    quote: row.sourceText,
                                    value: row.value,
                                  }
                                  jump(draft)
                                  show(draft)
                                }}
                              >
                                Add
                              </Button>
                            )}
                          </article>
                        ))}
                      </section>
                    )}
                    {groups.map((key) => {
                      const entries = r.findings.filter((f: Row) => f.category === key)
                      if (!entries.length) return null
                      return (
                        <div className="group" key={key}>
                          <h3>{title(key)}</h3>
                          {entries.map((f: Row) => (
                            <article className="fact" key={f.id}>
                              <button className="fact-link" onClick={() => jump(f)}>
                                <b>{f.value}</b>
                                <small>
                                  <FileSearch size={14} /> Page {f.page} ·{' '}
                                  {f.evidence === 'MATCHED' ? 'Quote matched' : 'Unsupported quote'}
                                </small>
                              </button>
                              {f.original_value !== f.value && (
                                <small>Original · {f.original_value ?? 'Added manually'}</small>
                              )}
                              <div className="between">
                                <Status value={f.status} />
                                {can && (
                                  <div className="flex">
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      title="Verify"
                                      disabled={busy || f.status === 'VERIFIED'}
                                      onClick={() =>
                                        update(
                                          () => api.post('/findings/' + f.id + '/verify', { note }),
                                          'Verified',
                                        )
                                      }
                                    >
                                      <Check />
                                    </Button>
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      title="Edit"
                                      onClick={() => {
                                        jump(f)
                                        show(f)
                                      }}
                                    >
                                      <Pencil />
                                    </Button>
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      title="Reject"
                                      disabled={busy || f.status === 'REJECTED'}
                                      onClick={() =>
                                        update(
                                          () =>
                                            api.patch('/findings/' + f.id, {
                                              action: 'REJECTED',
                                              note,
                                            }),
                                          'Rejected',
                                        )
                                      }
                                    >
                                      <X />
                                    </Button>
                                  </div>
                                )}
                              </div>
                            </article>
                          ))}
                        </div>
                      )
                    })}
                    {!r.findings.length && !preview.length && (
                      <Empty text="No findings were recognized. Check Source text or add a finding from the document." />
                    )}
                  </>
                )}
              </div>
              {can && (
                <div className="review-actions">
                  {pending.length > 0 && r.pendingVersion && tab === 'Findings' && (
                    <div className="between">
                      <small>
                        {pending.length} pending {pending.length === 1 ? 'finding' : 'findings'}
                      </small>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          confirmBatch({
                            version: r.pendingVersion,
                            count: pending.length,
                            unsupported: pending.filter((f) => f.evidence !== 'MATCHED').length,
                          })
                        }
                      >
                        <CheckCheck /> Verify all
                      </Button>
                    </div>
                  )}
                  <input
                    placeholder="Review note"
                    aria-label="Review note"
                    value={note}
                    onChange={(e) => write(e.target.value)}
                  />
                  <div className="between">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!note.trim() || busy}
                      onClick={() =>
                        update(() => api.post(endpoint + '/notes', { note }), 'Note added')
                      }
                    >
                      Save note
                    </Button>
                    <Button
                      size="sm"
                      disabled={
                        busy ||
                        r.findings.some((f: Row) => f.status === 'PENDING') ||
                        !r.findings.some((f: Row) => f.status === 'VERIFIED')
                      }
                      onClick={() =>
                        update(() => api.post(endpoint + '/approve', { note }), 'Record approved')
                      }
                    >
                      <Check />
                      Approve record
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>
      {batch && (
        <Modal title="Verify all pending findings?" close={() => confirmBatch(undefined)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              if (stale || busy || (batch.unsupported > 0 && !note.trim())) return
              update(
                async () => {
                  try {
                    await api.post(endpoint + '/verify-all', {
                      pendingVersion: batch.version,
                      note,
                    })
                  } catch (error) {
                    void query.refetch()
                    throw error
                  }
                },
                batch.count + ' ' + (batch.count === 1 ? 'finding' : 'findings') + ' verified',
              )
            }}
          >
            <div className="break-words">
              <b>{d.patient}</b>
              <p>{d.filename}</p>
            </div>
            {stale ? (
              <p className="hint mismatch" role="alert">
                The record changed. Close this window and review the latest findings.
              </p>
            ) : (
              <>
                <p>
                  Confirm you checked all <b>{batch.count}</b> pending{' '}
                  {batch.count === 1 ? 'finding' : 'findings'} against the source. Verified and
                  rejected findings stay unchanged. Approval is a separate step.
                </p>
                {r?.nameMismatch && (
                  <p className="hint mismatch" role="alert">
                    The name on the report differs from the selected patient. Check the patient
                    before continuing.
                  </p>
                )}
                {batch.unsupported > 0 && (
                  <p className="hint mismatch" role="alert">
                    {batch.unsupported} {batch.unsupported === 1 ? 'quote could' : 'quotes could'}{' '}
                    not be matched. Describe how you checked the evidence manually.
                  </p>
                )}
                <label>
                  Verification note {batch.unsupported ? '(required)' : '(optional)'}
                  <textarea
                    maxLength={1500}
                    value={note}
                    required={!!batch.unsupported}
                    onChange={(e) => write(e.target.value)}
                  />
                </label>
              </>
            )}
            <div className="between">
              <Button type="button" variant="outline" onClick={() => confirmBatch(undefined)}>
                Cancel
              </Button>
              <Button disabled={busy || !!stale || (!!batch.unsupported && !note.trim())}>
                <CheckCheck />
                Verify {batch.count} {batch.count === 1 ? 'finding' : 'findings'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {edit && (
        <Modal
          title={edit.id ? 'Correct finding' : 'Add missing finding'}
          close={() => show(undefined)}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const data = Object.fromEntries(new FormData(e.currentTarget))
              update(
                () =>
                  edit.id
                    ? api.patch('/findings/' + edit.id, { value: data.value, note: data.note })
                    : api.post(endpoint + '/findings', { ...data, page: Number(data.page) }),
                'Saved for review',
              )
            }}
          >
            {!edit.id && (
              <>
                <label>
                  Category
                  <select name="category" defaultValue={edit.category}>
                    {groups.map((g) => (
                      <option key={g} value={g}>
                        {title(g)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Source page
                  <input
                    type="number"
                    name="page"
                    min="1"
                    max={r?.pages.length}
                    defaultValue={page}
                    required
                  />
                </label>
                <label>
                  Source quote
                  <textarea name="quote" defaultValue={edit.quote} required />
                </label>
              </>
            )}
            <label>
              Value
              <input name="value" required defaultValue={edit.value} />
            </label>
            <label>
              Review note
              <input name="note" defaultValue={note} />
            </label>
            <Button disabled={busy}>Save finding</Button>
          </form>
        </Modal>
      )}
    </>
  )
}
