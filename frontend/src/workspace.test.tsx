// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { QueryClientProvider, QueryClient } from '@tanstack/react-query'
import { Session } from './contexts/session'
import { Shell } from './layouts/Shell'
import { SignIn } from './pages/SignIn'
import { Documents } from './pages/Documents'
import { Review } from './pages/Review'
import { Referrals } from './pages/Referrals'
import { api } from './services/api'
import type { User } from './types'
import type { ReactElement } from 'react'
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
vi.mock('./components/Viewer', () => ({
  Viewer: ({ page }: { page: number }) => <div>Viewer {page}</div>,
}))
const renderPage = (node: ReactElement, role: User['role'] = 'ADMIN', path = '/', demo = true) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <Session.Provider
          value={{
            id: 'a',
            org: 'b',
            role,
            name: 'Demo',
            email: 'a@example.test',
            organization: 'Synthetic',
            demo,
            memberships: [],
          }}
        >
          {node}
        </Session.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  )
describe('Workspace controls', () => {
  it('expands the document sidebar and signs out from the toolbar', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: { pending: 2, metrics: { failed: 0 } } })
    const onLogout = vi.fn()
    renderPage(<Shell onLogout={onLogout} />, 'ADMIN', '/documents')
    fireEvent.click(screen.getByLabelText('Expand menu'))
    expect(screen.getByLabelText('Collapse menu')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Sign out'))
    expect(onLogout).toHaveBeenCalledOnce()
  })
  it('starts a synthetic demo session', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: { demo: true } })
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { token: 'test' } }),
      done = vi.fn()
    renderPage(<SignIn done={done} />)
    fireEvent.click(await screen.findByText('Explore demo workspace'))
    await waitFor(() => expect(done).toHaveBeenCalledOnce())
    expect(post).toHaveBeenCalledWith('/auth/demo', {})
  })
  it('rejects a rewritten HTML page or malformed session before rendering the workspace', async () => {
    const response = (data: unknown, type = 'application/json') =>
      api.get('/auth/me', {
        adapter: async (config) => ({
          config,
          status: 200,
          statusText: 'OK',
          headers: { 'content-type': type },
          data,
        }),
      })
    await expect(
      response('<!doctype html><div id="root"></div>', 'text/html; charset=utf-8'),
    ).rejects.toThrow('Unexpected response')
    await expect(response({ id: 'a', name: 'Missing memberships' })).rejects.toThrow(
      'Unexpected response',
    )
    const session = {
      id: 'a',
      name: 'Example',
      org: 'b',
      organization: 'Fictional',
      role: 'STAFF',
      demo: false,
      memberships: [{ id: 'b', name: 'Fictional' }],
    }
    expect((await response(session)).data).toEqual(session)
  })
  it('distinguishes a server error from a missing connection', async () => {
    vi.spyOn(api, 'get').mockRejectedValue({ isAxiosError: true, response: { status: 500 } })
    renderPage(<SignIn done={vi.fn()} />)
    expect((await screen.findByRole('alert')).textContent).toContain(
      'could not load sign-in options',
    )
  })
  it('disables sign-in when the server is unreachable and retries the connection', async () => {
    vi.spyOn(api, 'get')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ data: { demo: true } })
    renderPage(<SignIn done={vi.fn()} />)
    expect((await screen.findByRole('alert')).textContent).toContain('can’t reach the server')
    expect((screen.getByLabelText('Password') as HTMLInputElement).disabled).toBe(true)
    fireEvent.click(screen.getByText('Retry connection'))
    await screen.findByText('Explore demo workspace')
    expect((screen.getByLabelText('Password') as HTMLInputElement).disabled).toBe(false)
  })
  it('uses the selected patient and synthetic confirmation before enabling file selection', async () => {
    vi.spyOn(api, 'get').mockImplementation(
      async (url) =>
        ({
          data:
            url === '/auth/options'
              ? { demo: true, limit: 12 }
              : {
                  page: 1,
                  limit: 12,
                  total: 1,
                  items: url.startsWith('/patients')
                    ? [{ id: 'p', first_name: 'Elena', last_name: 'Brook', mrn: 'A' }]
                    : [],
                },
        }) as any,
    )
    renderPage(<Documents />, 'STAFF')
    const button = screen.getByText('Choose files') as HTMLButtonElement
    expect(button.disabled).toBe(true)
    await screen.findByText('Elena Brook · A')
    fireEvent.change(screen.getByLabelText('Patient'), { target: { value: 'p' } })
    fireEvent.click(screen.getByRole('checkbox'))
    expect(button.disabled).toBe(false)
    fireEvent.click(screen.getByLabelText('Grid view'))
    expect(screen.getByLabelText('Grid view').className).toContain('selected')
  })
  it.each([false, true])(
    'uses a single automatic upload flow with demo account = %s',
    async (demo) => {
      vi.spyOn(api, 'get').mockImplementation(
        async (url) =>
          ({
            data:
              url === '/auth/options'
                ? { demo: true, aiAvailable: true, limit: 12 }
                : {
                    page: 1,
                    limit: 12,
                    total: 1,
                    items: url.startsWith('/patients')
                      ? [{ id: 'p', first_name: 'Ira', last_name: 'Test', mrn: 'A' }]
                      : [],
                  },
          }) as any,
      )
      const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { duplicate: false } })
      const { container } = renderPage(<Documents />, 'ADMIN', '/documents', demo)
      expect(await screen.findByText('Automatic extraction')).toBeTruthy()
      await screen.findByText(demo ? /Simulated extraction uses/ : /sent to Google/)
      await screen.findByText('Ira Test · A')
      fireEvent.change(screen.getByLabelText('Patient'), { target: { value: 'p' } })
      fireEvent.click(screen.getByRole('checkbox'))
      fireEvent.change(container.querySelector('input[type="file"]')!, {
        target: { files: [new File(['synthetic'], 'sample.pdf', { type: 'application/pdf' })] },
      })
      await screen.findByText('Queued')
      expect(post).toHaveBeenCalledOnce()
      expect((post.mock.calls[0][1] as FormData).get('mode')).toBe(demo ? 'demo' : 'auto')
    },
  )
  function supportDialogs() {
    HTMLDialogElement.prototype.showModal ??= function () {
      this.open = true
    }
    HTMLDialogElement.prototype.close ??= function () {
      this.open = false
    }
  }
  it('confirms only pending findings together and requires a manual check for unsupported quotes', async () => {
    supportDialogs()
    const doc = {
      id: '1',
      record_id: '2',
      mode: 'demo',
      review: 'PENDING',
      filename: 'sample.pdf',
      patient: 'Test Example',
    }
    const result = {
      record: { status: 'PENDING', original: {} },
      pendingVersion: 'snapshot',
      pages: [{}],
      findings: ['PENDING', 'VERIFIED', 'PENDING', 'REJECTED'].map((status, i) => ({
        id: String(i),
        category: 'medications',
        status,
        page: 1,
        value: 'Sample ' + i,
        quote: 'Sample',
        evidence: i === 2 ? 'UNSUPPORTED' : 'MATCHED',
      })),
    }
    vi.spyOn(api, 'get').mockImplementation(
      async (url) =>
        ({
          data: url.endsWith('/extraction') ? result : url === '/documents/1' ? doc : { items: [] },
        }) as any,
    )
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { verified: 2 } })
    renderPage(
      <Routes>
        <Route path="/review/:id" element={<Review />} />
      </Routes>,
      'REVIEWER',
      '/review/1',
    )
    fireEvent.click(await screen.findByText('Verify all'))
    fireEvent.click(screen.getByText('Cancel'))
    expect(post).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Verify all'))
    const confirm = screen.getByRole('button', { name: 'Verify 2 findings' }) as HTMLButtonElement
    expect(confirm.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/Verification note/), {
      target: { value: 'Checked both' },
    })
    fireEvent.click(confirm)
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/records/2/verify-all', {
        pendingVersion: 'snapshot',
        note: 'Checked both',
      }),
    )
    expect(post).toHaveBeenCalledTimes(1)
  })
  it('shows local lab rows for older empty records and links to their page without saving', async () => {
    supportDialogs()
    const doc = {
      id: '1',
      record_id: '2',
      mode: 'demo',
      review: 'PENDING',
      filename: 'example.pdf',
      patient: 'Test Example',
    }
    const reading = {
      test: 'Marker',
      result: '2',
      unit: 'pg',
      sourcePage: 2,
      sourceText: 'Marker 2 pg',
      value: 'Marker 2 pg',
    }
    const result = {
      record: { status: 'PENDING', original: {} },
      findings: [],
      pages: [{}, {}],
      labPreview: [reading],
    }
    vi.spyOn(api, 'get').mockImplementation(
      async (url) =>
        ({
          data: url.endsWith('/extraction') ? result : url === '/documents/1' ? doc : { items: [] },
        }) as any,
    )
    const post = vi.spyOn(api, 'post')
    renderPage(
      <Routes>
        <Route path="/review/:id" element={<Review />} />
      </Routes>,
      'ADMIN',
      '/review/1',
    )
    fireEvent.click(await screen.findByText('Marker · 2 pg'))
    expect(screen.getByText('Viewer 2')).toBeTruthy()
    fireEvent.click(screen.getAllByText('Add')[1])
    expect((screen.getByLabelText('Source quote') as HTMLTextAreaElement).value).toBe('Marker 2 pg')
    expect(post).not.toHaveBeenCalled()
  })
  it('hides referral transitions from staff', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      data: {
        page: 1,
        total: 1,
        limit: 12,
        transitions: { RECEIVED: ['PROCESSING'] },
        items: [{ id: 'r', status: 'RECEIVED', patient: 'Alex Example' }],
      },
    })
    renderPage(<Referrals />, 'STAFF')
    await screen.findByText('Alex Example')
    expect(screen.queryByText('New referral')).toBeNull()
    expect(screen.queryByText('Move to…')).toBeNull()
  })
})
