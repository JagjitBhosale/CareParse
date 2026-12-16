import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Users,
  Files,
  Waypoints,
  ClipboardCheck,
  Upload,
  ChevronRight,
  Clock3,
  CheckCircle2,
} from 'lucide-react'
import {
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  ResponsiveContainer,
  Tooltip,
  BarChart,
  Bar,
  Cell,
} from 'recharts'
import { useData } from '../hooks/data'
import { Heading, More, Avatar, FileBadge, Status, Loading, Empty } from '../components/Common'
import { Button } from '../components/ui/button'
import { date, title, name, time } from '../utils/format'
import type { Row } from '../types'
const colors = ['#2886db', '#20ae9b', '#81bff1', '#8873df', '#e7a44c', '#6886a2', '#65b9bb']
const tip = {
  background: 'var(--paper)',
  border: '1px solid var(--line)',
  borderRadius: 10,
  fontSize: 12,
}
export function Overview() {
  const query = useData('/dashboard/stats', true),
    d = query.data
  const [period, set] = useState(7)
  if (!d) return <Loading query={query} />
  const m = d.metrics
  const cards = [
    ['Total patients', d.patients, Users, '/patients'],
    ['Documents', d.documents, Files, '/documents'],
    ['Pending reviews', d.pending, ClipboardCheck, '/review'],
    ['Active referrals', d.referrals, Waypoints, '/referrals'],
  ] as const
  const series = d.activity.slice(-period).map((r: Row) => ({
    ...r,
    day: new Date(r.day + 'T12:00').toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    }),
  }))
  const stages = d.statuses.map((r: Row) => ({ ...r, name: title(r.name) }))
  return (
    <div className="overview">
      <div className="min-w-0">
        <Heading
          text="Overview"
          sub={new Date().toLocaleDateString('en-US', {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
            year: 'numeric',
          })}
        >
          <Button asChild>
            <Link to="/documents">
              <Upload />
              Upload documents
            </Link>
          </Button>
        </Heading>
        <div className="metrics">
          {cards.map(([label, n, Icon, to], i) => (
            <Link key={label} to={to} className="panel metric">
              <span>{label}</span>
              <i className={'tone t' + i}>
                <Icon size={19} />
              </i>
              <b>{n}</b>
            </Link>
          ))}
        </div>
        <div className="charts">
          <section className="panel">
            <div className="between">
              <h2>Processing activity</h2>
              <select
                aria-label="Activity period"
                value={period}
                onChange={(e) => set(+e.target.value)}
              >
                <option value="7">7 days</option>
                <option value="30">30 days</option>
              </select>
            </div>
            <div className="legend">
              <i />
              Processed
              <i className="failed" />
              Failed
            </div>
            <ResponsiveContainer width="100%" height={178}>
              <AreaChart data={series} margin={{ top: 8, right: 12, left: -27, bottom: 0 }}>
                <defs>
                  <linearGradient id="blue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#449dec" stopOpacity=".35" />
                    <stop offset="100%" stopColor="#449dec" stopOpacity=".01" />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4" />
                <XAxis dataKey="day" axisLine={false} tickLine={false} minTickGap={8} />
                <YAxis allowDecimals={false} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tip} />
                <Area
                  name="Processed"
                  type="monotone"
                  dataKey="processed"
                  fill="url(#blue)"
                  stroke="#2588df"
                  strokeWidth={2.6}
                />
                <Area
                  name="Failed"
                  type="monotone"
                  dataKey="failed"
                  stroke="#f09859"
                  fill="transparent"
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </section>
          <section className="panel">
            <div className="between">
              <h2>Referral status</h2>
              <More to="/referrals" />
            </div>
            {stages.length ? (
              <ResponsiveContainer width="100%" height={206}>
                <BarChart data={stages} margin={{ top: 20, right: 2, left: -32, bottom: 16 }}>
                  <CartesianGrid vertical={false} stroke="var(--line)" />
                  <XAxis
                    dataKey="name"
                    tickLine={false}
                    axisLine={false}
                    interval={0}
                    angle={-22}
                    textAnchor="end"
                    tickFormatter={(s) => (s === 'Information required' ? 'Info needed' : s)}
                  />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={tip} cursor={{ fill: 'var(--surface)' }} />
                  <Bar dataKey="value" name="Referrals" radius={[5, 5, 0, 0]} maxBarSize={34}>
                    {stages.map((s: Row, i: number) => (
                      <Cell key={s.name} fill={colors[i]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <Empty text="No referrals yet" />
            )}
          </section>
        </div>
        <section className="panel">
          <div className="between">
            <h2>Recent documents</h2>
            <More to="/documents" />
          </div>
          {d.recent.length ? (
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Document</th>
                    <th>Patient</th>
                    <th>Uploaded</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {d.recent.map((r: Row) => (
                    <tr key={r.id}>
                      <td>
                        <Link className="file" to={'/review/' + r.id}>
                          <FileBadge />
                          <b>{r.filename}</b>
                        </Link>
                      </td>
                      <td>{name(r)}</td>
                      <td>{date(r.created_at)}</td>
                      <td>
                        <Status value={r.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty text="Upload your first document" />
          )}
        </section>
        <section className="panel mt-4">
          <div className="between">
            <h2>Processing performance</h2>
            <More to="/jobs" label="All jobs" />
          </div>
          <div className="mini">
            {[
              ['Successful', m.completed],
              ['Failed', m.failed],
              ['Avg. duration', m.duration.toFixed(1) + 's'],
              ['Cache hits', Math.round(m.hitRatio * 100) + '%'],
              ['AI requests', m.calls],
            ].map(([k, v]) => (
              <div key={k}>
                {k}
                <b>{v}</b>
              </div>
            ))}
          </div>
        </section>
      </div>
      <aside className="panel quick">
        <h2>Quick access</h2>
        <section>
          <div className="between">
            <h3>Pending reviews</h3>
            <More to="/review" />
          </div>
          {d.tasks.map((t: Row) => (
            <Link className="row" key={t.id} to={'/review/' + t.id}>
              <span className="task-dot" />
              <div>
                <b>{name(t)}</b>
                <small>{t.filename.split(' · ')[0]}</small>
              </div>
              <ChevronRight size={15} />
            </Link>
          ))}
          {!d.pending && <small>All reviews complete</small>}
        </section>
        <section>
          <div className="between">
            <h3>Recent patients</h3>
            <More to="/patients" />
          </div>
          {d.people.map((p: Row) => (
            <Link key={p.id} className="row" to={'/patients/' + p.id}>
              <Avatar text={name(p)} />
              <div>
                <b>{name(p)}</b>
                <small>{p.mrn}</small>
              </div>
              <ChevronRight size={15} />
            </Link>
          ))}
          {!d.people.length && <small>No patients yet</small>}
        </section>
        <section>
          <h3>Document types</h3>
          {d.types.map((t: Row, i: number) => (
            <div className="dist" key={t.name}>
              <div className="between">
                {t.name}
                <b>{t.value}</b>
              </div>
              <div>
                <i
                  style={{ width: (t.value / d.documents) * 100 + '%', background: colors[i % 7] }}
                />
              </div>
            </div>
          ))}
          {!d.types.length && <small>No documents yet</small>}
        </section>
        <section>
          <h3>Recent activity</h3>
          {d.events.map((r: Row, i: number) => (
            <div className="event" key={i}>
              {i ? <Clock3 /> : <CheckCircle2 />}
              <span>
                {r.action}
                <small>
                  {date(r.created_at)} · {time(r.created_at)}
                </small>
              </span>
            </div>
          ))}
        </section>
      </aside>
    </div>
  )
}
