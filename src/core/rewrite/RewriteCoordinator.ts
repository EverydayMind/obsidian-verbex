import { isAiPrivatePath } from '../../security/aiPrivatePaths'
import type { VerbexSettings } from '../../settings/schema/setting.types'
import { runQuotaBoundedItems } from '../batch/engine'
import { addChatUsage } from '../llm/usageObserver'

import { type ApplyPorts, applyBatches, rebind } from './apply'
import { evidence } from './binding'
import { type Job, type Row, emptyAggregateUsage } from './journal'
import { differences } from './numberFacts'
import { type Input, idOf, limits, pack, parse, send } from './slices'

class JournalFailure extends Error {}

class Blocked extends Error {
  constructor(readonly reason: string) {
    super(reason)
  }
}
export type Ports = ApplyPorts & {
  settings: VerbexSettings
  maxCalls: number
  maxMinutes?: number
  opened?: (job: Job, signal: AbortSignal) => Promise<void>
  prepared?: (job: Job) => void
  slice?: (index: number, total: number) => void
  confirmPrep: (facts: {
    input: Input
    maxCalls: number
    maxMinutes: number
    targets: number
    slices: number
    expectedCalls: number
    excluded: { id: string; reason: Row['reason']; preview: string }[]
    atomicity: Job['atomicity']
  }) => Promise<boolean>
}

