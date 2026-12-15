import { isAiPrivatePath } from '../../security/aiPrivatePaths'

import type { AssessmentResult } from './assessmentCall'
import type { GridTable, criteriaTables } from './criteriaTable'
import type { Recording } from './evaluationRecording'
import type { evaluationSource } from './evaluationSource'
import type { Grade } from './scoreRules'

export type Input = {
  sheets: { candidate: string; path: string }[]
  candidates: { name: string; sources: string[] }[]
  criteria_source?: string
  guidance?: string
}
export type Anchor = {
  section: number
  paragraph: number
  text: string
  clipped?: boolean
}
export type Inspection = {
  providerId?: string
  tables: (GridTable & { following: Anchor[] })[]
  revision: number | string
  truncated: boolean
}
export type Selection = {
  index?: number
  columns: Parameters<typeof criteriaTables>[1]
  anchor?: Anchor
}
export type Table = ReturnType<typeof criteriaTables>['candidates'][number]
export type Rules = {
  toolChoice: 'required' | 'auto'
  selections: Selection[]
  grades: Grade[]
  places: number
  human: boolean[][]
  calls: number
  minutes: number
}
export type Draft = { path?: string; values: string[]; opinion: string }
export type Confirmed = {
  path?: string
  candidate: string
  rows: { row: number; grade?: string; score: number }[]
  total: number
  opinion: string
}
export type Cell = Omit<AssessmentResult, 'attempts' | 'searches'>
export type State =
  | 'preparing'
  | 'awaiting_prep'
  | 'running'
  | 'paused'
  | 'awaiting_review'
  | 'confirmed'
  | Recording['state']
  | 'input_changed'
  | 'provider_unavailable'
  | 'cancelled'
export type Source = Awaited<ReturnType<typeof evaluationSource>>
export type Job = {
  schemaVersion: 1
  id: string
  state: State
  reason?: string
  affected?: number[]
  affectedRows?: { candidate: number; rows: number[]; opinion: boolean }[]
  input: Input
  stamps: { path: string; mtime: number; size: number }[]
  inspections: Inspection[]
  sources: {
    path: string
    facts: Omit<Source, 'projection'> &
      Partial<
        Pick<
          Extract<Source, { projection: unknown }>,
          'origin' | 'needs_ocr' | 'ocrCandidatePages' | 'truncated'
        >
      > & { approvalNeeded?: boolean }
  }[]
  rules: Rules
  approved?: boolean
  tables: Table[]
  results: { cells: Record<number, Cell>; opinion?: Cell }[]
  drafts: Draft[]
  confirmed?: Confirmed[]
  records?: Recording[]
  calls: number
  elapsed: number
}
export function resumable(state?: State) {
  return (
    state === 'paused' ||
    state === 'partially_recorded' ||
    state === 'provider_unavailable'
  )
}
export function active(state?: State) {
  return (
    state === 'preparing' ||
    state === 'awaiting_prep' ||
    state === 'running' ||
    resumable(state) ||
    state === 'recording' ||
    state === 'awaiting_review'
  )
}
export function facts(job: Job) {
  const waiting =
    job.state === 'awaiting_prep'
      ? 'preparation'
      : job.state === 'awaiting_review'
        ? 'review'
        : undefined
  return {
    job_id: job.id,
    state: job.state,
    completed: job.results.reduce(
      (n, r) => n + Object.keys(r.cells).length + Number(!!r.opinion),
      0,
    ),
    total: job.tables.length ? expected(job) : 0,
    waiting: !!waiting,
    waiting_for: waiting,
    reason: job.reason,
    affected_candidates: job.affected?.map((i) => i + 1),
    affected_cells: job.affectedRows,
    calls: job.calls,
    call_limit: job.rules.calls,
    minutes_limit: job.rules.minutes,
    ...(job.records &&
    !job.stamps.some((s) => isAiPrivatePath(s.path)) &&
    !job.records.some((r) => isAiPrivatePath(r.path))
      ? {
          recorded: job.state === 'recorded',
          records: job.records.map(({ binding, ...record }) => ({
            ...record,
            manual: binding?.manual,
            plans: binding?.plans.length,
            overwritten: binding?.cells.filter((c) => c.before),
          })),
        }
      : {}),
    ...(job.confirmed && !job.records ? { recorded: false } : {}),
  }
}
export function expected(job: Job) {
  return (
    job.rules.selections.filter((s) => s.anchor).length +
    job.rules.human.flat().filter((h) => !h).length
  )
}
