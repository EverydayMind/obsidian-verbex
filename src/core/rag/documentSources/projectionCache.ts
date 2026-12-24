import type { ModelLocale } from '../../../i18n/modelLocale'

import type { DocumentProjection } from './types'

// The extraction queue retains these projections after startup, so a full scan
// should not evict copies that are already held in memory.
const MAX_BYTES = 32 * 1024 * 1024

/** Time and size of a stored copy on disk. */
export type CopyStamp = { mtime: number; size: number }

/**
 * The document copies that were read last. A question reads the same copies in
 * several steps, and each read parses and checks the whole file. An entry is
 * used only while the file on disk has the same time and size.
 */
export class ProjectionCache {
  private entries = new Map<
    string,
    CopyStamp & { locale: ModelLocale; value: DocumentProjection }
  >()
  private bytes = 0
  private changes = 0
  private running = 0

  /** Runs a change of stored copies. Reads that overlap it are not kept. */
  async change(paths: string[], operation: () => Promise<void>): Promise<void> {
    this.running++
    paths.forEach((path) => this.drop(path))
    try {
      await operation()
    } finally {
      paths.forEach((path) => this.drop(path))
      this.changes++
      this.running--
    }
  }

  /** Returns a check that holds until a stored copy changes. */
  watch(): () => boolean {
    const seen = this.changes
    return () => !this.running && seen === this.changes
  }

  get(
    path: string,
    stamp: CopyStamp,
    locale: ModelLocale,
  ): DocumentProjection | undefined {
    const entry = this.entries.get(path)
    if (!entry) return undefined
    if (
      entry.mtime !== stamp.mtime ||
      entry.size !== stamp.size ||
      entry.locale !== locale
    ) {
      this.drop(path)
      return undefined
    }
    this.entries.delete(path)
    this.entries.set(path, entry)
    return entry.value
  }

  set(
    path: string,
    stamp: CopyStamp,
    locale: ModelLocale,
    value: DocumentProjection,
  ): void {
    this.drop(path)
    if (!(stamp.size <= MAX_BYTES)) return
    for (const oldest of this.entries.keys()) {
      if (this.bytes + stamp.size <= MAX_BYTES) break
      this.drop(oldest)
    }
    this.entries.set(path, {
      mtime: stamp.mtime,
      size: stamp.size,
      locale,
      value,
    })
    this.bytes += stamp.size
  }

  private drop(path: string): void {
    this.bytes -= this.entries.get(path)?.size ?? 0
    this.entries.delete(path)
  }
}
