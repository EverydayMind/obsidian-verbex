import type { DataAdapter } from 'obsidian'

import type { DocumentProjection } from '../rag/documentSources/types'

import { type Job, active } from './evaluationJob'

const root = '.verbex/evaluation'
function folder(id: string) {
  if (!/^[a-z0-9-]+$/i.test(id)) throw new Error('invalid_id')
  return root + '/' + id
}
export class StorageFailure extends Error {}
export class EvaluationStore {
  private tail = Promise.resolve()
  constructor(private adapter: DataAdapter) {}
  private queue(task: () => Promise<void>) {
    const next = this.tail.then(task).catch(() => {
      throw new StorageFailure()
    })
    this.tail = next.catch(() => undefined)
    return next
  }
  async recover() {
    const a = this.adapter
    if (!(await a.exists(root))) return
    const ids = (await a.list(root)).folders
      .map((p) => p.slice(p.lastIndexOf('/') + 1))
      .sort()
      .reverse()
    let latest: Job | undefined
    for (const id of ids) {
      const job = await this.read(id)
      if (!job) continue
      latest ??= job
      if (active(job.state)) return job
    }
    return latest
  }
  async read(id: string): Promise<Job | undefined> {
    const path = folder(id) + '/job.json'
    for (const suffix of ['', '.next', '.prev']) {
      if (!(await this.adapter.exists(path + suffix))) continue
      const job = JSON.parse(await this.adapter.read(path + suffix)) as Job
      if (job.schemaVersion !== 1 || job.id !== id) throw new StorageFailure()
      return job
    }
  }
  private replace(id: string, file: string, body: string, signal: AbortSignal) {
    return this.queue(async () => {
      const a = this.adapter
      const dir = folder(id)
      for (const path of ['.verbex', root, dir]) {
        if (!(await a.exists(path))) {
          signal.throwIfAborted()
          await a.mkdir(path)
        }
      }
      const path = dir + '/' + file
      signal.throwIfAborted()
      await a.write(path + '.next', body)
      if (await a.exists(path)) {
        if (await a.exists(path + '.prev')) {
          signal.throwIfAborted()
          await a.remove(path + '.prev')
        }
        signal.throwIfAborted()
        await a.rename(path, path + '.prev')
      }
      signal.throwIfAborted()
      await a.rename(path + '.next', path)
    })
  }
  save(job: Job, signal: AbortSignal) {
    return this.replace(job.id, 'job.json', JSON.stringify(job), signal)
  }
  async ledger(id: string, entry: unknown, signal: AbortSignal) {
    const line = JSON.stringify(entry) + '\n'
    return this.queue(async () => {
      signal.throwIfAborted()
      await this.adapter.append(folder(id) + '/ledger.jsonl', line)
    })
  }
  saveSource(
    id: string,
    index: number,
    p: DocumentProjection,
    signal: AbortSignal,
  ) {
    return this.replace(
      id,
      'source-' + String(index) + '.json',
      JSON.stringify(p),
      signal,
    )
  }
  async projection(job: Job, path: string) {
    const index = job.sources.findIndex(
      (s) => s.path === path && s.facts.origin,
    )
    if (index < 0) return []
    try {
      const p = JSON.parse(
        await this.adapter.read(
          folder(job.id) + '/source-' + String(index) + '.json',
        ),
      ) as DocumentProjection
      if (p.path !== path) throw new StorageFailure()
      return [p]
    } catch {
      throw new StorageFailure()
    }
  }
  deleteJob(id: string) {
    return this.queue(() => this.adapter.rmdir(folder(id), true))
  }
}
