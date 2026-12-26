import type { App, Plugin, TFile } from 'obsidian'

import type { VerbexSettings } from '../../settings/schema/setting.types'
import { sha256Hex } from '../../utils/hash'
import { configuredTemplatesFolder } from '../obsidian-core/templatesSettings'
import { shouldIndexSource } from '../rag/documentSources/indexableSources'

import { baseLabelsOf } from './baseLabels'
import { analyzeVaultConventions } from './conventionsAnalyzer'
import {
  type ConventionsLayerInput,
  type RegisteredConventions,
  buildConventionsLayer,
} from './conventionsLayer'
import {
  type ConventionsAnalysis,
  cleanObservation,
} from './conventionsObservations'
import {
  MAX_CONVENTIONS_BYTES,
  VAULT_CONVENTIONS_PATH,
  parseVaultConventions,
} from './conventionsSchema'

export type RegisteredConventionsRead = Exclude<
  RegisteredConventions,
  { status: 'disabled' }
> & {
  sha256: string | null
  /** Exact adapter text for a change proposal's before value. */
  sourceText: string | null
}
export type ConventionsServiceInput = Pick<
  ConventionsLayerInput,
  'request' | 'inputBudget' | 'simple' | 'contextOff'
> & {
  settings: VerbexSettings
  currentFile?: TFile | null
}

const noSource = { sourceText: null, sha256: null }

export class VaultConventionsService {
  private registered?: {
    size: number
    mtime: number
    result: RegisteredConventionsRead
  }
  private generation = 0
  private analysis?: { key: string; result: ConventionsAnalysis }

  constructor(private readonly app: App) {}

  async readRegistered(): Promise<RegisteredConventionsRead> {
    const adapter = this.app.vault.adapter
    const generation = this.generation
    try {
      if (typeof adapter.stat !== 'function')
        return (await adapter.exists(VAULT_CONVENTIONS_PATH))
          ? await this.readText()
          : { status: 'missing', ...noSource }
      const stat = await adapter.stat(VAULT_CONVENTIONS_PATH)
      if (!stat || stat.type !== 'file') {
        if (generation === this.generation) this.registered = undefined
        return stat
          ? { status: 'read_error', reason: 'Expected a file', ...noSource }
          : { status: 'missing', ...noSource }
      }
      const { size, mtime } = stat
      if (this.registered?.size === size && this.registered.mtime === mtime)
        return this.registered.result
      const result: RegisteredConventionsRead =
        size > MAX_CONVENTIONS_BYTES
          ? {
              status: 'too_large',
              reason: 'Maximum size is 128 KiB',
              ...noSource,
            }
          : await this.readText()
      if (generation === this.generation)
        this.registered = { size, mtime, result }
      return result
    } catch {
      return {
        status: 'read_error',
        reason: 'Unable to read the conventions file',
        ...noSource,
      }
    }
  }

  private async readText(): Promise<RegisteredConventionsRead> {
    const text = await this.app.vault.adapter.read(VAULT_CONVENTIONS_PATH)
    return {
      ...parseVaultConventions(text),
      sha256: await sha256Hex(text),
      sourceText: text,
    }
  }

  getAnalysis(settings: VerbexSettings): ConventionsAnalysis {
    const templatesFolder = configuredTemplatesFolder(this.app)
    const { excludePaths, excludeTypes, documents } = settings.verbex.search
    const { includePatterns, excludePatterns } = settings.ragOptions
    const key = JSON.stringify([
      excludePaths,
      excludeTypes,
      documents.enabled,
      // Resolved frontmatter links can point to indexed binary documents.
      documents.formats,
      documents.excludePaths,
      documents.includePaths,
      includePatterns,
      excludePatterns,
      templatesFolder,
    ])
    if (this.analysis?.key !== key) {
      const options = { templatesFolder }
      const result = analyzeVaultConventions(this.app, settings, options)
      this.analysis = { key, result }
    }
    return this.analysis.result
  }

  markAnalysisStale(): void {
    this.analysis = undefined
  }

  invalidateRegistered(): void {
    this.generation++
    this.registered = undefined
  }

  invalidateForPaths(...paths: string[]): void {
    if (paths.includes(VAULT_CONVENTIONS_PATH)) this.invalidateRegistered()
  }

  async buildLayer(input: ConventionsServiceInput) {
    const { settings, contextOff, currentFile } = input
    const { enabled, observed } = settings.verbex.conventions
    const registered = enabled
      ? await this.readRegistered()
      : { status: 'disabled' as const }
    const analysis = observed && !contextOff ? this.getAnalysis(settings) : null
    const currentNote =
      currentFile && shouldIndexSource(currentFile, settings, false, this.app)
        ? {
            path: currentFile.path,
            propertyKeys: Object.keys(
              this.app.metadataCache?.getFileCache?.(currentFile)
                ?.frontmatter ?? {},
            ).flatMap((key) =>
              key === 'position' ? [] : (cleanObservation(key) ?? []),
            ),
          }
        : null
    return buildConventionsLayer({
      ...input,
      currentNote,
      registered,
      analysis,
      baseLabels: analysis ? await baseLabelsOf(this.app, settings) : [],
    })
  }
}

export function registerVaultConventionsEvents(
  plugin: Plugin,
  service: VaultConventionsService,
): void {
  const stale = () => service.markAnalysisStale()
  plugin.registerEvent(plugin.app.metadataCache.on('changed', stale))
  plugin.registerEvent(plugin.app.metadataCache.on('deleted', stale))
  plugin.registerEvent(plugin.app.vault.on('rename', stale))
  plugin.registerEvent(plugin.app.vault.on('create', stale))
  plugin.registerEvent(plugin.app.vault.on('delete', stale))
}
