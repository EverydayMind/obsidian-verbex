import type { CachedMetadata, TFile } from 'obsidian'

import type { LexicalDocument } from '../../context/LexicalIndex'
import { runtimeTimers } from '../../platform/runtime'
import type { VerbexSettings } from '../../settings/schema/setting.types'

import { type SelectionRangeInput, resolveCandidateSpan } from './linkSpan'
import {
  type NoteMetadataForRanking,
  type RankedCandidateInput,
  type RankedLinkSuggestion,
  passesAutoGate,
  rankLinkSuggestionsDetailed,
} from './linkSuggestionRanking'
import {
  COMMAND_SEMANTIC_DEADLINE_MS,
  DEFAULT_AUTO_BACKOFF_MS,
  DEFAULT_AUTO_DEADLINE_MS,
  DEFAULT_AUTO_SLOW_THRESHOLD_MS,
  type LinkSuggestFooterNotice,
  type LinkSuggestRagEngine,
  type LinkSuggestionSemanticPorts,
  LinkSuggestionSemanticRunner,
  MEANING_CANDIDATE_LIMIT,
} from './linkSuggestionSemantic'
import type { NoteTitleIndex } from './noteTitleIndex'
import type { TypedRun } from './typedRun'

export {
  COMMAND_SEMANTIC_DEADLINE_MS,
  DEFAULT_AUTO_BACKOFF_MS,
  DEFAULT_AUTO_DEADLINE_MS,
  DEFAULT_AUTO_SLOW_THRESHOLD_MS,
  MEANING_CANDIDATE_LIMIT,
  type LinkSuggestFooterNotice,
  type LinkSuggestRagEngine,
}

export const TITLE_CANDIDATE_LIMIT = 50
export const KEYWORD_CANDIDATE_LIMIT = 120
export const COMMAND_TITLE_INDEX_WAIT_MS = 2_000

export type LexicalSnapshotRanker = {
  rankReadySnapshot: (
    query: string,
    limit: number,
    pathPrefix?: string,
  ) => { document: LexicalDocument; score: number }[] | null
}

export type LinkSuggestSearchInput = {
  mode: 'auto' | 'command'
  sourcePath: string
  run: TypedRun
  selection?: SelectionRangeInput | null
  limit: number
  signal?: AbortSignal
}

export type LinkSuggestSearchOutput = {
  items: RankedLinkSuggestion[]
  /** Auto mode: all gate-passing eligible paths before the limit cut. */
  gatedPaths: string[]
  footerNotice: LinkSuggestFooterNotice | null
}

export type LinkSuggestionServicePorts = LinkSuggestionSemanticPorts & {
  getSettings: () => VerbexSettings
  getLexicalIndex: () => LexicalSnapshotRanker | null | undefined
  titleIndex: Pick<
    NoteTitleIndex,
    | 'isReady'
    | 'ensureBuilding'
    | 'search'
    | 'getEntry'
    | 'getTotalNameCount'
    | 'getGramNameCount'
  >
  getFileByPath: (path: string) => TFile | null
  cachedRead: (file: TFile) => Promise<string>
  getFileCache: (file: TFile) => CachedMetadata | null
  getFirstLinkpathDest: (linkpath: string, sourcePath: string) => TFile | null
  shouldIndexSource: (file: TFile, settings: VerbexSettings) => boolean
  isGeneratedSidecar: (
    file: TFile,
    settings: VerbexSettings,
  ) => Promise<boolean>
  isDailyNoteExcluded: (path: string, settings: VerbexSettings) => boolean
}

function isHiddenOrInternalPath(path: string): boolean {
  const parts = path.split('/')
  return parts.some((part) => part.startsWith('.'))
}

function isMarkdownPath(path: string): boolean {
  return path.toLowerCase().endsWith('.md')
}

export class LinkSuggestionService {
  private generation = 0
  private activeController: AbortController | null = null
  private readonly semantic: LinkSuggestionSemanticRunner
  private readonly dismissedBySource = new Map<string, Set<string>>()
  private readonly sourceRefCounts = new Map<string, number>()

  constructor(private readonly ports: LinkSuggestionServicePorts) {
    this.semantic = new LinkSuggestionSemanticRunner(ports)
  }

  dismissTarget(sourcePath: string, targetPath: string): void {
    let set = this.dismissedBySource.get(sourcePath)
    if (!set) {
      set = new Set<string>()
      this.dismissedBySource.set(sourcePath, set)
    }
    set.add(targetPath)
  }

  retainSource(sourcePath: string): void {
    this.sourceRefCounts.set(
      sourcePath,
      (this.sourceRefCounts.get(sourcePath) ?? 0) + 1,
    )
  }

  releaseSource(sourcePath: string): void {
    const next = (this.sourceRefCounts.get(sourcePath) ?? 0) - 1
    if (next <= 0) {
      this.sourceRefCounts.delete(sourcePath)
      this.dismissedBySource.delete(sourcePath)
    } else {
      this.sourceRefCounts.set(sourcePath, next)
    }
  }

  isAutoSemanticDisabledForSession(): boolean {
    return this.semantic.isAutoSemanticDisabledForSession()
  }

