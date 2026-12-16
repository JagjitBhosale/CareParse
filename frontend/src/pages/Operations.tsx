import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, RotateCcw, Plus } from 'lucide-react'
import {
  Status,
  Heading,
  Filter,
  Empty,
  Loading,
  SearchBox,
  Pager,
  useList,
  Modal,
  Avatar,
} from '../components/Common'
import { Button } from '../components/ui/button'
import { useSession } from '../contexts/session'
import { useAction, useData } from '../hooks/data'
import { api } from '../services/api'
import { date, time, title } from '../utils/format'
import type { Row } from '../types'
const stages = [
  'QUEUED',
  'DOWNLOADING',
  'EXTRACTING_TEXT',
  'CLASSIFYING',
  'EXTRACTING_CLINICAL_DATA',
  'VALIDATING',
  'GENERATING_EMBEDDINGS',
  'REVIEW_REQUIRED',
  'COMPLETED',
  'FAILED',
]
export function Operations({ audit = false }: { audit?: boolean }) {
  const { id } = useParams(),
    user = useSession(),
    l = useList(audit ? '/audit-logs' : '/jobs', '', 15, true)
  const stats = useData('/dashboard/stats', true),
    m = stats.data?.metrics,
    detail = useData(id ? '/jobs/' + id : '', true),
    j = detail.data,
    { act, busy } = useAction()
  if (id && !j) return <Loading query={detail} />
  return (
    <>
      {id && (
        <Link className="more mb-3" to="/jobs">
          <ArrowLeft size={16} />
          Jobs
        </Link>
      )}
      <Heading
        text={audit ? 'Audit Logs' : j ? j.filename : 'Processing Jobs'}
        sub={
          audit
            ? 'Organization activity and request references.'
            : j
              ? 'Job ' + j.id
              : 'Live queue status and processing performance.'
        }
      >
        {j?.status === 'FAILED' && user.admin && (
          <Button
            disabled={busy}
            onClick={() => void act(() => api.post('/jobs/' + id + '/retry'), 'Job requeued')}
          >
            <RotateCcw />
            Retry
          </Button>
        )}
      </Heading>
      {j ? (
        <section className="panel">
          <div className="between">
            <Status value={j.status} />
            <Link className="link" to={'/review/' + j.document_id}>
              Open document
            </Link>
          </div>
          <progress value={j.progress} max="100" />
          <p>
            {j.progress}% · Attempt {j.attempts} · {j.seconds?.toFixed(2) ?? '—'}s {j.error}
          </p>
          {j.history.map((s: Row, i: number) => (
            <div className="row" key={i}>
              <b>
                {title(s.stage)} {s.error}
              </b>
              <small>
                {date(s.at)} · {new Date(s.at).toLocaleTimeString()}
              </small>
            </div>
          ))}
        </section>
      ) : (
        <>
          {!audit && m && (
            <div className="panel mini mb-4">
              {Object.entries({
                active: m.active,
                waiting: m.waiting,
                completed: m.completed,
                failed: m.failed,
                retries: m.retries,
                queue_depth: m.depth,
                concurrency: m.concurrency,
                avg_seconds: m.duration.toFixed(2),
                'AI requests': m.calls,
                tokens: m.tokens ?? '—',
                cache_hits: Math.round(m.hitRatio * 100) + '%',
              }).map(([k, v]) => (
                <div key={k}>
                  {k === 'AI requests' ? k : title(k)}
                  <b>{v}</b>
                </div>
              ))}
            </div>
          )}
          <section className="panel">
            <div className="tools">
              <SearchBox
                placeholder={audit ? 'Search action or actor' : 'Search jobs'}
                value={l.q}
                onChange={l.filter}
              />
              {!audit && (
                <Filter value={l.status} all="All stages" change={l.byStatus} options={stages} />
              )}
            </div>
            {!l.data ? (
              <Loading query={l.query} />
            ) : (
              <>
                {!l.data.items.length ? (
                  <Empty />
                ) : (
                  <div className="scroll">
                    <table>
                      <thead>
                        <tr>
                          {(audit
                            ? ['Action', 'Member', 'Time', 'Request ID']
                            : ['Document', 'Stage', 'Attempts', 'Elapsed', 'Progress']
                          ).map((s) => (
                            <th key={s}>{s}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {l.data.items.map((r) => (
                          <tr key={r.id}>
                            {audit ? (
                              <>
                                <td>{r.action}</td>
                                <td>{r.name}</td>
                                <td>
                                  {date(r.created_at)} · {time(r.created_at)}
                                </td>
                                <td>{r.request_id || 'System'}</td>
                              </>
                            ) : (
                              <>
                                <td>
                                  <Link className="link" to={'/jobs/' + r.id}>
                                    {r.filename}
                                  </Link>
                                </td>
                                <td>
                                  <Status value={r.status} />
                                </td>
                                <td>{r.attempts}</td>
                                <td>{r.seconds?.toFixed(2) ?? '—'} s</td>
                                <td>{r.progress}%</td>
                              </>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <Pager data={l.data} go={l.setPage} />
              </>
            )}
          </section>
        </>
      )}
    </>
  )
}
const roles = ['ADMIN', 'REVIEWER', 'STAFF']
export function Settings() {
  const u = useSession(),
    list = useData<Row[]>('/users'),
    [show, set] = useState(false),
    { act, busy } = useAction()
  return (
    <>
      <Heading
        text="Settings"
        sub={u.organization + ' · ' + (u.demo ? 'Shared demo organization' : 'Synthetic workspace')}
      />
      <div className="split">
        <section className="panel">
          <div className="between">
            <h2>Organization members</h2>
            {u.admin && !u.demo && (
              <Button size="sm" onClick={() => set(true)}>
                <Plus />
                Add member
              </Button>
            )}
          </div>
          {!list.data ? (
            <Loading query={list} />
          ) : (
            list.data.map((m) => (
              <div className="row" key={m.id}>
                <Avatar text={m.name} />
                <div>
                  <b>{m.name}</b>
                  <small>{m.email}</small>
                </div>
                {u.admin && !u.demo && u.id !== m.id ? (
                  <select
                    aria-label={'Role for ' + m.name}
                    disabled={busy}
                    value={m.role}
                    onChange={(e) =>
                      void act(() => api.patch('/users/' + m.id, { role: e.target.value }))
                    }
                  >
                    {roles.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                ) : (
                  <Status value={m.role} />
                )}
              </div>
            ))
          )}
        </section>
        <aside className="panel stack">
          <h2>My profile</h2>
          <div className="row">
            <Avatar text={u.name} />
            <div>
              <b>{u.name}</b>
              <small>{u.email}</small>
            </div>
          </div>
          <p>
            Signed in as {title(u.role)}.{' '}
            {u.demo
              ? 'Demo memberships are fixed. Create a separate organization to manage your own team.'
              : 'Changing a member’s role ends their existing sessions.'}
          </p>
          <p>
            Training environment. Use fictional data only. This application does not provide medical
            advice.
          </p>
        </aside>
      </div>
      {show && (
        <Modal title="New member" close={() => set(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const b = Object.fromEntries(new FormData(e.currentTarget))
              void act(async () => {
                await api.post('/users', b)
                set(false)
              })
            }}
          >
            <label>
              Name
              <input name="name" required />
            </label>
            <label>
              Email
              <input name="email" type="email" required />
            </label>
            <label>
              Password
              <input type="password" minLength={12} name="password" required />
            </label>
            <label>
              Role
              <select name="role" defaultValue="STAFF">
                {roles.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            <Button disabled={busy}>Create member</Button>
          </form>
        </Modal>
      )}
    </>
  )
}
