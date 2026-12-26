import { draftStructure } from '../../core/document-jobs/decompose/draftStructure'
import type { DocumentJobStore } from '../../core/document-jobs/jobStore'
import type {
  ProductionKey,
  ReadyData,
} from '../../core/document-jobs/jobTypes'
import { clearPreviewFailure } from '../../core/document-jobs/previewFailure'
import {
  type PreviousProduction,
  productionReceipt,
} from '../../core/document-jobs/productionReceipt'
import type { AgentToolOutcome } from '../../core/llm/toolOutcome'

import { producedPartsFact } from './documentJobPartsFact'
import type { ConvertedPreview } from './documentJobPreviewSchema'
import { documentJobTurnReceipt } from './documentJobTurnReceipt'
import type { HostContext } from './editorActions'
import type { InternalCommitFacts } from './hostInternalCommitTypes'
import * as modelText from './residualJobText'
import { verifyProductionRoles } from './verifyProductionRoles'

type Converted = ConvertedPreview

/** Never erase a confirmed mutation if verification or memory bookkeeping fails. */
export async function finalizeDocumentProduction(input: {
  host: HostContext
  store: DocumentJobStore
  facts: InternalCommitFacts
  data: ReadyData
  key: ProductionKey
  sampleSha: string
  preview: Converted
  previous?: PreviousProduction
  draftMarkdown?: string
  context: {
    conversationId: string
    runId: string
    turnId: string
    signal?: AbortSignal
  }
}): Promise<AgentToolOutcome> {
  const { facts, key, context } = input
  const outcome = facts.outcome
  if (
    outcome.status !== 'succeeded' ||
    outcome.mutation !== 'applied' ||
    outcome.commit?.state !== 'written'
  )
    return outcome
  const file = facts.preparation?.writeSet.find(
    (entry) =>
      entry.kind === 'file' &&
      entry.role === 'primary' &&
      entry.path === key.outputPath,
  )
  const fingerprint = facts.preparation?.report.conversionFingerprint
  if (
    !file ||
    file.kind !== 'file' ||
    typeof fingerprint !== 'string' ||
    !/^[a-f0-9]{64}$/.test(fingerprint) ||
    !outcome.commit.entries.some(
      (entry) =>
        entry.path === key.outputPath &&
        // A replacement can come out the same as the file it replaces.
        ['written', 'unchanged'].includes(entry.state),
    )
  )
    return {
      ...outcome,
      status: 'paused',
      terminal: true,
      retry: { allowed: false },
      displayText: modelText.productionReceiptUnverified(),
    }
  const verification = await verifyProductionRoles({
    host: input.host,
    data: input.data,
    facts,
    path: key.outputPath,
    runId: context.runId,
    turnId: context.turnId,
    signal: context.signal,
  })
  const receiptWith = (verified: typeof verification) =>
    productionReceipt({
      data: input.data,
      outputPath: key.outputPath,
      sha256: file.sha256Expected,
      preview: input.preview,
      commitFingerprint: fingerprint,
      verification: verified,
      previous: input.previous,
    })
  let receipt
  try {
    receipt = receiptWith(verification)
  } catch {
    receipt = receiptWith({
      verification: {
        state: 'unavailable',
        reason: 'verification_unavailable',
      },
    })
  }
  Object.assign(
    receipt,
    draftStructure(
      input.draftMarkdown ?? '',
      input.data.draftContract,
      input.data.rolePrefixes,
      input.data.roleMarks,
    ),
  )
  try {
    input.store.recordProduced(
      context.conversationId,
      input.sampleSha,
      key,
      file.sha256Expected,
      receipt,
    )
    clearPreviewFailure(input.store, key.jobId)
  } catch {
    /* An expired job must not erase a confirmed write. */
  }
  const { host, data, draftMarkdown } = input
  const parts = await producedPartsFact(host, data, draftMarkdown)
  return {
    ...outcome,
    displayText: JSON.stringify(receipt) + (parts && `\n${parts}`),
    documentJobReceipt: documentJobTurnReceipt(
      input,
      receipt,
      file.sha256Expected,
      fingerprint,
    ),
  }
}