export class RewriteCoordinator {
  private active?: AbortController
  constructor(private ports: Ports) {}
  cancel() {
    this.active?.abort()
  }
  start(input: Input, id: string = crypto.randomUUID()) {
    return this.execute(id, structuredClone(input))
  }
  resume(id: string) {
    return this.execute(id)
  }
  private async execute(id: string, input?: Input) {
    if (this.active) throw new Error('job_running')
    const { journal, copy, settings } = this.ports
    this.active = new AbortController()
    const { signal } = this.active
    let job: Job | undefined
    try {
      if (input) {
        if (isAiPrivatePath(input.path)) throw new Error('ai_private')
        const snapshot = await copy.list(input.path, signal)
        const { slices, reasons } = pack(
          input,
          snapshot.paragraphs,
          limits(settings),
        )
        if (!slices.length) throw new Error('no_targets')
        const proof = await evidence(snapshot.paragraphs)
        signal.throwIfAborted()
        job = await journal.open(id, {
          id,
          input,
          snapshot,
          slices,
          evidence: proof,
          rows: reasons.map((reason) =>
            reason
              ? {
                  reason,
                  status: reason === 'oversize' ? 'oversize' : 'excluded',
                }
              : { status: 'not_sent' },
          ),
          confirmed: false,
          atomicity: 'per_batch_only',
          calls: 0,
          auto: false,
          usage: emptyAggregateUsage(),
          attempts: [],
          batches: [],
        })
      } else {
        job = await journal.open(id)
        if (isAiPrivatePath(job.input.path)) throw new Error('ai_private')
        await this.ports.opened?.(job, signal)
        signal.throwIfAborted()
        const current = await copy.list(
          job.input.path,
          signal,
          job.snapshot.providerId,
        )
        const unknown = job.batches.find((b) => b.status === 'unknown')
        if (unknown) {
          await this.ports.review(structuredClone(job), [...unknown.indices])
          return { job, status: 'unknown' }
        }
        if (
          job.batches.some(
            (b) =>
              b.status === 'not_applied' &&
              b.issues !== 'interrupted' &&
              b.issues !== 'declined',
          )
        )
          return { job, status: 'not_applied' }
        const last = job.batches.at(-1)
        if (last?.status === 'planned')
          await journal.record(job, {
            kind: 'batch',
            index: job.batches.length - 1,
            batch: { ...last, status: 'not_applied', issues: 'interrupted' },
          })
        const unsent = job.rows.flatMap((r, i) =>
          ['not_sent', 'sent'].includes(r.status) ? [i] : [],
        )
        await rebind(this.ports, job, current, unsent)
      }
      if (input) await this.ports.opened?.(job, signal)
      const status = await this.run(job, signal)
      signal.throwIfAborted()
      return { job, status }
    } catch (e) {
      if (e instanceof JournalFailure) throw e
      if (signal.aborted) return { job, status: 'cancelled' as const }
      if (e instanceof Blocked) return { job, status: e.reason }
      throw e
    } finally {
      this.active = undefined
    }
  }
  private async run(job: Job, signal: AbortSignal) {
    const p = this.ports
    signal.throwIfAborted()
    if (!job.confirmed) {
      const ok = await p.confirmPrep({
        input: structuredClone(job.input),
        maxCalls: p.maxCalls,
        maxMinutes: p.maxMinutes ?? 0,
        targets: job.slices.reduce((n, s) => n + s.indices.length, 0),
        slices: job.slices.length,
        expectedCalls: job.slices.length,
        atomicity: job.atomicity,
        excluded: job.rows.flatMap((r, i) =>
          r.reason
            ? [
                {
                  id: idOf(i),
                  reason: r.reason,
                  preview: job.snapshot.paragraphs[i].text.slice(0, 80),
                },
              ]
            : [],
        ),
      })
      signal.throwIfAborted()
      if (!ok) return 'declined'
      await p.journal.record(job, { kind: 'confirm' })
    }
    signal.throwIfAborted()
    p.prepared?.(job)
    if (!Number.isSafeInteger(p.maxCalls) || p.maxCalls <= 0)
      throw new Error('invalid_call_limit')
    const items = job.slices
      .map((slice, index) => ({ slice, index }))
      .filter(({ slice }) =>
        slice.indices.some(
          (i) =>
            !job.rows[i].stale &&
            ['not_sent', 'sent'].includes(job.rows[i].status),
        ),
      )
    if (items.length && job.calls >= p.maxCalls) return 'budget'
    const result = await runQuotaBoundedItems({
      items,
      quota: {
        maxCompletionCalls: p.maxCalls - job.calls,
        maxElapsedMs: (p.maxMinutes ?? 0) * 60000,
        startedAtMs: Date.now() - (job.run?.elapsed ?? 0),
      },
      execute: async ({ index }) => {
        p.slice?.(index + 1, job.slices.length)
        const before = job.calls,
          started = Date.now()
        try {
          await this.process(job, index, signal)
        } finally {
          if (job.run)
            await p.journal.record(job, {
              kind: 'run',
              run: {
                ...job.run,
                elapsed: job.run.elapsed + Math.max(0, Date.now() - started),
              },
            })
        }
        return job.calls - before
      },
    })
    signal.throwIfAborted()
    if (result.pausedByQuota) return 'budget'
    if (!job.accepted) {
      const accepted = new Set(await p.review(structuredClone(job), []))
      const indices = job.rows.flatMap((r, i) =>
        r.status === 'proposed' && !r.stale && accepted.has(idOf(i)) ? [i] : [],
      )
      await p.journal.record(job, { kind: 'review', indices })
    }
    signal.throwIfAborted()
    return applyBatches(p, job, signal)
  }
  private async process(job: Job, index: number, signal: AbortSignal) {
    const { journal, maxCalls, settings } = this.ports
    const slice = job.slices[index],
      rows = job.snapshot.paragraphs
    const indices = slice.indices.filter((i) => !job.rows[i].stale)
    const outgoing = { ...slice, indices }
    if (slice.before !== undefined && job.rows[slice.before].stale)
      delete outgoing.before
    if (slice.after !== undefined && job.rows[slice.after].stale)
      delete outgoing.after
    const attempts = job.attempts[index] ?? []
    const save = () =>
      journal.record(job, {
        kind: 'slice',
        index,
        rows: slice.indices.map((i) => job.rows[i]),
        calls: job.calls,
        auto: job.auto,
        usage: job.usage,
        attempts,
      })
    while (attempts.length < 2) {
      signal.throwIfAborted()
      const guard = {
        signal,
        supportsRequired: !job.auto,
        onRequiredToolChoiceDropped: () => {
          job.auto = true
        },
        budget: { beforeSend: () => job.calls < maxCalls },
      }
      // The transport hook is synchronous. Serialize fallback sends and
      // flush them before publishing any result or starting the next slice.
      let pending = Promise.resolve()
      let writeError: unknown
      let raw
      try {
        raw = await send(
          job.input,
          rows,
          outgoing,
          settings,
          guard,
          job.id,
          [job.id, index, job.calls].join(':'),
          () => {
            job.calls++
            for (const i of indices) job.rows[i].status = 'sent'
            const event = {
              kind: 'sent' as const,
              index,
              calls: job.calls,
              auto: job.auto,
            }
            pending = pending
              .then(() => journal.append(event))
              .catch((error) => {
                writeError = error
                this.cancel()
              })
          },
        )
      } finally {
        await pending
      }
      if (writeError)
        throw new JournalFailure('journal_write_failed', { cause: writeError })
      if (typeof raw === 'string') {
        await save()
        signal.throwIfAborted()
        throw new Blocked(raw)
      }
      addChatUsage(job.usage, raw)
      const parsed = parse(raw, { ...slice, indices })
      attempts.push(typeof parsed === 'string' ? parsed : 'valid')
      if (typeof parsed !== 'string') {
        for (const i of indices) {
          const proposal = parsed.find((r) => r.id === idOf(i))
          job.rows[i] = proposal
            ? {
                status: 'proposed',
                text: proposal.text,
                facts: differences(rows[i].text, proposal.text),
              }
            : { status: 'no_proposal' }
        }
        await save()
        return
      }
      if (attempts.length === 2)
        for (const i of indices) job.rows[i].status = 'unresolved'
      await save()
    }
  }
}
