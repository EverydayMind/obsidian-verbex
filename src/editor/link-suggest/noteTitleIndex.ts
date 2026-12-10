import {
  type CachedMetadata,
  type TAbstractFile,
  type TFile,
  parseFrontMatterAliases,
} from 'obsidian'

import { stripKoreanParticle } from '../../core/rag/bm25'
import { runtimeTimers } from '../../platform/runtime'

import { normalizeMatchText } from './linkSpan'
import { hasCjkChar } from './typedRun'

export const NOTE_TITLE_INDEX_YIELD_EVERY = 1000
export function containsWholeName(runNorm: string, nameNorm: string): boolean {
  if (!nameNorm) return false
  const cjk = hasCjkChar(nameNorm)
  let pos = runNorm.indexOf(nameNorm)
  while (pos >= 0) {
    const prefix = runNorm.slice(0, pos)
    const beforeOk = cjk
      ? !/[\p{L}\p{N}](?:[-/])?$/u.test(prefix)
      : !/[a-z0-9]$/i.test(prefix)
    const end = pos + nameNorm.length
    if (
      beforeOk &&
      (cjk || end === runNorm.length || !/[a-z0-9]/i.test(runNorm[end]))
    )
      return true
    pos = runNorm.indexOf(nameNorm, pos + 1)
  }
  return false
}

export function distinctiveMaxNames(totalNameCount: number): number {
  return Math.min(3, Math.max(1, Math.floor(totalNameCount * 0.05)))
}

export type IndexedNoteName = {
  raw: string
  normalized: string
  grams: Set<string>
}

export type NoteTitleEntry = {
  path: string
  basename: string
  names: IndexedNoteName[]
}

export type TitleSearchHit = {
  path: string
  score: number
}

export type NoteTitleIndexPorts = {
  getMarkdownFiles: () => TFile[]
  getFileCache: (file: TFile) => CachedMetadata | null
  yieldBatch?: () => Promise<void>
}

/**
 * Extract 2- and 3-character grams for CJK words (both raw and particle-stripped)
 * and whole words (>= 2 chars) for Latin/alphanumeric tokens.
 * Single-character grams are intentionally omitted to avoid noisy matches.
 */
export function extractNameGrams(text: string): Set<string> {
  const grams = new Set<string>()
  const normalized = normalizeMatchText(text)
  const words = normalized.match(/[\p{L}\p{N}]+/gu) ?? []

  for (const word of words) {
    if (hasCjkChar(word)) {
      const stripped = stripKoreanParticle(word)
      for (const candidate of [word, stripped]) {
        if (!candidate) continue
        if (!hasCjkChar(candidate)) {
          if (Array.from(candidate).length >= 2) grams.add(candidate)
          continue
        }
        const chars = Array.from(candidate)
        for (let size = 2; size <= 3; size += 1) {
          if (chars.length < size) continue
          for (let i = 0; i <= chars.length - size; i += 1) {
            grams.add(chars.slice(i, i + size).join(''))
          }
        }
      }
      // Also preserve embedded Latin/alphanumeric words like "dram" in "dram이".
      for (const latin of word.match(/[a-z0-9]{2,}/g) ?? []) {
        grams.add(latin)
      }
    } else if (Array.from(word).length >= 2) {
      grams.add(word)
    }
  }

  return grams
}

function collectNames(file: TFile, cache: CachedMetadata | null): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const add = (value: string) => {
    const trimmed = value.trim()
    if (!trimmed) return
    const key = normalizeMatchText(trimmed)
    if (seen.has(key)) return
    seen.add(key)
    out.push(trimmed)
  }

  add(file.basename)
  const aliases = parseFrontMatterAliases(cache?.frontmatter) ?? []
  for (const alias of aliases) {
    if (typeof alias === 'string') add(alias)
  }
  return out
}

function isMarkdownFile(file: TAbstractFile | TFile): file is TFile {
  return 'extension' in file && file.extension === 'md'
}

