import { readFile, writeFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { cpus } from 'node:os'
process.env.NODE_ENV = 'test'
const { one, rows, closeDB, migrate } = await import('../src/repositories/db.js')
const { post, get, register } = await import('./helpers.js')
const { processJob } = await import('../src/services/pipeline.js')
const { retrieve, answer } = await import('../src/services/retrieval.js')
const { normalize, fields } = await import('../src/validators/clinical.js')
const { metrics } = await import('../src/controllers/analytics.js')
const { client } = await import('./helpers.js')
const round = (n: number) => Math.round(n * 100) / 100
const timed = async (n: number, fn: (i: number) => Promise<unknown>) => {
  const ms = []
  for (let i = 0; i < n; i++) {
    const start = performance.now()
    await fn(i)
    ms.push(performance.now() - start)
  }
  ms.sort((a, b) => a - b)
  return {
    n,
    p50_ms: round(ms[Math.ceil(n * 0.5) - 1]),
    p95_ms: round(ms[Math.ceil(n * 0.95) - 1]),
  }
}
const truth = JSON.parse(await readFile('database/seed/ground-truth.json', 'utf8'))
const report: any = {
  measuredAt: new Date(),
  node: process.version,
  cpu: cpus()[0].model,
  method:
    'Isolated PGlite + pgvector, local OCR, simulated extraction and token-hash vectors, in-memory cache, Supertest. No network services.',
}
try {
  await migrate()
  const work = []
  for (const concurrency of [1, 2]) {
    const { user, token } = await register('metrics' + concurrency)
    const todo = []
    for (const item of truth) {
      let p = await one('SELECT id FROM patients WHERE org_id=$1 AND mrn=$2', [
        user.org,
        item.patient.mrn,
      ])
      if (!p) p = (await post('patients', token).send(item.patient).expect(201)).body
      const bytes = await readFile('database/seed/samples/' + item.filename)
      const d = await post('documents/upload', token)
        .field({ mode: 'demo', synthetic: 'true', patientId: p.id })
        .attach('file', bytes, item.filename)
        .expect(202)
      todo.push({ ...d.body, pid: p.id, item })
    }
    const queue = [...todo],
      start = performance.now()
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (queue.length) {
          const task = queue.shift()!
          await processJob(user.org, task.jobId, 0)
        }
      }),
    )
    const seconds = (performance.now() - start) / 1000
    const m = await metrics(user.org)
    work.push({
      concurrency,
      documents: todo.length,
      elapsed_s: round(seconds),
      documents_per_second: round(todo.length / seconds),
      mean_queue_wait_s: round(m.wait),
    })
    if (concurrency !== 2) continue
    const recall = { keyword: 0, vector: 0, hybrid: 0 }
    let tp = 0,
      predictions = 0,
      expected = 0,
      hits = 0,
      citations = 0
    for (const task of todo) {
      const facts = await rows(
        'SELECT f.* FROM clinical_findings f JOIN clinical_records r ON r.id=f.record_id AND r.org_id=f.org_id WHERE r.org_id=$1 AND r.document_id=$2',
        [user.org, task.documentId],
      )
      const targets = new Set<string>()
      task.item.pages.forEach((lines: string[], index: number) =>
        lines.forEach((line) => {
          const at = line.indexOf(':'),
            label = line.slice(0, at)
          const category =
            label === 'Date of birth' && index > 0 ? 'conflictingInformation' : fields[label]
          targets.add([index + 1, category, normalize(line.slice(at + 1))].join('|'))
        }),
      )
      predictions += facts.length
      expected += targets.size
      for (const f of facts)
        if (targets.delete([f.page, f.category, normalize(f.value)].join('|'))) tp++
      const topic = task.item.pages.at(-1)[task.item.scan ? 4 : 0].split(':')[0]
      const q = 'What ' + topic.toLowerCase() + ' is documented?'
      for (const mode of ['keyword', 'vector', 'hybrid'] as const) {
        const found = await retrieve(user, task.pid, q, mode, false)
        if (
          found
            .slice(0, 3)
            .some((c) => c.document_id === task.documentId && c.page === task.item.pages.length)
        )
          recall[mode]++
      }
      const result = await answer(user, task.pid, q)
      for (const c of result.citations) {
        citations++
        const source = todo.find((d) => d.documentId === c.document_id && d.pid === task.pid)
        if (source?.item.pages[c.page - 1]?.some((l: string) => l.startsWith(topic + ':'))) hits++
      }
    }
    report.extraction = {
      tp,
      predictions,
      expected,
      precision: tp / predictions,
      recall: tp / expected,
    }
    report.retrieval = {
      questions: todo.length,
      recall_at_3: Object.fromEntries(Object.entries(recall).map(([k, n]) => [k, n / todo.length])),
      cited_pages: citations,
      matching_pages: hits,
      citation_accuracy: citations ? hits / citations : null,
    }
    const question = 'What medications are documented?',
      pid = todo[0].pid
    report.dashboard = await timed(30, async () => get('dashboard/stats', token).expect(200))
    report.patient_list = await timed(30, async () => get('patients', token).expect(200))
    report.uncached = await timed(30, () => retrieve(user, pid, question, 'hybrid', false))
    await retrieve(user, pid, question)
    report.cached = await timed(30, () => retrieve(user, pid, question))
    report.chat = await timed(15, async () =>
      post('chat/query', token).send({ patientId: pid, question }).expect(200),
    )
    const metric = await metrics(user.org)
    report.cacheHitRatio = metric.hitRatio
    report.geminiCalls = metric.calls
  }
  report.processing = work
  await writeFile('../docs/benchmark.json', JSON.stringify(report, null, 2))
  console.log(report)
} finally {
  await closeDB()
}
