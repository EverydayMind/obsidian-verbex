import type { Job } from './evaluationJob'
import type { Writer } from './evaluationWriter'
import {
  type Binding,
  compareSheet,
  copyTable,
  resumeCheck,
  scoreSheetBinding,
} from './scoreSheetBinding'

export type Recording = {
  path: string
  created: boolean
  applied: { planId: string; revision: number }[]
  lost_unsaved_edits?: Recording['applied']
  saved: boolean
  unchanged?: boolean
  state:
    | 'recording'
    | 'partially_recorded'
    | 'recorded'
    | 'readback_mismatch'
    | 'commit_unknown'
  reason?: string
  pending?: 'create' | 'apply' | 'save'
  planId?: string
  binding?: Binding
  issues?: { id: string; status: string; reason?: string }[]
  readback?: ReturnType<typeof compareSheet>
}
export function recordingState(records: Recording[]) {
  if (
    records.some((r) => r.pending !== undefined || r.state === 'commit_unknown')
  )
    return 'commit_unknown'
  if (records.some((r) => r.state === 'readback_mismatch'))
    return 'readback_mismatch'
  return records.every((r) => r.state === 'recorded')
    ? 'recorded'
    : 'partially_recorded'
}

export async function recordSheets(
  job: Job,
  writer: Writer,
  signal: AbortSignal,
  save: () => Promise<void>,
) {
  const confirmed = job.confirmed ?? []
  if (!confirmed.length || confirmed.some((c) => !c.path))
    throw new Error('missing_confirmation')
  const records: Recording[] = (job.records ??= confirmed.map(({ path }) => ({
    path: path ?? '',
    created: false,
    applied: [],
    saved: false,
    state: 'recording',
  })))
  if (recordingState(records) === 'commit_unknown') {
    job.state = 'commit_unknown'
    return
  }
  const guard = () => {
    signal.throwIfAborted()
    if (!writer.ready()) throw new Error('provider_unavailable')
  }
  async function candidate(r: Recording, i: number) {
    const { path } = r
    const selection = job.rules.selections[i]
    const stop = (reason: string, unknown = false) => {
      r.reason = reason
      r.state = unknown ? 'commit_unknown' : 'partially_recorded'
    }
    async function start(step: Recording['pending']) {
      guard()
      r.pending = step
      try {
        await save()
        guard()
      } catch (error) {
        delete r.pending
        throw error
      }
    }
    async function commit(step: 'create' | 'save') {
      await start(step)
      signal.throwIfAborted()
      const status = await writer.commit(
        path,
        step === 'create' ? job.input.sheets[i].path : undefined,
      )
      delete r.pending
      if (status !== 'written' && status !== 'unchanged') {
        stop(step + '_' + status, status === 'paused')
        return false
      }
      if (step === 'create') r.created = true
      else {
        r.saved = true
        r.unchanged = status === 'unchanged'
      }
      await save()
      return true
    }
    r.state = 'recording'
    delete r.reason
    delete r.issues
    if (!r.created && !(await commit('create'))) return
    if (!r.saved) {
      guard()
      const grid = await writer.inspect(path)
      guard()
      const copy = copyTable(grid, selection, job.tables[i])
      if (!copy)
        return stop(
          r.applied.length ? 'working_copy_changed' : 'structure_mismatch',
        )
      if (!r.applied.length)
        r.binding = scoreSheetBinding(
          copy,
          selection,
          confirmed[i],
          job.rules.places,
        )
      const binding = r.binding
      if (!binding) return stop('working_copy_changed')
      if (binding.invalid) return stop('opinion_limits')
      if (r.applied.length) {
        const check = resumeCheck(grid, selection, binding, r.applied.length)
        if (check === 'changed') return stop('working_copy_changed')
        if (check === 'lost') {
          ;(r.lost_unsaved_edits ??= []).push(...r.applied)
          r.applied = []
        }
      }
      await save()
      for (const operations of binding.plans.slice(r.applied.length)) {
        guard()
        const result = await writer.resolve(path, operations)
        signal.throwIfAborted()
        if (result.status !== 'resolved') {
          r.issues = result.issues
          return stop('resolve_' + result.status, result.status === 'paused')
        }
        r.planId = result.planId
        await start('apply')
        signal.throwIfAborted()
        const applied = await result.apply()
        delete r.pending
        if (applied.status !== 'applied')
          return stop('apply_' + applied.status, applied.status === 'paused')
        r.applied.push({ planId: result.planId, revision: applied.revision })
        delete r.planId
        await save()
      }
      if (!(await commit('save'))) return
    }
    guard()
    const readback = await writer.inspect(path)
    guard()
    if (!r.binding) return stop('working_copy_changed')
    r.readback = compareSheet(readback, selection, r.binding)
    r.state = r.readback.matched ? 'recorded' : 'readback_mismatch'
  }
  for (const [i, r] of records.entries()) {
    if (r.state === 'recorded' || r.state === 'readback_mismatch') continue
    try {
      await candidate(r, i)
    } catch (error) {
      signal.throwIfAborted()
      if (r.pending) r.state = 'commit_unknown'
      else throw error
    }
    signal.throwIfAborted()
    await save()
    if (r.state === 'commit_unknown') break
  }
  job.state = recordingState(records)
}
