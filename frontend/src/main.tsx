import { useState, useEffect, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import '@fontsource-variable/inter'
import './styles.css'
import { api, setToken } from './services/api'
import { Session } from './contexts/session'
import type { User } from './types'
import { Shell } from './layouts/Shell'
import { SignIn } from './pages/SignIn'
const Landing = lazy(() => import('./landing/Landing'))
const Overview = lazy(() => import('./pages/Overview').then((m) => ({ default: m.Overview })))
import { Patients, Patient } from './pages/Patients'
import { Documents } from './pages/Documents'
import { Referrals } from './pages/Referrals'
const Assistant = lazy(() => import('./pages/Assistant').then((m) => ({ default: m.Assistant })))
import { Operations, Settings } from './pages/Operations'
const Review = lazy(() => import('./pages/Review').then((x) => ({ default: x.Review })))
const cache = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 5000, refetchOnWindowFocus: false } },
})
if (localStorage.getItem('theme') === 'dark') document.documentElement.classList.add('dark')
function App() {
  const nav = useNavigate(),
    location = useLocation(),
    [opening, setOpening] = useState(false),
    [epoch, change] = useState(0)
  const { data: user, isPending } = useQuery<User>({
    queryKey: ['me', epoch],
    queryFn: async () => (await api.get('/auth/me')).data,
    staleTime: Infinity,
  })
  function reset() {
    setOpening(false)
    setToken('')
    cache.clear()
    change((n) => n + 1)
    nav('/', { replace: true })
  }
  useEffect(() => {
    window.addEventListener('signed-out', reset)
    return () => window.removeEventListener('signed-out', reset)
  }, [])
  function signedIn() {
    if (location.pathname === '/' && location.hash) nav('/', { replace: true })
    setOpening(true)
    cache.clear()
    change((n) => n + 1)
  }
  // Restore an existing session in parallel with the public page, even on a cold start.
  if (!user && location.pathname === '/' && !(opening && isPending))
    return (
      <Suspense fallback={null}>
        <Landing done={signedIn} />
      </Suspense>
    )
  if (isPending) return <div className="empty">Loading CareParse…</div>
  if (!user) return <SignIn done={signedIn} />
  return (
    <Session.Provider value={user}>
      <Suspense fallback={<div className="empty">Opening workspace…</div>}>
        <Routes>
          <Route
            element={
              <Shell
                onLogout={() =>
                  void api
                    .post('/auth/logout')
                    .catch(() => {})
                    .finally(reset)
                }
              />
            }
          >
            <Route index element={<Overview />} />
            <Route path="patients" element={<Patients />} />
            <Route path="patients/:id" element={<Patient />} />
            <Route path="documents" element={<Documents />} />
            <Route path="review" element={<Documents review />} />
            <Route
              path="review/:id"
              element={
                <Suspense fallback={<div className="empty">Opening viewer…</div>}>
                  <Review />
                </Suspense>
              }
            />
            <Route path="assistant" element={<Assistant />} />
            <Route path="referrals/:id?" element={<Referrals />} />
            <Route path="jobs/:id?" element={<Operations />} />
            {user.role === 'ADMIN' && <Route path="audit" element={<Operations audit />} />}
            <Route path="settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </Suspense>
    </Session.Provider>
  )
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={cache}>
    <BrowserRouter>
      <App />
      <Toaster richColors position="bottom-right" />
    </BrowserRouter>
  </QueryClientProvider>,
)
