import type { Fact, Page } from './clinical.js'

export type LabRow = Fact & {
  test: string
  result: string
  unit: string
  reference: string
}

// Only consider rows below an explicit table heading. Never carry a label across pages.
const heading =
  /^(?:investigations?|test(?: name)?|parameter|analyte|examination)\s+(?:observed (?:value|result)|results?|values?)\s+(?:units?|(?:biological )?(?:reference|normal)\b)/i
const footer =
  /^(?:--+\s*end|name\s*:|(?:patient|patient name|age|age\s*\/\s*gender|address|contact|page|collected|reported|registered|referr(?:ed|al)|specimen|sample(?:\s+(?:type|id|number|collected)|\s*:)|method|note|interpretation|comments?|disclaimer|authori[sz]ed|signature|dr\.)\b)/i
const numeric =
  /^(?:[<>≤≥]=?\s*)?[+-]?(?:\d[\d,]*(?:\.\d+)?|\.\d+)(?:\s*[-–]\s*\d+(?:\.\d+)?)?(?:\s*(?:[HL]|\*|%))?$/i
const qualitative = /^(?:[\p{L}][\p{L} +/().-]{0,48}|[+]{1,4}|[-]{1,2})$/u
const interval = /(?:\d\s*[-–]\s*\d|[<>≤≥]=?\s*\d|\d\s+to\s+\d)/i
const unitText =
  /^(?:%|\/[a-z]+|[a-zµμ]+[./][a-zµμ.]+|(?:\d+\s*)?(?:mg|gm|g|mmol|mol|m?IU|u|cells|10\^\d+)\/\S+|fL|pg|ng|mL|mmHg|sec|seconds|ratio)$/i

function labelOK(s: string) {
  return (
    s.length > 0 &&
    s.length <= 140 &&
    /\p{L}/u.test(s) &&
    !/^[(:\d<>]|[:\t|]/.test(s) &&
    !footer.test(s) &&
    !heading.test(s)
  )
}

// PDF text layers can put the test and a parenthesized assay method on separate lines.
function labelAbove(lines: string[], index: number) {
  let i = index - 1
  if (i < 0) return
  if (lines[i].endsWith(')')) {
    for (let k = i; k >= Math.max(0, i - 3); k--) {
      if (/[\t|]/.test(lines[k]) || heading.test(lines[k])) break
      if (lines[k].startsWith('(')) {
        i = k - 1
        break
      }
      if (k === i && lines[i].includes('(')) break
    }
  }
  return i >= 0 && labelOK(lines[i]) ? i : undefined
}

function cellsFor(line: string, flagged: boolean) {
  // Some PDF text layers collapse the result, repeated unit, interval and flag.
  // Require both units to agree. Keep the original flag in the quoted row.
  if (flagged) {
    const row =
      /^(.{1,110}?)\s+([<>≤≥]?[+-]?\d+(?:\.\d+)?)\s*(%|[x×]?10\^\d+\/\w+|[a-zµμ]+(?:\/[a-zµμ]+)?)\s+((?:(?:below|above)\s+|[<>≤≥]\s*|[+-]?\d+(?:\.\d+)?\s*[-–]\s*)[+-]?\d+(?:\.\d+)?\s*\3)\s+(?:normal|high|low|H|L)$/i.exec(
        line,
      )
    if (row) return row.slice(1)
  }
  const cells = line.split(/\s*(?:\t|\|)\s*| {2,}/).map((s) => s.trim())
  if (cells.length > 1) return cells
  // OCR can collapse all spacing. Accept a single-spaced row only with clear numeric boundaries.
  const match =
    /^(.{1,110}?)\s+([<>≤≥]?[+-]?\d+(?:\.\d+)?)\s+(\S{1,24})\s+([<>≤≥]?\d+(?:\.\d+)?\s*[-–]\s*\d+(?:\.\d+)?)$/.exec(
      line,
    )
  return match && unitText.test(match[3]) ? match.slice(1) : cells
}

export function labTables(pages: Page[]) {
  const rows: LabRow[] = []
  const names: Fact[] = []
  let hasTable = false,
    truncated = false
  for (const p of pages) {
    const lines = p.content.split(/\r?\n/).map((l) => l.trim())
    const isHeader = (s: string) => heading.test(s.replaceAll('|', ' '))
    if (!lines.some(isHeader)) continue
    hasTable = true
    let inside = false,
      flagged = false
    for (const [i, line] of lines.entries()) {
      const name = /^(?:patient\s+)?name\s*:\s*([^|\t]{2,140})$/i.exec(line)
      if (name && names.length < 100 && !names.some((f) => f.value === name[1]))
        names.push({ value: name[1], sourcePage: p.page, sourceText: line })
      if (isHeader(line)) {
        inside = true
        flagged = /\bflag\s*$/i.test(line)
        continue
      }
      if (footer.test(line)) {
        inside = false
        continue
      }
      if (!inside || !line || line.length > 550) continue
      const cells = cellsFor(line, flagged)
      if (cells.length < 2 || cells.length > 4) continue
      let from = i
      const previous = labelAbove(lines, i)
      const splitLabel =
        numeric.test(cells[0]) ||
        (previous !== undefined &&
          previous < i - 1 &&
          cells.length === 2 &&
          qualitative.test(cells[0]))
      if (splitLabel) {
        if (previous === undefined || cells.length > 3) continue
        from = previous
        cells.unshift(lines[from])
      }
      const [test, result, third = '', fourth = ''] = cells
      if (
        !labelOK(test) ||
        result.length > 60 ||
        (!numeric.test(result) && !qualitative.test(result))
      )
        continue
      const hasUnit = !!fourth || (!!third && !interval.test(third) && unitText.test(third))
      const unit = hasUnit ? third : ''
      // Do not report a partial interval when the reference is a multi-line commentary.
      const rawReference = hasUnit ? fourth : third
      const reference =
        /[:;]|[-–<>]$/.test(rawReference) || rawReference.length > 65 ? '' : rawReference
      const sourceText = lines.slice(from, i + 1).join('\n')
      if (sourceText.length > 2500) continue
      const value =
        test +
        ' ' +
        result +
        (unit ? ' ' + unit : '') +
        (reference ? ' (reference ' + reference + ')' : '')
      if (rows.length >= 100) {
        truncated = true
        continue
      }
      rows.push({ test, result, unit, reference, value, sourceText, sourcePage: p.page })
    }
  }
  return { rows, names, hasTable, truncated }
}

// A difference prompts human review. It never changes the selected patient's identity.
export function nameDiffers(names: Fact[], selected: string) {
  const canonical = (s: string) =>
    s
      .normalize('NFKC')
      .toLowerCase()
      .replace(/^(mr|mrs|miss|ms|dr)\.?\s+/, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  return names.some((n) => canonical(n.value) !== canonical(selected))
}
