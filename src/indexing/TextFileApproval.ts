import type { App, TFile } from 'obsidian'

import { shouldIndexSource } from '../core/rag/documentSources/indexableSources'
import {
  TEXT_FILE_MAX_BYTES,
  isTextFilePath,
} from '../core/rag/documentSources/textFiles'
import { embeddingDestination } from '../core/rag/embeddingDestination'
import { t } from '../i18n'
import type { VerbexSettings } from '../settings/schema/setting.types'

import type { ApprovalNotices } from './approvalNotices'
import { IndexApprovalModal } from './IndexApprovalModal'
import { megabytes, textFilesRequest } from './indexApprovalText'

type SearchSettings = VerbexSettings['verbex']['search']

export type ApprovalSettingsHost = {
  app: App
  settings(): VerbexSettings
  save(settings: VerbexSettings): Promise<void>
}

export async function saveSearch(
  host: ApprovalSettingsHost,
  patch: Partial<SearchSettings>,
): Promise<void> {
  const settings = host.settings()
  await host.save({
    ...settings,
    verbex: {
      ...settings.verbex,
      search: { ...settings.verbex.search, ...patch },
    },
  })
}

export function byteCount(files: TFile[]): number {
  return files.reduce((sum, file) => sum + (file.stat?.size ?? 0), 0)
}

/** The user's answer about adding CSV, TSV and TXT files to the index. */
export class TextFileApproval {
  constructor(
    private readonly host: ApprovalSettingsHost,
    private readonly notices: ApprovalNotices,
  ) {}

  /** Asks once at startup, only when there is something to decide on. */
  start(): void {
    if (this.host.settings().verbex.search.textFiles.enabled !== undefined)
      return
    const { files, bytes } = this.found()
    if (!files) return
    this.notices.show(
      t('ui.indexApproval.textNotice', { p0: files, p1: megabytes(bytes) }),
      [
        [t('ui.indexApproval.review'), () => void this.review()],
        [t('ui.indexApproval.dontAsk'), () => void this.set(false)],
      ],
    )
  }

  /** Explains what adding these files means, then saves the answer. */
  async review(): Promise<void> {
    const destination = this.destination()
    const answer = await IndexApprovalModal.ask(
      this.host.app,
      textFilesRequest({
        ...this.found(),
        destination,
        semantic: this.host.settings().verbex.search.mode !== 'bm25',
      }),
    )
    // Settings open in a window of their own and can change behind a dialog.
    if (answer?.checked && this.destination().key !== destination.key)
      return this.review()
    if (answer?.button === 'start') await this.set(true, answer.checked)
    else if (answer?.button === 'never') await this.set(false)
  }

  async set(enabled: boolean, send = false): Promise<void> {
    const { key } = this.destination()
    await saveSearch(this.host, {
      textFiles: { enabled, ...(send ? { embedConsentTarget: key } : {}) },
    })
  }

  /** Files the index would take in, whatever is decided about them now. */
  found(): { files: number; bytes: number; tooLarge: number } {
    const settings = this.host.settings()
    const probe: VerbexSettings = {
      ...settings,
      verbex: {
        ...settings.verbex,
        search: { ...settings.verbex.search, textFiles: { enabled: true } },
      },
    }
    // Without its size, a file is judged by its path alone.
    const found = this.host.app.vault
      .getFiles()
      .filter(
        ({ path, extension }) =>
          isTextFilePath(path) && shouldIndexSource({ path, extension }, probe),
      )
    const files = found.filter((file) => file.stat.size <= TEXT_FILE_MAX_BYTES)
    return {
      files: files.length,
      bytes: byteCount(files),
      tooLarge: found.length - files.length,
    }
  }

  private destination() {
    const settings = this.host.settings()
    return embeddingDestination(settings, settings.embeddingModelId)
  }
}
