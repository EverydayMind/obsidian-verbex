import type { DocumentJobStore } from '../../core/document-jobs/jobStore'
import type {
  FormatJob,
  ProductionKey,
} from '../../core/document-jobs/jobTypes'
import type { AgentToolOutcome } from '../../core/llm/toolOutcome'
import type { ProviderExecutionContext } from '../providerTurnTypes'

import { currentTemplateIdentity } from './decompositionContractInput'
import { documentJobApprovalFacts } from './documentJobApprovalFacts'
import { blockJobDialect, inspectTemplateDialect } from './documentJobDialect'
import { documentJobFileHash } from './documentJobFileHash'
import { planDocumentOutput } from './documentJobOutputPlan'
import {
  documentJobCommitFailure,
  runBeforeDocumentJobCheckpoint,
} from './documentJobProduceFailure'
import { observedDocumentJob as observed } from './documentJobProduceGuard'
import { finalizeDocumentProduction } from './documentJobProduceReceipt'
import { templateProductionPreview } from './documentJobProductionPreview'
import { assessDocumentJobReadiness } from './documentJobReadiness'
import { readBoundTemplateDraft } from './draftTemplateBinding'
import type { HostContext } from './editorActions'
import { withHostInternalCommit } from './hostInternalCommit'
import { HostCommitNotStarted } from './hostInternalCommitTypes'
import type { NativeHostOptions } from './hostOptions'

export async function produceTemplateJob(input: {
  host: HostContext
  options: NativeHostOptions
  store: DocumentJobStore
  job: FormatJob
  request: { job_id: string; draft_path: string; output_path: string }
  context: ProviderExecutionContext & {
    conversationId: string
    runId: string
    turnId: string
  }
}): Promise<AgentToolOutcome> {
  const { host, options, store, job, request, context } = input
  if (job.status.state !== 'ready' || !job.status.data.template)
    throw new Error('Template job is not ready.')
  const data = structuredClone(job.status.data),
    template = job.status.data.template
  const draft = await readBoundTemplateDraft(host, request, job)
  if ('fact' in draft) return observed(draft.fact)
  const { pair, problem } = await inspectTemplateDialect(
    host,
    template,
    draft.bytes,
    context.signal,
  )
  if (problem) return observed(blockJobDialect(store, job, problem))
  data.template = { ...template, ...currentTemplateIdentity(pair) }
  // The job survives template edits; this invocation is bound to current bytes.
  const key: ProductionKey = {
    jobId: job.id,
    draftPath: request.draft_path,
    draftSha256: draft.sha256,
    templateSha256: pair.sha256,
    outputPath: request.output_path,
  }
  const runtime = options.commitRuntime
  if (!runtime)
    return observed({
      state: 'exporter_commit_not_ready',
      cause: 'commit_disabled',
    })
  const output = await planDocumentOutput({
    host,
    store,
    runtime,
    conversationId: context.conversationId,
    sampleSha: job.sampleSha256,
    key,
  })
  if ('answer' in output) return output.answer
  await host.refresh(context.signal)
  const readiness = assessDocumentJobReadiness(host, options, {
    descriptorDigest: data.descriptorDigest,
    policyRevision: data.policyRevision,
  })
  if (readiness.state !== 'ready')
    return observed({
      state: 'exporter_commit_not_ready',
      cause:
        readiness.state === 'unavailable'
          ? 'provider_unavailable'
          : readiness.cause,
    })
  const result = await templateProductionPreview({
    host,
    store,
    job,
    request,
    draftSha: draft.sha256,
    source: 'template',
    sourcePath: template.path,
    sourceSha: pair.sha256,
    signal: context.signal,
  })
  if ('fact' in result) return observed(result.fact)
  const { preview } = result
  if (!preview.converts)
    return observed({ state: 'conversion_failed', failure: preview.failure })
  const beforeCheckpoint = async () => {
    if (
      (await documentJobFileHash(host, template.path)) !== pair.sha256 ||
      (await documentJobFileHash(host, request.draft_path)) !== draft.sha256
    )
      throw new HostCommitNotStarted('input_changed')
    await output.recheck()
  }
  try {
    const outcome = await withHostInternalCommit(
      host,
      options,
      {
        providerId: 'md-to-hwpx',
        toolName: 'export_note',
        args: {
          path: request.draft_path,
          expected_note_sha256: draft.sha256,
          expected_template_sha256: pair.sha256,
          outputPath: request.output_path,
        },
        expectedDigest: data.descriptorDigest,
        expectedPolicyRevision: data.policyRevision,
        context,
        replaceOutput: output.replaceOutput,
        acceptPreparation: output.acceptPreparation,
        approvalFacts: (preparation) => [
          ...output.notes,
          ...documentJobApprovalFacts(data, draft.bytes, preview, preparation),
        ],
        beforeCheckpoint: () =>
          runBeforeDocumentJobCheckpoint(beforeCheckpoint),
      },
      (facts) =>
        finalizeDocumentProduction({
          host,
          store,
          facts,
          data,
          key,
          sampleSha: job.sampleSha256,
          preview,
          draftMarkdown: new TextDecoder().decode(draft.bytes),
          context,
          previous: output.previous,
        }),
    )
    return await output.settle(outcome)
  } catch (error) {
    return documentJobCommitFailure(error)
  }
}