  /**
   * Synchronous pre-apply re-check that the target file still exists and
   * passes basic common filters.
   */
  isTargetStillEligible(targetPath: string, sourcePath: string): boolean {
    if (!isMarkdownPath(targetPath)) return false
    if (targetPath === sourcePath) return false
    if (isHiddenOrInternalPath(targetPath)) return false
    const file = this.ports.getFileByPath(targetPath)
    if (!file || file.extension !== 'md') return false
    const settings = this.ports.getSettings()
    if (!this.ports.shouldIndexSource(file, settings)) return false
    if (this.ports.isDailyNoteExcluded(file.path, settings)) return false
    return true
  }

  cancelInFlight(): void {
    this.generation += 1
    this.activeController?.abort()
    this.activeController = null
  }

  dispose(): void {
    this.cancelInFlight()
    this.dismissedBySource.clear()
    this.sourceRefCounts.clear()
  }

  async search(
    input: LinkSuggestSearchInput,
  ): Promise<LinkSuggestSearchOutput | null> {
    this.cancelInFlight()
    const myGen = this.generation
    const controller = new AbortController()
    this.activeController = controller

    const onExternalAbort = () => controller.abort()
    if (input.signal?.aborted) {
      controller.abort()
      return null
    }
    input.signal?.addEventListener('abort', onExternalAbort, { once: true })

    try {
      return await this.executeSearch(input, myGen, controller.signal)
    } finally {
      input.signal?.removeEventListener('abort', onExternalAbort)
      if (this.activeController === controller) {
        this.activeController = null
      }
    }
  }

  private async executeSearch(
    input: LinkSuggestSearchInput,
    myGen: number,
    signal: AbortSignal,
  ): Promise<LinkSuggestSearchOutput | null> {
    const isStale = () => myGen !== this.generation || signal.aborted
    const settings = this.ports.getSettings()
    const queryText = input.selection?.text ?? input.run.text

    // Lazily kick off in-memory title index construction if not ready yet.
    // Command mode waits up to 2s so first invocation still gets title matches.
    if (!this.ports.titleIndex.isReady()) {
      const building = this.ports.titleIndex
        .ensureBuilding()
        .catch(() => undefined)
      if (input.mode === 'command') {
        await this.waitWithDeadlineAndAbort(
          building,
          COMMAND_TITLE_INDEX_WAIT_MS,
          signal,
        )
        if (isStale()) return null
      }
    }

    // 1. Collect title candidates (up to 50)
    const titleIndexReady = this.ports.titleIndex.isReady()
    const titleCandidates: RankedCandidateInput[] = titleIndexReady
      ? this.ports.titleIndex
          .search(queryText, TITLE_CANDIDATE_LIMIT)
          .map((hit) => ({ path: hit.path, score: hit.score }))
      : []

    // 2. Collect keyword candidates from ready BM25 snapshot (up to 120)
    const lexical = this.ports.getLexicalIndex()
    const rawLexical =
      lexical?.rankReadySnapshot(queryText, KEYWORD_CANDIDATE_LIMIT) ?? []
    const keywordCandidates: RankedCandidateInput[] = rawLexical.map((hit) => ({
      path: hit.document.sourcePath ?? hit.document.path,
      score: hit.score,
    }))

    const linkedTargets =
      input.mode === 'auto'
        ? this.collectExistingLinkedPaths(input.sourcePath)
        : null
    const dismissedTargets =
      input.mode === 'auto'
        ? (this.dismissedBySource.get(input.sourcePath) ?? null)
        : null

    const eligibilityCache = new Map<string, boolean>()
    const checkEligibility = async (path: string): Promise<boolean> => {
      const cached = eligibilityCache.get(path)
      if (cached !== undefined) return cached
      const ok = await this.evaluateCandidateEligibility(
        path,
        input.sourcePath,
        settings,
        linkedTargets,
        dismissedTargets,
      )
      eligibilityCache.set(path, ok)
      return ok
    }

    const preCandidates = new Set<string>([
      ...titleCandidates.map((c) => c.path),
      ...keywordCandidates.map((c) => c.path),
    ])
    for (const path of preCandidates) {
      await checkEligibility(path)
      if (isStale()) return null
    }

    const getNoteInfo = (path: string): NoteMetadataForRanking | null => {
      const entry = this.ports.titleIndex.getEntry(path)
      if (entry) {
        return {
          basename: entry.basename,
          names: entry.names.map((n) => n.raw),
        }
      }
      const file = this.ports.getFileByPath(path)
      if (!file) return null
      return { basename: file.basename, names: [file.basename] }
    }

    // In auto mode, check if ANY eligible candidate passes the title/alias gate
    // BEFORE running any semantic query or warmup.
    if (input.mode === 'auto') {
      const totalNameCount = this.ports.titleIndex.getTotalNameCount()
      const getGramNameCount = (gram: string) =>
        this.ports.titleIndex.getGramNameCount(gram)
      let anyPassed = false
      for (const path of preCandidates) {
        if (eligibilityCache.get(path) !== true) continue
        const info = getNoteInfo(path)
        if (!info) continue
        if (
          passesAutoGate({
            runText: input.run.text,
            names: info.names,
            totalNameCount,
            getGramNameCount,
            titleIndexReady,
          })
        ) {
          anyPassed = true
          break
        }
      }
      if (!anyPassed) {
        return { items: [], gatedPaths: [], footerNotice: null }
      }
    }

    // 3. Collect meaning candidates (up to 60) according to mode & search settings
    let meaningCandidates: RankedCandidateInput[] = []
    let footerNotice: LinkSuggestFooterNotice | null = null

    if (settings.verbex.search.mode !== 'bm25') {
      if (input.mode === 'auto') {
        meaningCandidates = await this.semantic.queryAuto(
          queryText,
          settings,
          signal,
        )
      } else {
        const commandSemantic = await this.semantic.queryCommand(
          queryText,
          input.sourcePath,
          settings,
          signal,
        )
        meaningCandidates = commandSemantic.candidates
        footerNotice = commandSemantic.footerNotice
      }
    }

    if (isStale()) return null

    for (const item of meaningCandidates) {
      await checkEligibility(item.path)
      if (isStale()) return null
    }

    const { items: ranked, gatedPaths } = rankLinkSuggestionsDetailed({
      mode: input.mode,
      run: input.run,
      selection: input.selection ?? null,
      titleCandidates,
      keywordCandidates,
      meaningCandidates,
      isEligible: (path) => eligibilityCache.get(path) === true,
      getNoteInfo,
      getGramNameCount: (gram) => this.ports.titleIndex.getGramNameCount(gram),
      totalNameCount: this.ports.titleIndex.getTotalNameCount(),
      titleIndexReady: this.ports.titleIndex.isReady(),
      limit: input.limit,
    })

    if (input.mode === 'command' && !input.selection && ranked.length > 0) {
      // For command candidates without a title hit, check candidate body for span match.
      const resolvedItems: RankedLinkSuggestion[] = []
      for (const item of ranked) {
        if (item.span.matchedBy === 'title') {
          resolvedItems.push(item)
          continue
        }
        const file = this.ports.getFileByPath(item.path)
        let body: string | null = null
        if (file) {
          try {
            body = await this.ports.cachedRead(file)
          } catch {
            body = null
          }
        }
        if (isStale()) return null
        const info = getNoteInfo(item.path)
        const nextSpan = resolveCandidateSpan({
          run: input.run,
          names: info?.names ?? [item.title],
          bodyText: body,
        })
        resolvedItems.push({ ...item, span: nextSpan })
      }
      return { items: resolvedItems, gatedPaths, footerNotice }
    }

    return { items: ranked, gatedPaths, footerNotice }
  }

