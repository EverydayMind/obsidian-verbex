import { criteriaTables } from './criteriaTable'
import {
  type Confirmed,
  type Draft,
  type Job,
  type Table,
  expected,
} from './evaluationJob'
import { gradeScore, humanScore, totalScore } from './scoreRules'

export function selectTables(job: Job) {
  job.tables = job.inspections.map(({ tables }, i) => {
    const choice = job.rules.selections[i]
    return criteriaTables(
      tables.filter((t) => t.index === choice.index),
      choice.columns,
    ).candidates[0]
  })
  job.rules.human = job.tables.map(
    (t) => t?.criteria.map((c) => (c.label ?? '').includes('정량')) ?? [],
  )
  job.rules.calls = Math.max(1, expected(job) * 4)
}
export function initializeTables(job: Job) {
  job.rules.selections = job.inspections.map(({ tables }) => {
    const { confidence, candidates } = criteriaTables(tables)
    return {
      index: confidence === 'unique' ? candidates[0].index : undefined,
      columns: {},
    }
  })
  selectTables(job)
}
export function anchors(job: Job, i: number) {
  const table = job.inspections[i].tables.find(
    (t) => t.index === job.rules.selections[i].index,
  )
  return table?.following?.filter((p) => !p.clipped && p.text.trim()) ?? []
}
export function structure(t: Table) {
  return JSON.stringify([
    Object.values(t.columns).map((c) => c.header?.col),
    [...t.criteria, ...t.totals].map(({ row, label, group, max }) => [
      row,
      label,
      group,
      max,
    ]),
  ])
}
export function prepared(job: Job) {
  const { grades, places, calls, minutes, human } = job.rules
  if (
    !grades.length ||
    new Set(grades.map((g) => g.label)).size !== grades.length ||
    !Number.isSafeInteger(calls) ||
    calls < 1 ||
    !Number.isFinite(minutes) ||
    minutes <= 0
  )
    return false
  try {
    for (const g of grades) {
      if (!g.label.trim() || g.label === 'insufficient_evidence') return false
      gradeScore(1, g.percent, places)
    }
    return (
      job.tables.length === job.input.candidates.length &&
      job.tables.every(
        (t, i) =>
          !!t &&
          Object.values(t.columns).every(
            (c) => c.confidence !== 'multiple' || !!c.header,
          ) &&
          t.criteria.length === human[i].length &&
          t.criteria.every((c) => !!c.label && c.max !== undefined),
      )
    )
  } catch {
    return false
  }
}
export function initialDrafts(job: Job): Draft[] {
  return job.tables.map((t, i) => ({
    values: t.criteria.map((_, r) => {
      const cell = job.results[i].cells[r]
      return cell?.status === 'assessed' ? (cell.grade ?? '') : ''
    }),
    opinion: job.results[i].opinion?.text ?? '',
  }))
}
export function score(job: Job, i: number, r: number, value: string) {
  const { grades, human, places } = job.rules
  const max = job.tables[i].criteria[r].max
  if (max === undefined) return
  try {
    if (human[i][r]) return humanScore(value, max, places)
    const g = grades.find((g) => g.label === value)
    if (g) return gradeScore(max, g.percent, places)
  } catch {
    return undefined
  }
}
export function confirmCandidate(
  job: Job,
  i: number,
  draft: Draft,
): Confirmed | undefined {
  const rows: Confirmed['rows'] = []
  for (const [r, { row }] of job.tables[i].criteria.entries()) {
    const value = draft.values[r]
    const points = score(job, i, r, value)
    if (points === undefined) return
    rows.push({
      row,
      score: points,
      ...(job.rules.human[i][r] ? {} : { grade: value }),
    })
  }
  try {
    return {
      path: draft.path,
      candidate: job.input.candidates[i].name,
      rows,
      total: totalScore(
        rows.map((r) => r.score),
        job.rules.places,
      ),
      opinion: draft.opinion,
    }
  } catch {
    return undefined
  }
}
export function confirmedValues(job: Job, drafts: Draft[]) {
  const confirmed: Confirmed[] = []
  for (const i of job.tables.keys()) {
    const item = drafts[i] && confirmCandidate(job, i, drafts[i])
    if (!item || (job.rules.selections[i].anchor && !item.opinion.trim()))
      return
    confirmed.push(item)
  }
  return confirmed.length ? confirmed : undefined
}
