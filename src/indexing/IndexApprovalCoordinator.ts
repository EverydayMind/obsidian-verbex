import { Notice } from 'obsidian'

import { listIndexableSources } from '../core/rag/documentSources/indexableSources'
import { isTextFilePath } from '../core/rag/documentSources/textFiles'
import { embeddingDestination } from '../core/rag/embeddingDestination'
import {
  FullRunPlan,
  MIN_FULL_RUN_FILES,
  isFullRun,
} from '../core/rag/fullIndexGate'
import { t } from '../i18n'
import type { IndexProgress } from '../types/queryProgress'
import { formatIndexProgressNotice, indexNoticeMs } from '../utils/indexNotice'

import { ApprovalNotices } from './approvalNotices'
import { IndexApprovalModal } from './IndexApprovalModal'
import { FullRunReason, fullRunRequest } from './indexApprovalText'
import {
  type ApprovalSettingsHost,
  TextFileApproval,
  byteCount,
  saveSearch,
} from './TextFileApproval'

type OnProgress = (progress: IndexProgress) => void

export type IndexApprovalHost = ApprovalSettingsHost & {
  /** Holds or releases automatic index runs. */
  hold(waiting: boolean): void
  refreshKeywordIndex(): Promise<void>
  /** Rebuilds from nothing, or with `resume` only what is missing or changed. */
  rebuild(
    modelId: string,
    onProgress: OnProgress,
    options: { resume: boolean },
  ): Promise<void>
  cancel(): Promise<void>
  isActive(): boolean
}

/**
 * Owns the user's answer about reading the whole vault: nothing starts such a
 * run before it was explained and allowed here.
 */
export class IndexApprovalCoordinator {
  private waiting: FullRunPlan | null = null
  /** Shown once for a waiting run, however often the engine asks. */
  private question: Notice | null = null
  /** The run in progress. Until it has `begun`, the index is untouched. */
  private active: { stopped: boolean; begun: boolean } | null = null
  private readonly notices = new ApprovalNotices()
  readonly textFiles: TextFileApproval

  constructor(private readonly host: IndexApprovalHost) {
    this.textFiles = new TextFileApproval(host, this.notices)
  }

  /** The engine asks before a run of its own removes or embeds anything. */
  allows(plan: FullRunPlan): boolean {
    const given = this.host.settings().verbex.search.fullIndex
    const state = given?.target === plan.target ? given.state : undefined
    if (state === 'approved') return true
    const small =
      state === 'stopped' ? plan.files < MIN_FULL_RUN_FILES : !isFullRun(plan)
    if (small) return true
    this.waiting = plan
    this.host.hold(true)
    if (plan.source === 'manual') void this.review()
    // The user knows about a run they stopped; the chat still offers it.
    else if (state !== 'stopped') this.notifyOnce(plan)
    return false
  }

  isWaiting(): boolean {
    return this.waiting !== null
  }

  /**
   * The next run is judged again, for example after a settings change. Returns
   * true when a stopped run still has to wait for the user.
   */
  reset(): boolean {
    this.waiting = null
    this.notices.hide(this.question)
    this.question = null
    return this.waitWhenStopped()
  }

  /** Explains the run that is waiting and starts it when allowed. */
  async review(): Promise<void> {
    const plan = this.waiting
    if (!plan || this.isBusy()) return
    const given = this.host.settings().verbex.search.fullIndex
    const stopped = given?.state === 'stopped' && given.target === plan.target
    const reason = plan.empty ? 'missing' : stopped ? 'stopped' : 'changed'
    const answer = await this.ask(reason, plan)
    if (answer === 'start') await this.runWithNotice(plan.modelId, true)
    else if (answer === 'keyword')
      await saveSearch(this.host, { mode: 'bm25', fullIndex: undefined })
  }

  /**
   * "Update index" rebuilds everything, so it is explained first as well. While
   * a run is waiting, it offers that one: it keeps what is already indexed.
   */
  async refreshEverything(): Promise<void> {
    if (this.isBusy()) return
    if (this.waiting) return this.review()
    const settings = this.host.settings()
    const keywordOnly = settings.verbex.search.mode === 'bm25'
    const modelId = settings.embeddingModelId
    const reason = keywordOnly ? 'keyword' : 'rebuild'
    if ((await this.ask(reason, this.wholeVault(modelId))) !== 'start') return
    await this.runWithNotice(keywordOnly ? null : modelId, false, true)
  }

  /** Returns false when the user decided against it. */
  async rebuildModel(
    modelId: string,
    onStart: () => void,
    onProgress: OnProgress,
  ): Promise<boolean> {
    if (this.isBusy()) return false
    const plan = this.wholeVault(modelId)
    if ((await this.ask('rebuild', plan)) !== 'start') return false
    if (this.isBusy()) return false
    onStart()
    await this.whileActive(() => this.run(modelId, false, onProgress))
    return true
  }

  async stop(): Promise<void> {
    if (!this.active) return
    this.active.stopped = true
    const given = this.host.settings().verbex.search.fullIndex
    if (given && this.active.begun)
      await saveSearch(this.host, { fullIndex: { ...given, state: 'stopped' } })
    await this.host.cancel()
  }

