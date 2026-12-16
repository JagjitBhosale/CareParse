import http from 'k6/http'
import { check, sleep } from 'k6'
import { Trend } from 'k6/metrics'
const base = __ENV.BASE_URL || 'http://127.0.0.1:3000'
const bytes = open('../../backend/database/seed/samples/CP-10701-0.pdf', 'b')
const latency = new Trend('api_latency', true)
export const options = {
  summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'max'],
  scenarios: {
    dashboard: { executor: 'shared-iterations', vus: 4, iterations: 28, exec: 'dashboard' },
    uploads: { executor: 'shared-iterations', vus: 4, iterations: 8, exec: 'submit' },
    search: { executor: 'shared-iterations', vus: 4, iterations: 20, exec: 'search' },
  },
  thresholds: { checks: ['rate>0.99'] },
}
function headers(token) {
  return { Authorization: 'Bearer ' + token, 'X-CareParse': '1' }
}
export function setup() {
  const login = http.post(base + '/api/auth/demo', '{}', {
    headers: { 'Content-Type': 'application/json', 'X-CareParse': '1' },
  })
  if (login.status !== 200) throw Error('Use a seeded synthetic test deployment')
  const token = login.json('token')
  const patientId = http
    .get(base + '/api/patients?q=CP-10701', { headers: headers(token) })
    .json('items.0.id')
  if (!patientId) throw Error('Demo patient missing')
  return { token, patientId }
}
function measure(response) {
  latency.add(response.timings.duration)
  check(response, { success: (r) => [200, 202].includes(r.status) })
  sleep(0.2)
}
export function dashboard({ token }) {
  measure(http.get(base + '/api/dashboard/stats', { headers: headers(token) }))
}
export function submit({ token, patientId }) {
  measure(
    http.post(
      base + '/api/documents/upload',
      {
        file: http.file(bytes, 'demo.pdf', 'application/pdf'),
        patientId,
        mode: 'demo',
        synthetic: 'true',
      },
      { headers: headers(token) },
    ),
  )
}
export function search({ token, patientId }) {
  const run = () =>
    http.post(
      base + '/api/chat/query',
      JSON.stringify({ patientId, question: 'What medications are documented?' }),
      {
        headers: { ...headers(token), 'Content-Type': 'application/json' },
        responseCallback: http.expectedStatuses(200, 409),
      },
    )
  let response = run()
  // A simultaneous upload can invalidate the source revision during retrieval.
  for (let retry = 0; retry < 2 && response.status === 409; retry++) {
    sleep(0.15)
    response = run()
  }
  measure(response)
}
