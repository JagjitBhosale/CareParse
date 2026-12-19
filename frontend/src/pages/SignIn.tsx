import { useState } from 'react'
import { isAxiosError } from 'axios'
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
  const status = isAxiosError(options.error) ? options.error.response?.status : undefined
  const ready = !!options.data && !options.isError
  async function submit(path: string, data: object) {
    if (!ready || busy) return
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
          {options.isError && (
            <div className="hint mismatch" role="alert">
              <p>
                {status === 429
                  ? 'Too many requests. Please try again in a minute.'
                  : status && status >= 500
                    ? 'The server could not load sign-in options. Please try again shortly.'
                    : 'CareParse can’t reach the server. Sign-in and registration are unavailable.'}
              </p>
              <button
                className="link"
                type="button"
                disabled={options.isFetching}
                onClick={() => void options.refetch()}
              >
                {options.isFetching ? 'Connecting…' : 'Retry connection'}
              </button>
            </div>
          )}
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
            <input type="email" autoComplete="username" name="email" disabled={!ready} required />
          </label>
          <label>
            Password
            <input
              type="password"
              disabled={!ready}
              name="password"
              autoComplete={register ? 'new-password' : 'current-password'}
              minLength={register ? 12 : 1}
              placeholder={register ? 'At least 12 characters' : ''}
              required
            />
          </label>
          <Button disabled={busy || !ready}>
            {options.isPending ? 'Connecting…' : register ? 'Create workspace' : 'Sign in'}{' '}
            <ArrowRight />
          </Button>
          <button
            type="button"
            className="link"
            disabled={!ready || busy}
            onClick={() => set(!register)}
          >
            {register ? 'Back to sign in' : 'Register an organization'}
          </button>
          {ready && options.data?.demo && (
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
