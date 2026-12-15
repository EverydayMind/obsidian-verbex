import type { SessionEditReceipt } from '../../provider/interop/sessionProtocol'
import type { JobStoreFileAdapter } from '../batch/jobStore'
import { emptyAggregateUsage } from '../llm/usageObserver'

import type { differences } from './numberFacts'
import type { Input, Reason, Slice } from './slices'
import type { Snapshot } from './workingCopyAdapter'

export type Row = {
  status:
    | 'not_sent'
    | 'sent'
    | 'proposed'
    | 'no_proposal'
    | 'unresolved'
    | 'oversize'
    | 'excluded'
  reason?: Reason
  text?: string
  facts?: ReturnType<typeof differences>
  stale?: boolean
}
export type Batch = {
  indices: number[]
  revision: number
  planId?: string
  digest?: string
  status: 'planned' | 'receipt_confirmed' | 'unknown' | 'not_applied'
  approved?: boolean
  receipt?: SessionEditReceipt
  issues?: unknown
}
export type Evidence = { previous?: string; next?: string; table?: string }
export type RunState = {
  status: string
  calls: number
  minutes: number
  elapsed: number
}
export type Job = {
  run?: RunState
  id: string
  input: Input
  snapshot: Snapshot
  evidence: Evidence[]
  rows: Row[]
  slices: Slice[]
  atomicity: 'per_batch_only'
  confirmed: boolean
  accepted?: number[]
  batches: Batch[]
  calls: number
  auto: boolean
  usage: ReturnType<typeof emptyAggregateUsage>
  attempts: string[][]
}
export type Event =
  | { kind: 'init'; job: Job }
  | { kind: 'run'; run: RunState }
  | { kind: 'confirm' }
  | { kind: 'sent'; index: number; calls: number; auto: boolean }
  | { kind: 'review'; indices: number[] }
  | { kind: 'stale'; indices: number[] }
  | { kind: 'batch'; index: number; batch: Batch }
  | {
      kind: 'slice'
      index: number
      rows: Row[]
      calls: number
      auto: boolean
      usage: Job['usage']
      attempts: string[]
    }

function replay(job: Job, event: Event) {
  switch (event.kind) {
    case 'run':
      job.run = event.run
      break
    case 'init':
      throw new Error('duplicate_init')
    case 'sent':
      job.calls = event.calls
      job.auto = event.auto
      for (const i of job.slices[event.index].indices) {
        if (!job.rows[i].stale) job.rows[i].status = 'sent'
      }
      break
    case 'confirm':
      job.confirmed = true
      break
    case 'review':
      job.accepted = event.indices
      break
    case 'stale':
      for (const i of event.indices) job.rows[i].stale = true
      break
    case 'batch':
      job.batches[event.index] = event.batch
      break
    case 'slice':
      job.calls = event.calls
      job.auto = event.auto
      job.usage = event.usage
      job.attempts[event.index] = event.attempts
      job.slices[event.index].indices.forEach((i, j) => {
        job.rows[i] = event.rows[j]
      })
  }
}
type Adapter = Pick<JobStoreFileAdapter, 'read' | 'append' | 'mkdir' | 'exists'>

export class RewriteJournal {
  bytes = 0
  readBytes = 0
  reads = 0
  private seq = 0
  private file = ''
  constructor(private adapter: Adapter) {}
  async open(id: string, initial?: Job) {
    if (!/^[a-z0-9-]+$/i.test(id)) throw new Error('invalid_id')
    const dir = '.verbex/rewrite/' + id
    this.file = dir + '/journal.jsonl'
    this.seq = this.bytes = this.readBytes = this.reads = 0
    if (initial) {
      for (const path of ['.verbex', '.verbex/rewrite', dir]) {
        if (!(await this.adapter.exists(path))) await this.adapter.mkdir(path)
      }
      if (await this.adapter.exists(this.file)) throw new Error('job_exists')
      await this.append({ kind: 'init', job: initial })
      return initial
    }
    const data = await this.adapter.read(this.file)
    this.reads++
    this.bytes = this.readBytes = new TextEncoder().encode(data).length
    if (!data.endsWith('\n')) throw new Error('incomplete_journal')
    let job: Job | undefined
    for (const line of data.slice(0, -1).split('\n')) {
      const { seq, event } = JSON.parse(line) as { seq: number; event: Event }
      if (seq !== this.seq++) throw new Error('invalid_sequence')
      if (!job) {
        if (event.kind !== 'init' || event.job.id !== id)
          throw new Error('invalid_job')
        job = event.job
      } else replay(job, event)
    }
    if (!job) throw new Error('missing_job')
    return job
  }
  async append(event: Event) {
    const line = JSON.stringify({ seq: this.seq, event }) + '\n'
    await this.adapter.append(this.file, line)
    this.bytes += new TextEncoder().encode(line).length
    this.seq++
  }
  async record(job: Job, event: Event) {
    await this.append(event)
    replay(job, event)
  }
}
export { emptyAggregateUsage }
