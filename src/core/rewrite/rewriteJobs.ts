import type { JobStoreFileAdapter } from '../batch/jobStore'

import { type Job, RewriteJournal } from './journal'
import { type Ports, RewriteCoordinator } from './RewriteCoordinator'
import { canResume, rewriteStatus } from './rewriteStatus'
import type { Input } from './slices'

type Storage = Pick<
  JobStoreFileAdapter,
  'exists' | 'list' | 'read' | 'mkdir' | 'append' | 'stat'
>
type Limits = { calls?: number; minutes?: number }
type Options = Omit<Ports, 'journal' | 'maxCalls'> & {
  progress: (state: string) => void
}
const root = '.verbex/rewrite'
export class RewriteJobs {
  private latest?: Job
  private active?: {
    id: string
    coordinator: RewriteCoordinator
    done: Promise<void>
  }
  private disposed = false
  private cancelling = false
  private closingPaused = false
  readonly ready: Promise<void>
  constructor(
    private storage: Storage,
    private options: Options,
  ) {
    this.ready = this.restore().catch(() => {
      this.options.progress('journal_error')
    })
  }
  private async restore() {
    if (!(await this.storage.exists(root))) return
    const { folders } = await this.storage.list(root)
    const entries = await Promise.all(
      folders
        .filter((f) => /^\.verbex\/rewrite\/[a-z0-9-]+$/i.test(f))
        .map(async (f) => ({
          id: f.slice(root.length + 1),
          time: (await this.storage.stat(f + '/journal.jsonl'))?.mtime ?? 0,
        })),
    )
    for (const { id } of entries.sort((a, b) => b.time - a.time)) {
      try {
        this.latest = await new RewriteJournal(this.storage).open(id)
        return
      } catch {
        if (!this.disposed) this.options.progress('journal_error')
      }
    }
  }
  async settled() {
    await this.active?.done
  }
  get running() {
    return !!this.active
  }
  get resumable() {
    return !this.active && !!this.latest && canResume(this.latest)
  }
  get hasJob() {
    return !!this.latest
  }
  dispose() {
    this.disposed = true
    this.active?.coordinator.cancel()
  }
  async status(id?: string) {
    await this.ready
    if (
      this.active &&
      (!id || id === this.active.id) &&
      this.latest?.id !== this.active.id
    )
      return { job_id: this.active.id, status: 'preparing', resumable: false }
    const job =
      !id || id === this.latest?.id
        ? this.latest
        : await new RewriteJournal(this.storage).open(id)
    if (!job) throw new Error('missing')
    return rewriteStatus(job, this.active?.id === job.id)
  }
  async cancel(id: string) {
    await this.ready
    if (this.active?.id === id) {
      this.cancelling = true
      this.active.coordinator.cancel()
      await this.active.done
      if (this.latest?.id !== id)
        return { job_id: id, status: 'cancelled', resumable: false }
    } else if (
      !this.closingPaused &&
      this.resumable &&
      this.latest?.id === id
    ) {
      this.closingPaused = true
      try {
        const journal = new RewriteJournal(this.storage)
        const job = await journal.open(id)
        if (this.active || this.latest?.id !== id)
          throw new Error('job_running')
        await journal.record(job, {
          kind: 'run',
          run: {
            calls: 500,
            minutes: 60,
            elapsed: 0,
            ...job.run,
            status: 'cancelled',
          },
        })
        this.latest = job
      } finally {
        this.closingPaused = false
      }
    } else throw new Error('missing')
    return this.status(id)
  }
  async launch(
    input?: Input,
    id: string = crypto.randomUUID(),
    raise?: Limits,
    signal?: AbortSignal,
  ) {
    await this.ready
    if (this.disposed || signal?.aborted) throw new Error('unavailable')
    if (this.active || this.closingPaused || (input && this.resumable))
      throw new Error('job_running')
    if (!input && (!this.resumable || this.latest?.id !== id))
      throw new Error('not_resumable')
    const journal = new RewriteJournal(this.storage)
    let opened: Job | undefined
    const prior = input ? undefined : this.latest?.run
    const ports: Ports = {
      ...this.options,
      journal,
      maxCalls: Math.max(prior?.calls ?? 500, raise?.calls ?? 0),
      maxMinutes: Math.max(prior?.minutes ?? 60, raise?.minutes ?? 0),
      opened: async (job, signal) => {
        if (!input && !canResume(job)) throw new Error('not_resumable')
        await journal.record(job, {
          kind: 'run',
          run: {
            status: 'running',
            calls: ports.maxCalls,
            minutes: ports.maxMinutes ?? 60,
            elapsed: prior?.elapsed ?? 0,
          },
        })
        await this.options.opened?.(job, signal)
        opened = this.latest = job
      },
    }
    const coordinator = new RewriteCoordinator(ports)
    const abort = () => coordinator.cancel()
    signal?.addEventListener('abort', abort, { once: true })
    this.cancelling = false
    return new Promise<ReturnType<typeof rewriteStatus>>((resolve, reject) => {
      ports.prepared = (job) => {
        signal?.removeEventListener('abort', abort)
        resolve(rewriteStatus(job, true))
      }
      const finish = async (status: string) => {
        if (opened?.run)
          await journal.record(opened, {
            kind: 'run',
            run: { ...opened.run, status },
          })
        if (!this.disposed) this.options.progress(status)
      }
      const run = async () => {
        try {
          this.options.progress('preparing')
          const result = await (input
            ? coordinator.start(input, id)
            : coordinator.resume(id))
          const status = this.disposed
            ? 'interrupted'
            : this.cancelling
              ? 'cancelled'
              : result.status
          await finish(status)
          if (result.job) resolve(rewriteStatus(result.job))
          else reject(new Error(status))
        } catch (error) {
          try {
            await finish('interrupted')
          } catch {
            if (!this.disposed) this.options.progress('journal_error')
          }
          reject(
            error instanceof Error
              ? error
              : new Error(
                  typeof error === 'string' ? error : 'Rewrite job failed',
                ),
          )
        } finally {
          signal?.removeEventListener('abort', abort)
          this.active = undefined
        }
      }
      this.active = { id, coordinator, done: run() }
    })
  }
}