export class NoteTitleIndex {
  private readonly entries = new Map<string, NoteTitleEntry>()
  private readonly gramNameCounts = new Map<string, number>()
  private readonly gramToPaths = new Map<string, Set<string>>()
  private totalNameCount = 0
  private ready = false
  private disposed = false
  private buildPromise: Promise<void> | null = null
  private pendingMutations: (
    | { kind: 'upsert'; file: TFile; path: string }
    | { kind: 'remove'; path: string }
  )[] = []

  constructor(private readonly ports: NoteTitleIndexPorts) {}

  isReady(): boolean {
    return this.ready && !this.disposed
  }

  getTotalNameCount(): number {
    return this.ready ? this.totalNameCount : 0
  }

  getGramNameCount(gram: string): number {
    return this.ready ? (this.gramNameCounts.get(gram) ?? 0) : 0
  }

  getEntry(path: string): NoteTitleEntry | null {
    if (!this.ready) return null
    return this.entries.get(path) ?? null
  }

  /**
   * Starts building the in-memory index lazily on first use, yielding every
   * 1,000 notes so the renderer thread stays responsive. Queries made before
   * completion return empty results.
   */
  ensureBuilding(): Promise<void> {
    if (this.disposed) return Promise.resolve()
    if (this.ready) return Promise.resolve()
    if (this.buildPromise) return this.buildPromise

    const yieldBatch =
      this.ports.yieldBatch ??
      (() =>
        new Promise<void>((resolve) => {
          runtimeTimers.setTimeout(resolve, 0)
        }))

    this.buildPromise = (async () => {
      const files = this.ports.getMarkdownFiles()
      for (let i = 0; i < files.length; i += 1) {
        if (this.disposed) return
        const file = files[i]
        if (file.extension === 'md') {
          this.upsertInternal(file)
        }
        if (
          (i + 1) % NOTE_TITLE_INDEX_YIELD_EVERY === 0 &&
          i + 1 < files.length
        ) {
          await yieldBatch()
        }
      }
      if (this.disposed) return
      const queued = this.pendingMutations
      this.pendingMutations = []
      for (const mutation of queued) {
        if (mutation.kind === 'remove') {
          this.removeInternal(mutation.path)
        } else if (mutation.file.extension === 'md') {
          this.upsertInternal(mutation.file)
        } else {
          this.removeInternal(mutation.path)
          this.removeInternal(mutation.file.path)
        }
      }
      this.ready = true
    })().finally(() => {
      if (!this.ready) {
        this.buildPromise = null
      }
    })

    return this.buildPromise
  }

  onMetadataChanged(file: TFile): void {
    if (this.disposed || file.extension !== 'md') return
    if (!this.ready) {
      if (this.buildPromise) {
        this.pendingMutations.push({ kind: 'upsert', file, path: file.path })
      }
      return
    }
    this.upsertInternal(file)
  }

  onVaultCreate(file: TAbstractFile): void {
    if (this.disposed || !isMarkdownFile(file)) return
    if (!this.ready) {
      if (this.buildPromise) {
        this.pendingMutations.push({ kind: 'upsert', file, path: file.path })
      }
      return
    }
    this.upsertInternal(file)
  }

  onVaultDelete(file: TAbstractFile): void {
    if (this.disposed) return
    if (!this.ready) {
      if (this.buildPromise) {
        this.pendingMutations.push({ kind: 'remove', path: file.path })
      }
      return
    }
    this.removeInternal(file.path)
  }

  onVaultRename(file: TAbstractFile, oldPath: string): void {
    if (this.disposed) return
    if (!this.ready) {
      if (this.buildPromise) {
        this.pendingMutations.push({ kind: 'remove', path: oldPath })
        if (isMarkdownFile(file)) {
          this.pendingMutations.push({ kind: 'upsert', file, path: file.path })
        }
      }
      return
    }
    this.removeInternal(oldPath)
    if (isMarkdownFile(file)) {
      this.upsertInternal(file)
    }
  }