  /** After startup: finish an allowed run, or ask about files not decided on. */
  async start(): Promise<void> {
    if (this.waitWhenStopped()) this.host.hold(true)
    const settings = this.host.settings()
    const { fullIndex, mode } = settings.verbex.search
    if (
      mode !== 'bm25' &&
      fullIndex?.state === 'approved' &&
      fullIndex.target ===
        embeddingDestination(settings, settings.embeddingModelId).key
    )
      void this.runWithNotice(settings.embeddingModelId, true)
    this.textFiles.start()
  }

  dispose(): void {
    this.notices.dispose()
  }

  private async ask(
    reason: FullRunReason,
    plan: Pick<FullRunPlan, 'files' | 'bytes' | 'total' | 'modelId'>,
  ): Promise<string | undefined> {
    const settings = this.host.settings()
    const destination = embeddingDestination(settings, plan.modelId)
    const answer = await IndexApprovalModal.ask(
      this.host.app,
      fullRunRequest({
        reason,
        plan,
        destination,
        textFilesLeftOut:
          reason !== 'keyword' &&
          settings.verbex.search.textFiles.enabled === true &&
          !listIndexableSources(this.host.app, settings, true).some((file) =>
            isTextFilePath(file.path),
          ) &&
          this.textFiles.found().files > 0,
      }),
    )
    // Settings open in a window of their own and can change behind a dialog.
    const now = embeddingDestination(this.host.settings(), plan.modelId)
    if (answer?.button === 'start' && now.key !== destination.key)
      return this.ask(reason, plan)
    return answer?.button
  }

  private isBusy(): boolean {
    if (this.active) new Notice(t('ui.indexApproval.busy'))
    return this.active !== null
  }

  private async whileActive(work: () => Promise<void>): Promise<void> {
    this.active = { stopped: false, begun: false }
    try {
      await work()
    } finally {
      this.active = null
      if (this.waitWhenStopped()) this.host.hold(true)
    }
  }

  private async run(
    modelId: string,
    resume: boolean,
    onProgress: OnProgress,
  ): Promise<void> {
    const settings = this.host.settings()
    const { fullIndex: before } = settings.verbex.search
    const target = embeddingDestination(settings, modelId).key
    if (!this.active?.stopped)
      // Saved, so closing Obsidian halfway does not lose the answer.
      await saveSearch(this.host, { fullIndex: { target, state: 'approved' } })
    // The keyword index comes first, and a stop may have come during it.
    if (!this.active || this.active.stopped) {
      await saveSearch(this.host, { fullIndex: before })
      throw new Error('Stopped before the index was touched')
    }
    this.active.begun = true
    this.reset()
    this.host.hold(false)
    await this.host.rebuild(modelId, onProgress, { resume })
    await saveSearch(this.host, { fullIndex: undefined })
  }

  /** A stopped run waits in sight, also after a restart, to be taken up again. */
  private waitWhenStopped(): boolean {
    const settings = this.host.settings()
    const { fullIndex, mode } = settings.verbex.search
    const modelId = settings.embeddingModelId
    const { key: target } = embeddingDestination(settings, modelId)
    if (
      mode === 'bm25' ||
      fullIndex?.state !== 'stopped' ||
      fullIndex.target !== target
    )
      return false
    const vault = this.wholeVault(modelId)
    this.waiting = { ...vault, target, empty: false, source: 'automatic' }
    return true
  }

  private async runWithNotice(
    modelId: string | null,
    resume: boolean,
    keyword = false,
  ): Promise<void> {
    if (this.isBusy()) return
    let line: HTMLElement | undefined
    const notice = this.notices.show(
      t('notices.index.rebuilding'),
      modelId ? [[t('ui.indexApproval.stop'), () => void this.stop()]] : [],
      (element) => (line = element),
    )
    let failed = false
    let message = ''
    await this.whileActive(async () => {
      try {
        if (keyword) await this.host.refreshKeywordIndex()
        if (modelId)
          await this.run(modelId, resume, (progress) =>
            line?.setText(formatIndexProgressNotice(progress)),
          )
        message = t('notices.index.rebuilt')
      } catch (error) {
        failed = true
        if (this.active?.stopped)
          message = this.active.begun
            ? t('ui.indexApproval.stopped')
            : t('ui.indexApproval.stoppedEarly')
        else {
          console.error(error)
          message = `${t('notices.index.embeddingFailed')}\n${error instanceof Error ? error.message : String(error)}`
        }
      }
    })
    this.notices.hide(notice)
    if (this.host.isActive()) new Notice(message, indexNoticeMs(failed))
  }

  private wholeVault(modelId: string) {
    const files = listIndexableSources(
      this.host.app,
      this.host.settings(),
      this.host.settings().verbex.search.mode !== 'bm25',
    )
    return {
      modelId,
      files: files.length,
      total: files.length,
      bytes: byteCount(files),
    }
  }

  private notifyOnce(plan: FullRunPlan): void {
    if (this.question) return
    this.question = this.notices.show(
      t('ui.indexApproval.notice', { p0: plan.files }),
      [
        [t('ui.indexApproval.review'), () => void this.review()],
        [t('ui.indexApproval.later'), () => {}],
      ],
    )
  }
}
