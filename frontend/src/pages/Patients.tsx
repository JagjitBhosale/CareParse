import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Plus, Download, ArrowLeft, Pencil, Upload, MessageSquareText } from 'lucide-react'
import { useSession } from '../contexts/session'
import { useAction, useData } from '../hooks/data'
import { api } from '../services/api'
import { Button } from '../components/ui/button'
import {
  Heading,
  Empty,
  Loading,
  Avatar,
  Modal,
  SearchBox,
  useList,
  Pager,
  Status,
  Filter,
} from '../components/Common'
import { date, name, save, title } from '../utils/format'
import type { Row } from '../types'
const genders = ['female', 'male', 'other', 'unknown']
function PatientForm({ p, close }: { p?: Row; close: () => void }) {
  const { act, busy } = useAction(),
    nav = useNavigate()
  return (
    <Modal title={p ? 'Edit patient' : 'New patient'} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          const b = Object.fromEntries(new FormData(e.currentTarget))
          void act(async () => {
            const result = p
              ? await api.patch('/patients/' + p.id, b)
              : await api.post('/patients', b)
            close()
            nav('/patients/' + result.data.id)
          })
        }}
      >
        <p>Use fictional details only.</p>
        {['first_name', 'last_name', 'dob', 'mrn', 'contact'].map((k) => (
          <label key={k}>
            {k === 'dob' ? 'Date of birth' : k === 'mrn' ? 'Medical record number' : title(k)}
            <input
              type={k === 'dob' ? 'date' : 'text'}
              required
              name={k}
              defaultValue={p?.[k]}
              maxLength={140}
            />
          </label>
        ))}
        <label>
          Gender
          <select name="gender" defaultValue={p?.gender || 'unknown'}>
            {genders.map((s) => (
              <option key={s} value={s}>
                {title(s)}
              </option>
            ))}
          </select>
        </label>
        <Button disabled={busy}>Save patient</Button>
      </form>
    </Modal>
  )
}
export function Patients() {
  const [show, set] = useState(false),
    l = useList('/patients')
  return (
    <>
      <Heading text="Patients" sub="Patient directory and verified records">
        <Button onClick={() => set(true)}>
          <Plus />
          New patient
        </Button>
      </Heading>
      <div className="panel">
        <div className="tools">
          <SearchBox placeholder="Search by name or MRN" value={l.q} onChange={l.filter} />
          <Filter value={l.type} change={l.byType} options={genders} all="All genders" />
        </div>
        {l.data ? (
          <>
            {l.data.items.length ? (
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Patient</th>
                      <th>MRN</th>
                      <th>Date of birth</th>
                      <th>Gender</th>
                      <th>Documents</th>
                      <th>Contact</th>
                    </tr>
                  </thead>
                  <tbody>
                    {l.data.items.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <Link className="file" to={'/patients/' + p.id}>
                            <Avatar text={name(p)} />
                            <b>{name(p)}</b>
                          </Link>
                        </td>
                        <td>{p.mrn}</td>
                        <td>{p.birth_date}</td>
                        <td>{title(p.gender)}</td>
                        <td>{p.documents}</td>
                        <td>{p.contact}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty text="No matching patients" />
            )}
            <Pager data={l.data} go={l.setPage} />
          </>
        ) : (
          <Loading query={l.query} />
        )}
      </div>
      {show && <PatientForm close={() => set(false)} />}
    </>
  )
}
export function Patient() {
  const { id } = useParams(),
    u = useSession(),
    query = useData('/patients/' + id, true),
    p = query.data,
    [show, set] = useState(false),
    { act, busy } = useAction()
  if (!p) return <Loading query={query} />
  return (
    <>
      <Link className="more mb-3" to="/patients">
        <ArrowLeft size={14} />
        Patients
      </Link>
      <Heading text={name(p)} sub={[p.mrn, p.dob, title(p.gender), p.contact].join('  ·  ')}>
        <Button variant="outline" onClick={() => set(true)}>
          <Pencil />
          Edit
        </Button>
        <Button asChild variant="outline">
          <Link to={'/assistant?patient=' + id}>
            <MessageSquareText />
            Ask
          </Link>
        </Button>
        <Button asChild>
          <Link to={'/documents?patient=' + id}>
            <Upload />
            Upload
          </Link>
        </Button>
      </Heading>
      <div className="split">
        <div className="stack">
          <section className="panel">
            <div className="between">
              <h2>Clinical findings</h2>
              {u.canReview && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy || !p.documents.some((d: Row) => d.review === 'APPROVED')}
                  onClick={() =>
                    void act(async () => {
                      const r = await api.get('/patients/' + id + '/fhir')
                      save(
                        new Blob([JSON.stringify(r.data, null, 2)], {
                          type: 'application/fhir+json',
                        }),
                        p.mrn + '.json',
                      )
                    }, 'FHIR bundle downloaded')
                  }
                >
                  <Download />
                  Export approved FHIR
                </Button>
              )}
            </div>
            {[true, false].map((verified) => (
              <section className="group" key={String(verified)}>
                <h3>
                  {verified ? 'Verified · Approved records' : 'Extracted · Awaiting approval'}
                </h3>
                {p.findings
                  .filter(
                    (f: Row) =>
                      f.status !== 'REJECTED' &&
                      (f.record_status === 'APPROVED' && f.status === 'VERIFIED') === verified,
                  )
                  .map((f: Row) => (
                    <Link
                      key={f.id}
                      className="row"
                      to={'/review/' + f.document_id + '?page=' + f.page}
                    >
                      <div>
                        <small>{title(f.category)}</small>
                        <b>{f.value}</b>
                      </div>
                      <Status value={f.status} />
                    </Link>
                  ))}
                {!p.findings.some(
                  (f: Row) =>
                    f.status !== 'REJECTED' && (f.record_status === 'APPROVED') === verified,
                ) && <small>None recorded</small>}
              </section>
            ))}
          </section>
        </div>
        <aside className="stack">
          <section className="panel">
            <h2>Documents</h2>
            {p.documents.map((d: Row) => (
              <Link key={d.id} className="row" to={'/review/' + d.id}>
                {d.filename}
                <Status value={d.status} />
              </Link>
            ))}
            {!p.documents.length && <Empty />}
          </section>
          <section className="panel">
            <h2>Referral history</h2>
            {p.referrals.map((r: Row) => (
              <Link className="row" key={r.id} to={'/referrals/' + r.id}>
                {r.specialty}
                <Status value={r.status} />
              </Link>
            ))}
            {!p.referrals.length && <Empty />}
          </section>
          <section className="panel">
            <h2>Activity timeline</h2>
            {p.timeline.map((e: Row, i: number) => (
              <div className="row" key={i}>
                {e.action}
                <small>{date(e.created_at)}</small>
              </div>
            ))}
          </section>
        </aside>
      </div>
      {show && <PatientForm p={p} close={() => set(false)} />}
    </>
  )
}
