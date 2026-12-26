import { compactProductionFacts } from '../../core/document-jobs/compactProductionFacts'
import type {
  ProductionKey,
  ReadyData,
} from '../../core/document-jobs/jobTypes'
import type { AgentToolOutcome } from '../../core/llm/toolOutcome'

import { decompositionReceiptFacts } from './decompositionResultFacts'
import type { ConvertedPreview } from './documentJobPreviewSchema'
import type { JsonObject } from './protocol'

/** What later turns of the conversation are told about a document that a format job made. */
export function documentJobTurnReceipt(
  {
    data,
    key,
    preview,
  }: { data: ReadyData; key: ProductionKey; preview: ConvertedPreview },
  receipt: JsonObject,
  sha256: string,
  fingerprint: string,
): NonNullable<AgentToolOutcome['documentJobReceipt']> {
  const { verification } = receipt
  return {
    jobId: key.jobId,
    draftPath: key.draftPath,
    outputPath: key.outputPath,
    sha256,
    verification:
      verification &&
      typeof verification === 'object' &&
      !Array.isArray(verification) &&
      verification.state === 'complete'
        ? 'complete'
        : 'unavailable',
    previewMismatch: receipt.previewMismatch === true,
    ...compactProductionFacts(data, preview, fingerprint),
    ...decompositionReceiptFacts(data),
  }
}
