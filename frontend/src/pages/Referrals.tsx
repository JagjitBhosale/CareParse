import { Link, useNavigate, useParams } from 'react-router-dom'
import { useState } from 'react'
import { Plus, ArrowLeft, ArrowRight } from 'lucide-react'
import { Button } from '../components/ui/button'
import {
  Heading,
  Empty,
  Loading,
  Modal,
  PatientSelect,
  Status,
  SearchBox,
  Pager,
  useList,
  Filter,
} from '../components/Common'
import { useAction, useData } from '../hooks/data'
import { useSession } from '../contexts/session'
import type { Row, Page } from '../types'
import { api } from '../services/api'
import { date, time, title } from '../utils/format'
function ReferralForm({ r, close }: { r?: Row; close: () => void }) {
  const [patient, set] = useState(''),
    [index, go] = useState(1),
    [selected, pick] = useState<string[]>([])
  const docs = useData<Page>(patient ? '/documents?patientId=' + patient + '&page=' + index : '')
  const users = useData<Row[]>('/users'),
    nav = useNavigate(),
    { act, busy } = useAction()
  return (
    <Modal title={r ? 'Update referral' : 'New referral'} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          const data = Object.fromEntries(new FormData(e.currentTarget))
          const body = { ...data, reviewer: data.reviewer || null }
          void act(async () => {
            if (r) await api.patch('/referrals/' + r.id, body)
            else {
              const x = await api.post('/referrals', {
                ...body,
                patientId: patient,
                documents: selected,
              })
              nav('/referrals/' + x.data.id)
            }
            close()
          })
        }}
      >
        {!r && (
          <>
            <PatientSelect
              value={patient}
              change={(s) => {
                set(s)
                pick([])
                go(1)
              }}
            />
            <label>
              Referring organization
              <input required name="referrer" />
            </label>
            <label>
              Specialty
              <input required name="specialty" />
            </label>
            <label>
              Referral date
              <input
                type="date"
                required
                name="date"
                defaultValue={new Date().toISOString().slice(0, 10)}
              />
            </label>
            {!!docs.data?.total && (
              <fieldset>
                <legend>Associated documents</legend>
                {docs.data.items.map((d) => (
                  <label className="check" key={d.id}>
                    <input
                      type="checkbox"
                      checked={selected.includes(d.id)}
                      onChange={(e) =>
                        pick(
                          e.target.checked
                            ? [...selected, d.id]
                            : selected.filter((id) => id !== d.id),
                        )
                      }
                    />
                    {d.filename}
                  </label>
                ))}
                {docs.data.total > 12 && <Pager data={docs.data} go={go} />}
              </fieldset>
            )}
          </>
        )}
        <label>
          Assigned reviewer
          <select name="reviewer" defaultValue={r?.reviewer || ''}>
            <option value="">Unassigned</option>
            {users.data
              ?.filter((u) => u.role !== 'STAFF')
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Missing information
          <input name="missing" defaultValue={r?.missing} />
        </label>
        <label>
          Notes
          <textarea name="notes" defaultValue={r?.notes} />
        </label>
        <Button disabled={busy}>Save referral</Button>
      </form>
    </Modal>
  )
}
export function Referrals() {
  const { id } = useParams(),
    l = useList('/referrals', '', 70, true),
    [show, set] = useState(false),
    u = useSession(),
    { act, busy } = useAction()
  const detail = useData(id ? '/referrals/' + id : ''),
    r = detail.data
  const states = Object.keys(l.data?.transitions || {})
  const move = (rid: string, status: string) =>
    void act(
      () => api.patch('/referrals/' + rid + '/status', { status }),
      'Referral moved to ' + title(status),
    )
  if (id && !r) return <Loading query={detail} />
  return (
    <>
      {id && (
        <Link className="more mb-4" to="/referrals">
          <ArrowLeft size={15} />
          Referrals
        </Link>
      )}
      <Heading
        text={r ? r.patient : 'Referrals'}
        sub={
          r
            ? r.specialty + ' · ' + r.referrer + ' · ' + r.day
            : 'Coordinate handoffs and track review decisions.'
        }
      >
        {u.canReview && (
          <Button onClick={() => set(true)}>
            {r ? (
              'Edit referral'
            ) : (
              <>
                <Plus /> New referral
              </>
            )}
          </Button>
        )}
      </Heading>
      {r ? (
        <div className="split">
          <div className="stack">
            <section className="panel stack">
              <div className="between">
                <h2>Referral details</h2>
                <Status value={r.status} />
              </div>
              <Link className="link" to={'/patients/' + r.patient_id}>
                Open patient record
              </Link>
              <h3>Reviewer</h3>
              {r.assignee || 'Unassigned'}
              <h3>Missing information</h3>
              {r.missing || 'None recorded'}
              <h3>Notes</h3>
              {r.notes || 'No notes'}
              {u.canReview && (
                <div className="flex gap-2 flex-wrap">
                  {r.next.map((s: string) => (
                    <Button
                      disabled={busy}
                      key={s}
                      variant={s === 'DECLINED' ? 'danger' : 'outline'}
                      onClick={() => move(r.id, s)}
                    >
                      <ArrowRight />
                      {title(s)}
                    </Button>
                  ))}
                </div>
              )}
            </section>
            <section className="panel">
              <h2>Associated documents</h2>
              {r.documents.map((d: Row) => (
                <Link className="row" key={d.id} to={'/review/' + d.id}>
                  <div>
                    {d.filename}
                    {d.missing?.map((f: Row, i: number) => (
                      <small key={i}>Flagged · {f.value}</small>
                    ))}
                  </div>
                  <ArrowRight size={17} />
                </Link>
              ))}
              {!r.documents.length && <Empty />}
            </section>
          </div>
          <aside className="panel">
            <h2>Status history</h2>
            {r.history.map((h: Row) => (
              <div className="row" key={h.id}>
                <div>
                  <b>{h.name}</b>
                  <small>
                    {date(h.created_at)} · {time(h.created_at)}
                  </small>
                </div>
                <Status value={h.status} />
              </div>
            ))}
          </aside>
        </div>
      ) : !l.data ? (
        <Loading query={l.query} />
      ) : (
        <>
          <div className="tools">
            <SearchBox placeholder="Search referrals" value={l.q} onChange={l.filter} />
            <Filter all="All stages" value={l.status} change={l.byStatus} options={states} />
          </div>
          <div className="kanban">
            {states
              .filter((s) => !l.status || l.status === s)
              .map((s) => {
                const group = l.data!.items.filter((r) => r.status === s)
                return (
                  <section key={s}>
                    <div className="between">
                      <Status value={s} />
                      <b>{group.length}</b>
                    </div>
                    {group.map((r) => (
                      <article className="panel stack" key={r.id}>
                        <Link to={'/referrals/' + r.id}>
                          <h3>{r.patient}</h3>
                          <p>{r.specialty}</p>
                          <small>
                            {r.referrer} · {r.day}
                          </small>
                        </Link>
                        <small>{r.assignee || 'Unassigned'}</small>
                        {u.canReview && !!l.data!.transitions[s].length && (
                          <select
                            aria-label={'Move ' + r.patient}
                            value=""
                            disabled={busy}
                            onChange={(e) => move(r.id, e.target.value)}
                          >
                            <option disabled value="">
                              Move to…
                            </option>
                            {l.data!.transitions[s].map((t) => (
                              <option key={t} value={t}>
                                {title(t)}
                              </option>
                            ))}
                          </select>
                        )}
                      </article>
                    ))}
                    {!group.length && <small>No referrals</small>}
                  </section>
                )
              })}
          </div>
          <Pager data={l.data} go={l.setPage} />
        </>
      )}
      {show && <ReferralForm r={r} close={() => set(false)} />}
    </>
  )
}
