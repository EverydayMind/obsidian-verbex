import type { EmbeddingDestination } from '../core/rag/embeddingDestination'
import type { FullRunPlan } from '../core/rag/fullIndexGate'
import { t } from '../i18n'

import type { IndexApprovalRequest } from './IndexApprovalModal'

export function megabytes(bytes: number): string {
  const size = bytes / (1024 * 1024)
  return size < 0.1 ? '0.1' : size.toFixed(size < 10 ? 1 : 0)
}

/** Why the whole vault would be read. */
export type FullRunReason =
  | 'missing'
  | 'changed'
  | 'stopped'
  | 'rebuild'
  | 'keyword'

export function fullRunRequest(input: {
  reason: FullRunReason
  plan: Pick<FullRunPlan, 'files' | 'bytes' | 'total' | 'modelId'>
  destination: EmbeddingDestination
  textFilesLeftOut: boolean
}): IndexApprovalRequest {
  const { reason, plan, destination } = input
  const automatic = reason !== 'rebuild' && reason !== 'keyword'
  const place =
    reason === 'keyword' || destination.local
      ? t('ui.indexApproval.placeLocal')
      : t('ui.indexApproval.placeRemote', { p0: destination.label })
  const time =
    reason === 'keyword'
      ? t('ui.indexApproval.timeKeyword')
      : destination.local
        ? t('ui.indexApproval.timeLocal')
        : t('ui.indexApproval.timeRemote')
  return {
    title:
      reason === 'missing'
        ? t('ui.indexApproval.titleBuild')
        : reason === 'stopped'
          ? t('ui.indexApproval.titleResume')
          : t('ui.indexApproval.titleRebuild'),
    intro: t(`ui.indexApproval.why.${reason}`, {
      p0: plan.files,
      p1: plan.total,
      p2: plan.modelId,
    }),
    rows: [
      [
        t('ui.indexApproval.scope'),
        (reason === 'stopped'
          ? t('ui.indexApproval.scopeLeft', { p0: plan.total })
          : t('ui.indexApproval.scopeText', {
              p0: plan.files,
              p1: megabytes(plan.bytes),
            })) +
          (input.textFilesLeftOut
            ? ` ${t('ui.indexApproval.textFilesLeftOut')}`
            : ''),
      ],
      [t('ui.indexApproval.place'), place],
      [t('ui.indexApproval.time'), time],
      [
        t('ui.indexApproval.meanwhile'),
        reason === 'keyword'
          ? t('ui.indexApproval.meanwhileKeyword')
          : t('ui.indexApproval.meanwhileText'),
      ],
      ...(reason === 'keyword'
        ? []
        : ([
            [
              t('ui.indexApproval.stopping'),
              t('ui.indexApproval.stoppingText'),
            ],
          ] as [string, string][])),
    ],
    buttons: [
      {
        id: 'start',
        label:
          reason === 'stopped'
            ? t('ui.indexApproval.resume')
            : t('ui.indexApproval.start'),
        cta: true,
      },
      ...(automatic
        ? [{ id: 'keyword', label: t('ui.indexApproval.keywordOnly') }]
        : []),
      { id: 'later', label: t('ui.indexApproval.later') },
    ],
  }
}

export function textFilesRequest(input: {
  files: number
  bytes: number
  tooLarge: number
  destination: EmbeddingDestination
  /** Semantic search is on, so an embedding model would read the files. */
  semantic: boolean
}): IndexApprovalRequest {
  const remote = input.semantic && !input.destination.local
  return {
    title: t('ui.indexApproval.textTitle'),
    intro: t('ui.indexApproval.textIntro', {
      p0: input.files,
      p1: megabytes(input.bytes),
    }),
    rows: [
      [t('ui.indexApproval.existing'), t('ui.indexApproval.existingText')],
      ...(input.tooLarge
        ? ([
            [
              t('ui.indexApproval.leftOut'),
              t('ui.indexApproval.leftOutText', { p0: input.tooLarge }),
            ],
          ] as [string, string][])
        : []),
      [
        t('ui.indexApproval.place'),
        remote
          ? t('ui.indexApproval.textPlaceRemote')
          : t('ui.indexApproval.textPlaceLocal'),
      ],
      [t('ui.indexApproval.undo'), t('ui.indexApproval.undoText')],
    ],
    ...(remote
      ? {
          checkbox: t('ui.indexApproval.textSend', {
            p0: input.destination.label,
          }),
        }
      : {}),
    buttons: [
      { id: 'start', label: t('ui.indexApproval.textStart'), cta: true },
      { id: 'never', label: t('ui.indexApproval.textNever') },
      { id: 'later', label: t('ui.indexApproval.later') },
    ],
  }
}
