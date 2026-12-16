import { useState } from 'react'
import { ArrowRight, FileCheck2, LockKeyhole, ScanLine } from 'lucide-react'
import { toast } from 'sonner'
import { Brand, Notice } from '../layouts/Shell'
import { Button } from '../components/ui/button'
import { api, setToken, errorText } from '../services/api'
import { useData } from '../hooks/data'
export function SignIn({ done }: { done: () => void }) {
  const [register, set] = useState(false),
    [busy, working] = useState(false)
  const options = useData('/auth/options')
  async function submit(path: string, data: object) {
    working(true)
    try {
      const r = await api.post('/auth/' + path, data)
      setToken(r.data.token)
      done()
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      working(false)
    }
  }
  return (
    <div className="login">
      <div className="intro">
        <Brand />
        <div>
          <Notice />
          <h1>From clinical files to reviewed records.</h1>
          <p>Follow each finding back to its source and keep referrals moving through review.</p>
          <div className="example">
            <div className="between">
              <span className="flex items-center gap-2">
                <ScanLine size={18} /> Discharge summary
              </span>
              <small>Page 2</small>
            </div>
            <hr />
            <p>Source excerpt</p>
            <mark>History: Asthma documented in 2021</mark>
            <div className="between">
              <span className="flex items-center gap-2">
                <FileCheck2 size={17} /> Evidence matched
              </span>
              <small>Example record</small>
            </div>
          </div>
        </div>
      </div>
      <section>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            void submit(
              register ? 'register' : 'login',
              Object.fromEntries(new FormData(e.currentTarget)),
            )
          }}
        >
          <h1>{register ? 'Create a workspace' : 'Welcome back'}</h1>
          <p>
            {register
              ? 'Register a new synthetic training organization.'
              : 'Sign in to your CareParse workspace.'}
          </p>
          {register && (
            <>
              <label>
                Name
                <input name="name" required />
              </label>
              <label>
                Organization
                <input name="organization" required />
              </label>
            </>
          )}
          <label>
            Email address
            <input type="email" autoComplete="username" name="email" required />
          </label>
          <label>
            Password
            <input
              type="password"
              name="password"
              autoComplete={register ? 'new-password' : 'current-password'}
              minLength={register ? 12 : 1}
              placeholder={register ? 'At least 12 characters' : ''}
              required
            />
          </label>
          <Button disabled={busy}>
            {register ? 'Create workspace' : 'Sign in'} <ArrowRight />
          </Button>
          <button type="button" className="link" onClick={() => set(!register)}>
            {register ? 'Back to sign in' : 'Register an organization'}
          </button>
          {options.data?.demo && (
            <>
              <hr />
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void submit('demo', {})}
              >
                Explore demo workspace <ArrowRight />
              </Button>
              <small>Shared fictional records · Simulated AI</small>
            </>
          )}
          <small className="flex items-center gap-2">
            <LockKeyhole size={14} />
            Never enter real patient information.
          </small>
        </form>
      </section>
    </div>
  )
}