  private async waitWithDeadlineAndAbort(
    promise: Promise<unknown>,
    deadlineMs: number,
    signal: AbortSignal,
  ): Promise<void> {
    if (signal.aborted) return
    let timer: ReturnType<typeof runtimeTimers.setTimeout> | null = null
    let onAbort: (() => void) | null = null
    const stop = new Promise<void>((resolve) => {
      timer = runtimeTimers.setTimeout(resolve, deadlineMs)
      onAbort = () => resolve()
      signal.addEventListener('abort', onAbort, { once: true })
    })
    try {
      await Promise.race([promise, stop])
    } finally {
      if (timer) runtimeTimers.clearTimeout(timer)
      if (onAbort) signal.removeEventListener('abort', onAbort)
    }
  }

  private collectExistingLinkedPaths(sourcePath: string): Set<string> {
    const linked = new Set<string>()
    const sourceFile = this.ports.getFileByPath(sourcePath)
    if (!sourceFile) return linked
    const cache = this.ports.getFileCache(sourceFile)
    if (!cache) return linked

    const addLink = (rawLink: string) => {
      const hashIndex = rawLink.indexOf('#')
      const linkpath = (
        hashIndex >= 0 ? rawLink.slice(0, hashIndex) : rawLink
      ).trim()
      if (!linkpath) return
      const dest = this.ports.getFirstLinkpathDest(linkpath, sourcePath)
      if (dest) linked.add(dest.path)
    }

    for (const ref of cache.links ?? []) {
      addLink(ref.link)
    }
    for (const ref of cache.frontmatterLinks ?? []) {
      addLink(ref.link)
    }
    return linked
  }

  private async evaluateCandidateEligibility(
    path: string,
    sourcePath: string,
    settings: VerbexSettings,
    linkedTargets: Set<string> | null,
    dismissedTargets: Set<string> | null,
  ): Promise<boolean> {
    if (!isMarkdownPath(path)) return false
    if (path === sourcePath) return false
    if (isHiddenOrInternalPath(path)) return false
    if (linkedTargets?.has(path)) return false
    if (dismissedTargets?.has(path)) return false

    const file = this.ports.getFileByPath(path)
    if (!file || file.extension !== 'md') return false
    if (!this.ports.shouldIndexSource(file, settings)) return false
    if (this.ports.isDailyNoteExcluded(file.path, settings)) return false
    try {
      if (await this.ports.isGeneratedSidecar(file, settings)) return false
    } catch {
      return false
    }
    return true
  }
}
