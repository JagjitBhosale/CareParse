import { useState, type ReactNode } from 'react'
import { NavLink, Link, Outlet, useNavigate, useLocation } from 'react-router-dom'
import {
  Bell,
  Menu,
  Moon,
  Sun,
  LogOut,
  ShieldCheck,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
} from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { navigation } from './navigation'
import { useSession } from '../contexts/session'
import { api, setToken, errorText } from '../services/api'
import { title, name } from '../utils/format'
import { useData } from '../hooks/data'
import { Avatar, Empty, Modal } from '../components/Common'
import { Button } from '../components/ui/button'
import type { Page, Row } from '../types'
export function Brand() {
  return (
    <Link to="/" className="brand" aria-label="CareParse home">
      <span>
        <Plus strokeWidth={3.7} />
      </span>
      <b>
        Care<span>Parse</span>
      </b>
    </Link>
  )
}
export function Notice() {
  return (
    <span className="notice">
      <ShieldCheck size={15} />
      Synthetic data only
    </span>
  )
}
function Lookup({ close }: { close: () => void }) {
  const [q, set] = useState('')
  const find = (url: string) => (q.trim() ? '/' + url + '?limit=5&q=' + encodeURIComponent(q) : '')
  const p = useData<Page>(find('patients')),
    d = useData<Page>(find('documents')),
    r = useData<Page>(find('referrals'))
  const items = [
    ...(p.data?.items || []).map((i) => ['/patients/' + i.id, name(i), i.mrn]),
    ...(d.data?.items || []).map((i) => ['/review/' + i.id, i.filename, 'Document']),
    ...(r.data?.items || []).map((i) => ['/referrals/' + i.id, i.patient, i.specialty]),
  ]
  return (
    <Modal title="Search workspace" close={close}>
      <input
        autoFocus
        placeholder="Search patients, files and referrals"
        type="search"
        value={q}
        onChange={(e) => set(e.target.value)}
      />
      {items.map(([url, text, sub]) => (
        <Link key={url} to={url} onClick={close} className="row">
          {text}
          <small>{sub}</small>
        </Link>
      ))}
      {!!q && !items.length && !p.isFetching && !r.isFetching && !d.isFetching && (
        <Empty text="No matching records" />
      )}
    </Modal>
  )
}
export function Shell({ onLogout }: { onLogout: () => void }) {
  const user = useSession(),
    loc = useLocation(),
    nav = useNavigate(),
    cache = useQueryClient()
  const [overlay, set] = useState(''),
    [compact, toggle] = useState<boolean>(),
    [dark, theme] = useState(document.documentElement.classList.contains('dark'))
  const stats = useData('/dashboard/stats', true)
  const close = () => set('')
  async function change(orgId: string) {
    try {
      const r = await api.post('/auth/switch', { orgId })
      setToken(r.data.token)
      cache.clear()
      nav('/')
      window.location.reload()
    } catch (e) {
      toast.error(errorText(e))
    }
  }
  const rail = compact ?? (loc.pathname.startsWith('/review/') || loc.pathname === '/documents')
  return (
    <div className={'shell ' + (rail ? 'rail ' : '') + (overlay === 'menu' ? 'open' : '')}>
      {overlay === 'menu' && (
        <button className="shade" onClick={close} aria-label="Close navigation" />
      )}
      <aside className="sidebar">
        <Brand />
        <div className="nav-caption">Workspace</div>
        <nav>
          {navigation
            .filter(([url]) => url !== '/audit' || user.admin)
            .map(([url, text, Icon]) => (
              <NavLink
                to={url}
                end={url === '/'}
                key={url}
                title={text}
                aria-label={text}
                onClick={close}
              >
                <Icon size={18} />
                <span>{text}</span>
                {url === '/review' && !!stats.data?.pending && <em>{stats.data.pending}</em>}
              </NavLink>
            ))}
        </nav>
        <div className="bottom">
          <button
            className="collapse-nav"
            onClick={() => toggle(!rail)}
            aria-label={rail ? 'Expand menu' : 'Collapse menu'}
            title="Toggle navigation"
          >
            {rail ? <PanelLeftOpen /> : <PanelLeftClose />}
            <span>{rail ? 'Expand' : 'Collapse'} menu</span>
          </button>
          <Link to="/settings" className="profile" onClick={close}>
            <Avatar text={user.name} />
            <span>
              <b>{user.name}</b>
              <small>{title(user.role)}</small>
            </span>
          </Link>
        </div>
      </aside>
      <div className="workspace">
        <div className="bar">
          <Button
            size="icon"
            variant="ghost"
            className="menu-button"
            aria-label="Navigation"
            onClick={() => set('menu')}
          >
            <Menu />
          </Button>
          <div className="org">
            {user.memberships.length > 1 ? (
              <select
                aria-label="Organization"
                value={user.org}
                onChange={(e) => void change(e.target.value)}
              >
                {user.memberships.map((m) => (
                  <option value={m.id} key={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            ) : (
              <b>{user.organization}</b>
            )}
          </div>
          <Notice />
          <div className="bar-actions">
            <button
              className="bar-search"
              onClick={() => set('search')}
              aria-label="Search workspace"
            >
              <Search size={16} />
              <span>Search workspace</span>
            </button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Toggle theme"
              onClick={() => {
                document.documentElement.classList.toggle('dark')
                theme(!dark)
                localStorage.setItem('theme', dark ? 'light' : 'dark')
              }}
            >
              {dark ? <Sun /> : <Moon />}
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="bell"
              aria-label="Notifications"
              onClick={() => set('alerts')}
            >
              <Bell />
              {(stats.data?.pending || stats.data?.metrics.failed) > 0 && <i />}
            </Button>
            <button aria-label="Profile" onClick={() => nav('/settings')}>
              <Avatar text={user.name} />
            </button>
            <Button size="icon" variant="ghost" aria-label="Sign out" onClick={onLogout}>
              <LogOut />
            </Button>
          </div>
        </div>
        <main key={loc.pathname}>
          <Outlet />
        </main>
      </div>
      {overlay === 'search' && <Lookup close={close} />}
      {overlay === 'alerts' && (
        <Modal title="Notifications" close={close}>
          <Link className="row" to="/review" onClick={close}>
            {stats.data?.pending ?? 0} records awaiting review
          </Link>
          <Link className="row" to="/jobs" onClick={close}>
            {stats.data?.metrics.failed ?? 0} failed processing jobs
          </Link>
          {stats.data?.tasks.map((t: Row) => (
            <Link className="row" key={t.id} to={'/review/' + t.id} onClick={close}>
              {t.filename}
            </Link>
          ))}
        </Modal>
      )}
    </div>
  )
}
