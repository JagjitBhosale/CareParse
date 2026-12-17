import { labTables } from '../validators/labTables.js'
import { normalize } from '../validators/clinical.js'

// Use the same vocabulary for PostgreSQL retrieval and local passage selection.
// These aliases affect matching only. Display the original words, units and negatives.
const vocabulary: Record<string, string[]> = {
  allergy: ['allergies', 'allergic', 'allergens', 'nkda', 'nka'],
  medication: [
    'prescriptions',
    'prescription',
    'medications',
    'medicine',
    'medicines',
    'meds',
    'drugs',
  ],
  diagnosis: [
    'diagnoses',
    'diagnosed',
    'condition',
    'conditions',
    'problem',
    'problems',
    'disease',
    'diseases',
    'assessment',
    'impression',
  ],
  laboratory: ['lab', 'labs', 'laboratory', 'biochemistry', 'hematology', 'haematology'],
  radiology: ['radiograph', 'radiographs', 'xray', 'imaging'],
  hemoglobin: ['haemoglobin', 'hgb', 'hb'],
  wbc: ['leukocytes', 'leucocytes'],
  hba1c: ['a1c'],
  platelet: ['platelets'],
  bp: ['pressure'],
  spo2: ['saturation'],
  summary: ['summarize', 'summarise', 'overview', 'findings', 'summary'],
  procedure: ['procedures'],
  symptom: ['symptoms', 'complaints'],
}
const canonical = new Map(
  Object.entries(vocabulary).flatMap(([key, words]) => words.map((w) => [w, key] as const)),
)
export function expand(input: string) {
  return normalize(input)
    .replace(/\bx[- ]rays?\b/g, 'xray')
    .replace(/\bblood pressure\b/g, 'bp')
    .replace(/\bwhite blood cells?\b/g, 'wbc')
    .replace(/\b(?:oxygen saturation|spo₂)\b/g, 'spo2')
    .replace(/\b[a-z0-9]+\b/g, (w) => canonical.get(w) ?? w)
}
const ignore = new Set(
  `is it he she of to in on as at by or an be we me my do us so if all any his her
  please explain much give tell know did some currently main chief important key relevant list
  taking take prescribed noted see available indicate indicates say says confirm want provide
  including find report what are was when where which who why how the and for patient this that
  latest documented record records information mentioned from these compare two uploaded
  document documents show about have having has had does their they there with reported reports
  result results value values level levels test tests found panel pane function profile recorded
  can you get been were present current details data describe note known now listed stated
  exact count counts written whether`.split(/\s+/),
)
const extra: Record<string, string[]> = {
  summary: [
    'diagnosis',
    'diagnoses',
    'findings',
    'impression',
    'assessment',
    'interpretation',
    'medication',
    'laboratory',
  ],
  laboratory: ['results', 'test', 'panel'],
  radiology: ['chest', 'impression'],
  diagnosis: ['diagnosis', 'diagnoses', 'assessment', 'impression'],
  bp: ['blood', 'pressure'],
}
function words(q: string) {
  const tokens = new Set(expand(q).match(/[a-z0-9]+/g) ?? [])
  const keys = [...tokens].filter((t) => t.length >= 2 && !ignore.has(t))
  if (keys.every((t) => t === 'blood') && /\b(?:test results|blood tests?|test reports)\b/i.test(q))
    return ['laboratory']
  const specific = keys.filter((t) => !['summary', 'history', 'blood'].includes(t))
  return specific.length ? specific : keys
}
const keywords = new Map(
  [...new Set([...Object.keys(vocabulary), ...Object.keys(extra)])].map(
    (key) => [key, [key, ...(vocabulary[key] ?? []), ...(extra[key] ?? [])]] as const,
  ),
)
export function searchTerms(q: string) {
  return [...new Set(words(q).flatMap((t) => keywords.get(t) ?? [t]))]
}
type Chunk = {
  id: string
  page: number
  document_id: string
  filename: string
  doc_type: string
  content: string
  mode: string
  review: string
}
type Source = { document_id: string; page: number; content: string }
const heading =
  /^(?:clinical indication|technique|findings|impression|comparison|recommendation|presenting complaints|symptoms|medical history|examination|assessment|medication reconciliation|medications?|prescriptions?|allerg(?:y|ies)|plan|admission details|final diagnos[ie]s|diagnos[ie]s|hospital course|investigations|discharge condition|discharge medication record|follow-up|interpretation|laboratory results|biochemistry results|specimen)\s*:?$/i
const boilerplate =
  /^(?:consultation (?:&|and) medication record|radiology report - |hospital discharge summary|synthetic (?:demo|test) data|all names, identifiers|fictional facility|page \d+\s*$|test result reference|investigation\s+observed)/i
const clean = (text: string) => text.replace(/\s+/g, ' ').trim()

