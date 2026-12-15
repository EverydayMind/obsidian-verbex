import { type Modal, Notice, type Plugin } from 'obsidian'

import type { NativeProviderHost } from '../../provider/interop/NativeProviderHost'
import type { VerbexSettings } from '../../settings/schema/setting.types'

import { ui } from './evaluationControls'
import { EvaluationCoordinator } from './EvaluationCoordinator'
import { facts } from './evaluationJob'
import { EvaluationPrepModal } from './EvaluationPrepModal'
import { inspectSheet } from './evaluationProviderPort'
import { EvaluationReviewModal } from './EvaluationReviewModal'
import { EvaluationStore } from './evaluationStore'
import { evaluations } from './evaluationTools'
import { connectWriter, writerStatus } from './evaluationWriter'

export function installEvaluation(
  plugin: Pick<Plugin, 'app' | 'addCommand' | 'register'> & {
    settings: VerbexSettings
    nativeProviderHost: NativeProviderHost
  },
) {
  const { app, nativeProviderHost: host } = plugin
  let notice: Notice | undefined, modal: Modal | undefined
  const coordinator: EvaluationCoordinator = new EvaluationCoordinator({
    app,
    store: new EvaluationStore(app.vault.adapter),
    settings: () => plugin.settings,
    writer: (id, signal, valid) => connectWriter(host, id, signal, valid),
    inspect: async (path, signal) => {
      await host.refresh(signal)
      return inspectSheet(host, path, signal, writerStatus(host).providerId)
    },
    progress(job) {
      const f = facts(job)
      const live = job.state === 'running' || job.state === 'preparing'
      const count =
        job.state === 'preparing'
          ? [
              job.sources.length + job.inspections.length,
              job.stamps.length,
            ].join('/')
          : [f.completed, f.total].join('/')
      const message = [
        ui(job.state),
        count,
        job.reason && ui(job.reason),
        job.records
          ?.map((r) =>
            [
              r.path,
              ui(r.reason ?? r.state),
              r.readback?.opinion === 'outside_window'
                ? ui('outside_window')
                : '',
              ...(r.binding?.manual.map((m) =>
                [ui('manualCells'), m.row, m.label, m.score].join(' '),
              ) ?? []),
            ]
              .filter(Boolean)
              .join(' · '),
          )
          .join(' / '),
        job.affectedRows
          ?.map(({ candidate, rows, opinion }) =>
            [
              job.input.candidates[candidate - 1].name,
              rows.join(', '),
              ...(opinion ? [ui('opinion')] : []),
            ].join(' · '),
          )
          .join(' / '),
      ]
        .filter(Boolean)
        .join(' · ')
      if (live) {
        if (notice) notice.setMessage(message)
        else notice = new Notice(message, 0)
      } else {
        notice?.hide()
        notice = undefined
        if (modal?.containerEl.isConnected) modal.close()
        modal = undefined
        new Notice(message)
      }
    },
    open(job) {
      if (modal?.containerEl.isConnected) return
      modal =
        job.state === 'awaiting_prep'
          ? new EvaluationPrepModal(app, job, (rules) =>
              coordinator.approve(job.id, rules),
            )
          : new EvaluationReviewModal(app, job, (drafts, confirm) =>
              coordinator.review(job.id, drafts, confirm),
            )
      modal.open()
    },
  })
  evaluations.set(host, coordinator)
  plugin.addCommand({
    id: 'evaluation-review',
    name: ui('reopen'),
    callback: () => coordinator.reopen(),
  })
  plugin.register(() => {
    coordinator.dispose()
    modal?.close()
    notice?.hide()
    evaluations.delete(host)
  })
}
export function stopEvaluation(host: NativeProviderHost) {
  evaluations.get(host)?.dispose()
}
