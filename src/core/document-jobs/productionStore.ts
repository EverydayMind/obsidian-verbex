import type { JsonObject } from '../../provider/interop/protocol'

import { type FormatJob, type ProductionKey, SHA, copy } from './jobTypes'
import { productionId } from './productionIdentity'

export type Written = { key: ProductionKey; sha256: string }
type Production = Written & { receipt: JsonObject }

/** Only confirmed writes are remembered; persistent checkpoints guard unknown writes. */
export class ProductionStore {
  /** In the order written. Earlier versions stay, because undoing a save brings one back. */
  private entries: Production[] = []
  hasJob(id: string): boolean {
    return this.entries.some((entry) => entry.key.jobId === id)
  }
  deleteJob(id: string): void {
    this.entries = this.entries.filter((entry) => entry.key.jobId !== id)
  }
  /** Every file the job has written, in that order, with what it was made from. */
  written(jobId: string): Written[] {
    return this.entries
      .filter(({ key }) => key.jobId === jobId)
      .map(({ key, sha256 }) => copy({ key, sha256 }))
  }
  record(
    job: FormatJob,
    key: ProductionKey,
    sha256: string,
    receipt: JsonObject,
  ): void {
    if (
      job.status.state !== 'ready' ||
      (job.kind === 'template'
        ? !key.templateSha256 ||
          key.derivationSha256 !== undefined ||
          !SHA.test(key.templateSha256)
        : job.status.data.bundle.derivation_sha256 !== key.derivationSha256 ||
          !key.derivationSha256 ||
          !SHA.test(key.derivationSha256)) ||
      !key.draftPath ||
      !key.outputPath ||
      !SHA.test(key.draftSha256) ||
      !SHA.test(sha256) ||
      receipt.state !== 'produced' ||
      receipt.written !== key.outputPath ||
      receipt.sha256 !== sha256
    )
      throw new Error('Invalid production record.')
    this.entries.push(copy({ key, sha256, receipt }))
  }
  /** What this job wrote to the output path, against the file that is there now. */
  async previous(
    key: ProductionKey,
    readHash: (path: string) => Promise<string | null>,
    assertCurrent: () => void,
  ) {
    const written = () =>
      this.entries.filter(
        ({ key: { jobId, outputPath } }) =>
          jobId === key.jobId && outputPath === key.outputPath,
      )
    const versions = written().reverse()
    if (!versions.length) return { state: 'none' as const }
    const current = await readHash(key.outputPath)
    assertCurrent()
    if (written().length !== versions.length)
      throw new Error('Production changed during readback.')
    const { sha256 } = versions[0]
    if (current === null) return { state: 'output_missing' as const, sha256 }
    if (!SHA.test(current)) throw new Error('Output readback unavailable.')
    const found = versions.filter((entry) => entry.sha256 === current)
    if (!found.length) return { state: 'output_changed' as const, sha256 }
    const id = productionId(key)
    const same = found.find((entry) => productionId(entry.key) === id)
    if (same) return { state: 'same' as const, receipt: copy(same.receipt) }
    const { draftPath } = found[0].key
    return { state: 'own_output' as const, sha256: current, draftPath }
  }
}
