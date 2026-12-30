import { App, Modal, Notice } from 'obsidian'

import {
  type RestorableRun,
  RollbackNotStarted,
} from '../../checkpoint/checkpointRuns'
import type { ChatManager } from '../../database/json/chat/ChatManager'
import { t } from '../../i18n'
import type { VerbexController } from '../../VerbexController'

import {
  checkpointPaths,
  checkpointSummary,
  noticeRollbackResult,
} from './checkpointRunLabels'

export class CheckpointRunsModal extends Modal {
  private generation = 0
  private restoring = false
  private closed = false

  constructor(
    app: App,
    private controller: VerbexController,
    private chats: ChatManager,
    private runId?: string,
  ) {
    super(app)
  }

  onOpen(): void {
    this.closed = false
    this.titleEl.setText(t('ui.checkpointRuns.title'))
    void this.load()
  }

  onClose(): void {
    this.closed = true
    this.generation++
    this.contentEl.empty()
  }

  private async title(runId: string): Promise<string> {
    try {
      const title = runId.startsWith('chat-')
        ? (await this.chats.findById(runId.slice(5)))?.title
        : await this.controller.runLifecycle.getRunTitle(runId)
      return title?.trim() ? title.trim() : runId
    } catch {
      return runId
    }
  }

  private async load(runId = this.runId): Promise<void> {
    const generation = ++this.generation
    this.contentEl.empty()
    this.contentEl.createEl('p', { text: t('ui.checkpointRuns.loading') })
    try {
      const runs = await this.readRuns(runId)
      const titles = await Promise.all(runs.map((run) => this.title(run.runId)))
      if (generation !== this.generation) return
      if (runId) {
        if (runs.length) this.confirm(runs[0], titles[0])
        else if (this.runId) {
          new Notice(t('ui.main.noCheckpointsToRestore'))
          this.close()
        } else {
          new Notice(t('ui.checkpointRuns.empty'))
          await this.load()
        }
        return
      }
      this.contentEl.empty()
      this.contentEl.createEl('p', {
        text: t('ui.checkpointRuns.description', { p0: 30 }),
      })
      if (!runs.length)
        this.contentEl.createEl('p', { text: t('ui.checkpointRuns.empty') })
      runs.forEach((run, index) => {
        const row = this.contentEl.createDiv()
        row.createEl('h3', { text: titles[index] })
        row.createEl('p', {
          text: new Date(run.lastChangedAt).toLocaleString(),
        })
        row.createEl('p', {
          text: checkpointSummary(run.checkpointCount, run.paths.length),
        })
        row.createEl('p', { text: checkpointPaths(run.paths) })
        row
          .createEl('button', { text: t('ui.checkpointRuns.restore') })
          .addEventListener('click', () => {
            if (this.busy()) return
            void this.load(run.runId)
          })
      })
    } catch (error) {
      if (generation !== this.generation) return
      this.contentEl.empty()
      this.contentEl.createEl('p', {
        text: t('ui.checkpointRuns.error', { p0: String(error) }),
      })
    }
  }

  private readRuns(runId?: string): Promise<RestorableRun[]> {
    const dispatcher = this.controller.runLifecycle.dispatcher
    if (!dispatcher) throw new Error('Checkpoint dispatcher is not ready')
    return dispatcher.listRestorableRuns(runId)
  }

  private busy(): boolean {
    if (!this.restoring && !this.controller.mutationWorkInProgress) return false
    new Notice(t('ui.checkpointRuns.busy'))
    return true
  }

  private confirm(run: RestorableRun, title: string): void {
    if (!run.checkpointCount) {
      new Notice(
        `${t('ui.main.noCheckpointsToRestore')}\n${t('ui.checkpointRuns.unreadable', { p0: run.unreadable ?? 0 })}`,
        0,
      )
      if (this.runId) this.close()
      else void this.load()
      return
    }
    this.contentEl.empty()
    this.contentEl.createEl('h3', { text: title })
    this.contentEl.createEl('p', { text: t('ui.checkpointRuns.confirm') })
    if (run.unreadable)
      this.contentEl.createEl('p', {
        text: t('ui.checkpointRuns.confirmUnreadable', { p0: run.unreadable }),
      })
    const list = this.contentEl.createEl('ul', {
      cls: 'verbex-checkpoint-paths',
    })
    for (const path of run.paths) list.createEl('li', { text: path })
    const buttons = this.contentEl.createDiv({ cls: 'modal-button-container' })
    buttons
      .createEl('button', {
        text: t('ui.checkpointRuns.restore'),
        cls: 'mod-warning',
      })
      .addEventListener('click', () => {
        if (!this.busy()) void this.restore(run)
      })
    buttons
      .createEl('button', { text: t('ui.checkpointRuns.cancel') })
      .addEventListener('click', () => {
        if (this.runId) this.close()
        else void this.load()
      })
  }

  private async restore(run: RestorableRun): Promise<void> {
    this.restoring = true
    this.contentEl.querySelectorAll('button').forEach((button) => {
      button.disabled = true
    })
    let started = true
    try {
      const result = await this.controller.rollbackRun(run.runId, undefined, {
        confirmed: true,
        confirmationKey: run.confirmationKey,
        // Closing the window before the first write still cancels.
        busy: () => this.closed || this.controller.mutationWorkInProgress,
      })
      if (result?.report) noticeRollbackResult(result.report)
    } catch (error) {
      started = !(error instanceof RollbackNotStarted)
      if (started)
        new Notice(t('ui.checkpointRuns.error', { p0: String(error) }), 0)
    } finally {
      this.restoring = false
      if (!started) this.busy()
      // The list is shown again as it is now, to be confirmed anew.
      if (!this.closed) {
        if (!started) await this.load(run.runId)
        else if (this.runId) this.close()
        else await this.load()
      }
    }
  }
}

export function openActiveRunRollback(
  app: App,
  controller: VerbexController,
  chats: ChatManager,
): void {
  const runId = controller.getSnapshot().activeRun?.id
  if (!runId) {
    new Notice(t('ui.main.noCheckpointsToRestore'))
    return
  }
  new CheckpointRunsModal(app, controller, chats, runId).open()
}