// Reconstruct wrapped sentences from saved pages. Splitting the flattened search
// chunk at colons loses sentence boundaries and can drop “no known” on a prior line.
function passages(page: Source) {
  const lines = page.content.split(/\r?\n/).map((l) => l.trim())
  const out: { text: string; section: string }[] = []
  const table = labTables([{ page: page.page, content: page.content, method: 'PDF' }])
  for (const row of table.rows) out.push({ text: clean(row.sourceText), section: 'laboratory' })
  const tableLines = new Set(table.rows.flatMap((row) => row.sourceText.split('\n')))
  let section = ''
  let paragraph: string[] = []
  function flush() {
    const block = clean(paragraph.join(' '))
    paragraph = []
    for (const text of block.split(/(?<=[.!?])\s+(?=[A-Z0-9])/)) {
      if (text && text.length <= 600) out.push({ text, section })
    }
  }
  for (const line of lines) {
    if (!line || boilerplate.test(line) || tableLines.has(line)) {
      flush()
      section = ''
      continue
    }
    if (heading.test(line)) {
      flush()
      section = line.replace(/:$/, '')
      continue
    }
    if (
      /^[A-Za-z][A-Za-z /()-]{0,38}:\s*\S/.test(line) ||
      /^Patient .+ Patient ID |^Age\s*\/\s*Sex |^Report date /i.test(line)
    ) {
      flush()
      section = ''
      // A labeled value may continue on the next line.
    }
    paragraph.push(line)
    if (/[.!?]$/.test(line)) flush()
  }
  flush()
  return out
}

export function quotedAnswer(q: string, context: Chunk[], pages: Source[]) {
  const keys = words(q)
  if (!keys.length) return
  const topic = keys.length === 1 ? keys[0] : undefined
  const summary = topic === 'summary'
  const imaging = keys.includes('radiology')
  const panels =
    keys.every((t) => ['kidney', 'liver', 'renal', 'glycemic', 'laboratory'].includes(t)) &&
    keys.some((t) => t !== 'laboratory')
  const candidates: { chunk: Chunk; text: string; score: number; lab: boolean }[] = []
  for (const page of pages) {
    const chunks = context.filter((c) => c.document_id === page.document_id && c.page === page.page)
    if (!chunks.length) continue
    const scan = /radiology report|chest x[- ]ray|chest radiograph/i.test(page.content)
    const panel =
      panels &&
      page.content
        .split('\n')
        .some((l) => /panel|profile/i.test(l) && keys.some((t) => l.toLowerCase().includes(t)))
    for (const { text, section } of passages(page)) {
      const tokens = new Set(expand(text).match(/[a-z0-9]+/g))
      const title = expand(section)
      const label = text.includes(':') ? expand(text.split(':', 1)[0]) : ''
      const clinical =
        /^(?:diagnosis|final diagnosis|summary|interpretation|hospital course|medical history)/.test(
          title,
        )
      let score = 0
      if (summary) {
        if (clinical || /^(?:diagnosis|history|laboratory|medication|procedure)$/.test(label))
          score = /diagnosis/.test(title) || label === 'diagnosis' ? 9 : 5
        else if (title === 'laboratory') score = 2
      } else if (imaging && scan && /^(?:findings|impression)$/i.test(section)) {
        score = 8
      } else if ((topic === 'laboratory' || panel) && title === 'laboratory') {
        score = 7
      } else if (topic === 'diagnosis') {
        if (
          /^(?:final )?diagnosis$/.test(title) ||
          label === 'diagnosis' ||
          /\bdiagnos(?:ed|is|es)\b/i.test(text)
        )
          score = 7
      } else if (topic === 'medication') {
        if (
          /\bmedication/.test(title) ||
          (tokens.has('medication') && !/\bmedicine clinic\b/i.test(text))
        )
          score = 6
      } else {
        const matches = keys.filter((t) => tokens.has(t) || title.split(' ').includes(t))
        if (!matches.length) continue
        // A generic label alone cannot answer a query for a specific result.
        if (
          keys.length > 1 &&
          matches.every((t) =>
            [
              'blood',
              'laboratory',
              'medication',
              'history',
              'diagnosis',
              'radiology',
              'allergy',
            ].includes(t),
          )
        )
          continue
        score =
          matches.length * 3 + (matches.includes(label) ? 3 : 0) + (title === 'laboratory' ? 4 : 0)
      }
      if (!score || text.length > 600) continue
      if (topic === 'radiology' && score !== 8) continue
      if (panel && title !== 'laboratory') continue
      const chunk = chunks.find((c) => c.content.includes(text))
      if (chunk) candidates.push({ chunk, text, score, lab: title === 'laboratory' })
    }
  }
  const hasLabRow = candidates.some((c) => c.lab)
  const picks = new Map<string, { chunk: Chunk; excerpts: string[] }>()
  const seen = new Set<string>()
  let length = 0
  for (const { chunk, text, lab } of candidates.sort((a, b) => b.score - a.score)) {
    if (hasLabRow && !lab && !summary) continue
    const key = normalize(text)
    if (seen.has(key) || length + text.length > 2900) continue
    seen.add(key)
    const group = picks.get(chunk.id) ?? { chunk, excerpts: [] }
    group.excerpts.push(text)
    length += text.length + 4
    picks.set(chunk.id, group)
    if (seen.size >= (keys.includes('laboratory') || panels ? 30 : 8)) break
  }
  if (!picks.size) return
  const groups = [...picks.values()]
  return {
    answer: groups.map(({ excerpts }) => excerpts.map((t) => '• ' + t).join('\n\n')).join('\n\n'),
    citations: groups.map(({ chunk: { content, ...citation }, excerpts }) => ({
      ...citation,
      excerpt: excerpts[0],
    })),
  }
}
