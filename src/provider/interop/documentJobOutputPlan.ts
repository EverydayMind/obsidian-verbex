import type { DocumentJobStore } from '../../core/document-jobs/jobStore'
import type { ProductionKey } from '../../core/document-jobs/jobTypes'
import { clearPreviewFailure } from '../../core/document-jobs/previewFailure'
import type { PreviousProduction } from '../../core/document-jobs/productionReceipt'
import { type AgentToolOutcome, toolFailed } from '../../core/llm/toolOutcome'
import { t } from '../../i18n'
import { L } from '../../i18n/modelText'

import type { CommitCall } from './commitCall'
import type { CommitRuntime } from './commitPrepare'
import { type CommitPreparation, MAX_COMMIT_BYTES } from './commitProtocol'
import { documentJobFileHash } from './documentJobFileHash'
import {
  DocumentOutputBlocked,
  assertDerivedOutput,
  guardFact,
  observedDocumentJob as observed,
} from './documentJobProduceGuard'
import { guardDocumentOutput } from './documentOutputGuard'
import type { HostContext } from './editorActions'
import { HostCommitNotStarted } from './hostInternalCommitTypes'
import type { JsonObject } from './protocol'
import * as modelText from './residualJobText'

/** What a production may write at its output path, and the checks that hold it to that. */
export type DocumentOutputPlan = Pick<CommitCall, 'replaceOutput'> & {
  /** For the receipt: what became of the file that this job had written there. */
  previous?: PreviousProduction
  /** For the approval window. */
  notes: string[]
  /** Before a person is asked: the provider prepared this and nothing else. */
  acceptPreparation: (preparation: CommitPreparation) => void
  /** Right before the checkpoint: the output path still allows it. */
  recheck: () => Promise<void>
  /** Nothing was written although the path is taken: that fact, a free name and the reason. */
  settle: (outcome: AgentToolOutcome) => Promise<AgentToolOutcome>
}

/**
 * A new file, or in place of an existing one that this job wrote itself and that has not changed
 * since. Decided by the job's record of what it wrote and the bytes on disk; every other file at the
 * path is left alone. Returns an outcome when there is nothing to produce.
 */
export async function planDocumentOutput(input: {
  host: HostContext
  store: DocumentJobStore
  runtime: CommitRuntime
  conversationId: string
  sampleSha: string
  key: ProductionKey
}): Promise<DocumentOutputPlan | { answer: AgentToolOutcome }> {
  const { host, store, runtime, conversationId, key } = input
  const path = key.outputPath
  const guard = () =>
    guardDocumentOutput({
      app: host.app,
      checkpoints: runtime.checkpoints,
      vaultPath: host.vaultPath,
      locks: runtime.locks,
      providerBusy: host.busy.has('md-to-hwpx'),
      conversationId,
      path,
    })
  const readHash = async () =>
    (await host.app.vault.adapter.stat(path)) === null
      ? null
      : documentJobFileHash(host, path, MAX_COMMIT_BYTES)
  let state = await guard()
  if (state.state !== 'ready' && state.state !== 'output_exists')
    return { answer: observed(guardFact(state)) }
  const previous = await store.previousProduction(
    conversationId,
    input.sampleSha,
    key,
    readHash,
  )
  if (previous.state === 'same') {
    clearPreviewFailure(store, key.jobId)
    const fact = { duplicate: true, output: 'unchanged' }
    return { answer: observed({ ...previous.receipt, ...fact }) }
  }
  // The file was read after the first look at the path, so look again before relying on both.
  if (previous.state !== 'none') state = await guard()
  if (state.state !== 'ready' && state.state !== 'output_exists')
    return { answer: observed(guardFact(state)) }
  const before = (output: string): JsonObject =>
    previous.state === 'none'
      ? {}
      : { previousProduction: { sha256: previous.sha256, output } }
  const own = previous.state === 'own_output' ? previous : undefined
  if (state.state === 'output_exists') {
    const fact = guardFact(state)
    if (previous.state === 'output_changed')
      return { answer: observed({ ...fact, ...before('output_changed') }) }
    if (!own) return { answer: observed(fact) }
    if (state.unsettled) {
      const notReplaced = L({
        ko: '앞선 저장의 되돌리기 기록이 확정되지 않아 바꿔 쓰지 않았습니다.',
        en: 'Not replaced, because the restore point of the earlier save was never settled.',
      })
      return {
        answer: observed({ ...fact, ...before('unchanged'), notReplaced }),
      }
    }
  } else if (own || previous.state === 'output_changed')
    // It was there a moment ago.
    return {
      answer: toolFailed(modelText.outputChanged(), {
        terminal: false,
        retry: { allowed: true },
        mutationScope: 'none',
      }),
    }
  const otherDraft =
    own && own.draftPath !== key.draftPath ? own.draftPath : undefined
  return {
    ...(own ? { replaceOutput: { sha256: own.sha256 } } : {}),
    ...(previous.state === 'none'
      ? {}
      : {
          previous: {
            sha256: previous.sha256,
            output: own ? 'replaced' : 'output_missing',
            ...(otherDraft ? { draft_path: otherDraft } : {}),
          },
        }),
    notes: otherDraft
      ? [t('ui.CommitApprovalModal.earlierDraft', { p0: otherDraft })]
      : [],
    acceptPreparation: (preparation) =>
      assertDerivedOutput(preparation, path, own?.sha256 ?? null),
    recheck: async () => {
      const last = await guard()
      if (last.state === (own ? 'output_exists' : 'ready')) return
      if (last.state === 'ready')
        throw new HostCommitNotStarted('output_changed')
      throw new DocumentOutputBlocked(guardFact(last))
    },
    settle: async (outcome) => {
      if (outcome.status !== 'failed' || outcome.mutation !== 'none')
        return outcome
      const last = await guard()
      if (last.state !== 'output_exists') return outcome
      const now = own && (await readHash().catch(() => null))
      const { retry: _retry, ...rest } = outcome
      return {
        ...rest,
        status: 'succeeded',
        terminal: false,
        mutationScope: 'none',
        readFacts: { completeness: 'complete' },
        displayText: JSON.stringify({
          ...guardFact(last),
          ...(own
            ? {
                ...before(now === own.sha256 ? 'unchanged' : 'output_changed'),
                notReplaced: outcome.displayText,
              }
            : {}),
        }),
      }
    },
  }
}
