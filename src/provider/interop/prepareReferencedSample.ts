import { isDecompositionMarkdown } from '../../context/documentJobReferences'
import {
  type HostPrepareResult,
  hostInitiatedPrepare,
} from '../../core/document-jobs/hostInitiatedPrepare'
import { hostPrepareFailure } from '../../core/document-jobs/hostPrepareFailure'
import type { FormatJob } from '../../core/document-jobs/jobTypes'

import { documentJobFileHash } from './documentJobFileHash'
import type { DocumentJobPrepare } from './documentJobPrepare'
import type { DocumentJobTurnPolicy } from './documentJobTurnPolicy'
import type { HostContext } from './editorActions'

/**
 * Prepares the one sample this turn refers to, or returns the job that already
 * covers it. The person is asked about the body format only when the request
 * itself asks for a document in that format.
 */
export async function prepareReferencedSample(
  service: DocumentJobPrepare,
  context: HostContext,
  policy: DocumentJobTurnPolicy,
  jobs: readonly FormatJob[],
  input: {
    conversationId: string
    signal?: AbortSignal
    onStart?: () => void
  },
): Promise<HostPrepareResult> {
  const { conversationId, signal } = input
  const askHuman = policy.intended
  const paths =
    typeof policy.referencedHwp === 'object' ? [policy.referencedHwp.path] : []
  const result = await hostInitiatedPrepare({
    autoPrepare: policy.autoPrepare,
    baseFontPt: service.currentBaseFontPt(),
    referenceSource: policy.referenceSource,
    conversationId,
    paths,
    decompositionPaths: paths.filter((path) =>
      isDecompositionMarkdown(context.app, path),
    ),
    jobs,
    hash: (path) => documentJobFileHash(context, context.vaultPath(path)),
    prepare: (sample_path) =>
      service.prepare({ sample_path }, conversationId, signal, { askHuman }),
    signal,
    onStart: input.onStart,
  })
  const existing = result.existingJob
  if (!askHuman || result.execution !== 'reused' || !existing) return result
  try {
    const existingJob = await service.askUnasked(existing, signal)
    return { ...result, existingJob }
  } catch (error) {
    signal?.throwIfAborted()
    return hostPrepareFailure(
      result.active,
      existing.samplePath,
      error,
      'executed',
    )
  }
}
