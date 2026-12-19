import { ItemView, type WorkspaceLeaf } from 'obsidian'
import React from 'react'
import type { Root } from 'react-dom/client'

import { PaneErrorBoundary } from '../components/common/PaneErrorBoundary'
import { NOTE_RESULT_VIEW_TYPE } from '../constants'
import { t } from '../i18n'
import { createPluginRoot } from '../utils/react/pluginReactRoots'

import { NotePickerModal } from './NotePickerModal'
import {
  type ResultChanges,
  currentResultJob,
  watchNoteResult,
} from './noteResultChanges'
import {
  type NoteResultJob,
  calculateNoteResult,
  restoreNoteResult,
} from './noteResultJobs'
import { NoteResultPanel, type ResultActivity } from './NoteResultPanel'

export class NoteResultView extends ItemView {
  private root?: Root
  private job?: NoteResultJob
  private requestId = -1
  private generation = 0
  private activity: ResultActivity = { state: 'ready' }
  private controller?: AbortController
  private unsubscribe?: () => void
  private changes: ResultChanges = new Map()
  private changed = 0

  constructor(leaf: WorkspaceLeaf) {
    super(leaf)
  }
  getViewType() {
    return NOTE_RESULT_VIEW_TYPE
  }
  getDisplayText() {
    return t('ui.noteResult.view')
  }
  getIcon() {
    return 'list-checks'
  }
  getState() {
    return this.job ?? {}
  }

  async setState(state: unknown) {
    this.clearRun()
    this.job = restoreNoteResult(state)
    this.activity = { state: 'ready' }
    this.renderPanel()
  }

  async onOpen() {
    this.containerEl.addClass('verbex-note-result-view')
    this.root = createPluginRoot(this.contentEl)
    this.renderPanel()
  }

  async onClose() {
    this.clearRun()
    this.root?.unmount()
    this.root = undefined
  }

  start(job: NoteResultJob, requestId: number) {
    if (requestId < this.requestId) return
    this.requestId = requestId
    this.runJob(job)
  }

  private cancel() {
    this.generation++
    this.controller?.abort()
    this.controller = undefined
  }

  private clearRun() {
    this.cancel()
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.changes = new Map()
    this.changed = 0
  }

  private runJob(job: NoteResultJob) {
    this.clearRun()
    this.job = job
    const generation = this.generation
    this.unsubscribe = watchNoteResult(this.app, job, (changes, count) => {
      this.changes = changes
      this.changed = count
      this.renderPanel()
    })
    const controller = new AbortController()
    this.controller = controller
    this.activity = { state: 'running' }
    this.app.workspace.requestSaveLayout()
    this.renderPanel()
    window.setTimeout(() => {
      void this.calculate(job, generation, controller.signal)
    }, 0)
  }

  private async calculate(
    job: NoteResultJob,
    generation: number,
    signal: AbortSignal,
  ) {
    if (signal.aborted) return
    const start = performance.now()
    let nextProgress = 0
    try {
      const result = await calculateNoteResult(this.app, job, {
        signal,
        onProgress: (done, total) => {
          if (generation !== this.generation) return
          const now = performance.now()
          if (now < nextProgress && done !== total) return
          nextProgress = now + 50
          this.activity = { state: 'running', progress: { done, total } }
          this.renderPanel()
        },
      })
      if (generation !== this.generation) return
      this.activity = {
        state: 'done',
        result,
        elapsed: performance.now() - start,
      }
    } catch {
      if (generation !== this.generation) return
      this.activity = { state: 'unavailable' }
    }
    this.controller = undefined
    this.renderPanel()
  }

  // A changed scope, status or outline type is a request for that result, so
  // it runs at once; grouping and search only change what is shown.
  private updateJob(job: NoteResultJob, presentationOnly?: boolean) {
    if (!presentationOnly) {
      this.runJob(currentResultJob(job, this.changes))
      return
    }
    this.job = job
    this.app.workspace.requestSaveLayout()
    this.renderPanel()
  }

  private pickSecond() {
    if (this.job?.job !== 'compare') return
    const job = currentResultJob(this.job, this.changes)
    if (job.job !== 'compare') return
    const generation = this.generation
    new NotePickerModal(this.app, job.a, (file) => {
      if (generation === this.generation) this.runJob({ ...job, b: file.path })
    }).open()
  }

  private renderPanel() {
    this.root?.render(
      <PaneErrorBoundary>
        <NoteResultPanel
          key={this.generation}
          job={this.job}
          activity={this.activity}
          navigation={{ app: this.app, getChanges: () => this.changes }}
          changed={this.changed}
          execute={(job) => this.runJob(currentResultJob(job, this.changes))}
          update={(job, presentationOnly) =>
            this.updateJob(job, presentationOnly)
          }
          stop={() => {
            this.cancel()
            this.activity = { state: 'stopped' }
            this.renderPanel()
          }}
          pick={() => this.pickSecond()}
        />
      </PaneErrorBoundary>,
    )
  }
}