  search(runText: string, limit: number): TitleSearchHit[] {
    if (!this.ready || this.disposed || limit <= 0) return []
    const runGrams = extractNameGrams(runText)
    if (runGrams.size === 0) return []

    const candidatePaths = new Set<string>()
    for (const gram of runGrams) {
      const paths = this.gramToPaths.get(gram)
      if (!paths) continue
      for (const path of paths) candidatePaths.add(path)
    }
    if (candidatePaths.size === 0) return []

    const runNorm = normalizeMatchText(runText)
    const uniqueThreshold = distinctiveMaxNames(this.totalNameCount)
    const scored: TitleSearchHit[] = []

    for (const path of candidatePaths) {
      const entry = this.entries.get(path)
      if (!entry) continue
      let bestScore = 0

      for (const name of entry.names) {
        let uniqueTotal = 0
        let uniqueMatched = 0
        let totalMatched = 0

        for (const gram of name.grams) {
          const isMatched = runGrams.has(gram)
          if (isMatched) totalMatched += 1
          const df = this.gramNameCounts.get(gram) ?? 1
          if (df <= uniqueThreshold) {
            uniqueTotal += 1
            if (isMatched) uniqueMatched += 1
          }
        }

        if (totalMatched === 0) continue
        const uniqueRatio = uniqueTotal > 0 ? uniqueMatched / uniqueTotal : 0
        const totalRatio =
          name.grams.size > 0 ? totalMatched / name.grams.size : 0
        const exactBonus =
          name.normalized.length >= 2 &&
          containsWholeName(runNorm, name.normalized)
            ? 10
            : 0
        const score =
          exactBonus + uniqueMatched * 2 + uniqueRatio * 3 + totalRatio
        if (score > bestScore) bestScore = score
      }

      if (bestScore > 0) {
        scored.push({ path, score: bestScore })
      }
    }

    scored.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
    return scored.slice(0, limit)
  }

  dispose(): void {
    this.disposed = true
    this.ready = false
    this.buildPromise = null
    this.pendingMutations = []
    this.entries.clear()
    this.gramNameCounts.clear()
    this.gramToPaths.clear()
    this.totalNameCount = 0
  }

  private upsertInternal(file: TFile): void {
    this.removeInternal(file.path)
    const cache = this.ports.getFileCache(file)
    const rawNames = collectNames(file, cache)
    const indexedNames: IndexedNoteName[] = rawNames.map((raw) => ({
      raw,
      normalized: normalizeMatchText(raw),
      grams: extractNameGrams(raw),
    }))
    const entry: NoteTitleEntry = {
      path: file.path,
      basename: file.basename,
      names: indexedNames,
    }
    this.entries.set(file.path, entry)
    this.totalNameCount += indexedNames.length

    for (const name of indexedNames) {
      for (const gram of name.grams) {
        this.gramNameCounts.set(gram, (this.gramNameCounts.get(gram) ?? 0) + 1)
        let paths = this.gramToPaths.get(gram)
        if (!paths) {
          paths = new Set<string>()
          this.gramToPaths.set(gram, paths)
        }
        paths.add(file.path)
      }
    }
  }

  private removeInternal(path: string): void {
    const existing = this.entries.get(path)
    if (!existing) return
    this.entries.delete(path)
    this.totalNameCount = Math.max(
      0,
      this.totalNameCount - existing.names.length,
    )

    const touchedGrams = new Set<string>()
    for (const name of existing.names) {
      for (const gram of name.grams) {
        touchedGrams.add(gram)
        const nextCount = (this.gramNameCounts.get(gram) ?? 1) - 1
        if (nextCount <= 0) {
          this.gramNameCounts.delete(gram)
        } else {
          this.gramNameCounts.set(gram, nextCount)
        }
      }
    }

    for (const gram of touchedGrams) {
      const paths = this.gramToPaths.get(gram)
      if (!paths) continue
      paths.delete(path)
      if (paths.size === 0) {
        this.gramToPaths.delete(gram)
      }
    }
  }
}
