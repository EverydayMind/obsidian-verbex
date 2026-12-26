import { skipDecompositionSave } from '../../core/document-jobs/decompose/skippedSave'
import type { DocumentJobStore } from '../../core/document-jobs/jobStore'
import { type AgentToolOutcome, toolFailed } from '../../core/llm/toolOutcome'
import { stringifyUnknown } from '../../utils/stringifyUnknown'
import { validators as compiled } from '../../validation/validators'

import { copyJson } from './descriptorReader'
import { documentJobApprovalFacts } from './documentJobApprovalFacts'
import { blockJobDialect, draftDialectProblem } from './documentJobDialect'
import { readProduceDraft } from './documentJobDraftInput'
import { documentJobFileHash } from './documentJobFileHash'
import { planDocumentOutput } from './documentJobOutputPlan'
import {
  documentJobCommitFailure,
  runBeforeDocumentJobCheckpoint,
} from './documentJobProduceFailure'
import { observedDocumentJob as observed } from './documentJobProduceGuard'
import { finalizeDocumentProduction } from './documentJobProduceReceipt'
import { sampleProductionPreview } from './documentJobProductionPreview'
import { assessDocumentJobReadiness } from './documentJobReadiness'
import { jobStatusResult } from './documentJobStatus'
import { outputPathKey } from './documentOutputPath'
import type { HostContext } from './editorActions'
import { withHostInternalCommit } from './hostInternalCommit'
import { HostCommitNotStarted } from './hostInternalCommitTypes'
import type { NativeHostOptions } from './hostOptions'
import { produceTemplateJob } from './produceTemplateJob'
import * as modelText from './residualJobText'
import { sampleProductionInput } from './sampleProductionInput'

type Request = { job_id: string; draft_path: string; output_path: string }
type Context = Parameters<typeof produceTemplateJob>[0]['context']
const validate = compiled.produce

export class DocumentJobProduce {
  private readonly active = new Set<string>()
  constructor(
    private readonly host: HostContext,
    private readonly options: NativeHostOptions,
    private readonly store: DocumentJobStore,
  ) {}

  async produce(raw: unknown, context: Context): Promise<AgentToolOutcome> {
    const safe = copyJson(raw, {
      maxDepth: 6,
      maxNodes: 100,
      maxBytes: 32 * 1024,
    })
    if (
      !validate(safe) ||
      !context.conversationId ||
      !context.runId ||
      !context.turnId
    )
      throw new Error('Invalid production request or identity.')
    const request = safe as unknown as Request
    const draft = this.host.vaultPath(request.draft_path),
      output = this.host.vaultPath(request.output_path)
    if (
      draft !== request.draft_path ||
      output !== request.output_path ||
      !/\.md$/i.test(draft) ||
      !/\.hwpx$/i.test(output) ||
      outputPathKey(draft) === outputPathKey(output)
    )
      throw new Error(
        'Canonical Markdown draft and new HWPX output paths required.',
      )
    const lock = outputPathKey(output)
    if (this.active.has(lock))
      return observed({ state: 'save_in_progress', path: output })
    this.active.add(lock)
    try {
      return await this.run(request, context)
    } finally {
      this.active.delete(lock)
    }
  }
  private async run(
    request: Request,
    context: Context,
  ): Promise<AgentToolOutcome> {
    const { conversationId, signal } = context
    const samplePath = this.store.sourcePath(request.job_id, conversationId)
    const sampleSha = await documentJobFileHash(this.host, samplePath)
    const job = this.store.getJob(request.job_id, conversationId, sampleSha)
    if (
      job.status.state === 'awaiting_choice' ||
      job.status.state === 'blocked'
    )
      return observed(jobStatusResult(job, this.host))
    if (job.status.state !== 'ready')
      return toolFailed(modelText.formatJobNotReady(), {
        terminal: false,
        retry: { allowed: true },
        mutationScope: 'none',
      })
    if (job.kind === 'template')
      return produceTemplateJob({
        host: this.host,
        options: this.options,
        store: this.store,
        job,
        request,
        context,
      })
    skipDecompositionSave(this.store, job)
    const draft = await readProduceDraft(this.host, request, job)
    if ('fact' in draft) return observed(draft.fact)
    const data = job.status.data,
      draftSha = draft.sha256
    const problem = draftDialectProblem(draft.bytes, data.bundle.dialect)
    if (problem) return observed(blockJobDialect(this.store, job, problem))
    const { derivationSha, bundle, key } = sampleProductionInput(
      job,
      request,
      draftSha,
    )
    const runtime = this.options.commitRuntime
    if (!runtime)
      return observed({
        state: 'exporter_commit_not_ready',
        cause: 'commit_disabled',
      })
    const output = await planDocumentOutput({
      host: this.host,
      store: this.store,
      runtime,
      conversationId,
      sampleSha,
      key,
    })
    if ('answer' in output) return output.answer
    await this.host.refresh(signal)
    const readiness = assessDocumentJobReadiness(this.host, this.options, {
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
    const result = await sampleProductionPreview(
      {
        host: this.host,
        store: this.store,
        job,
        request,
        draftSha,
        source: 'sample',
        sourcePath: samplePath,
        sourceSha: stringifyUnknown(bundle.expected_sample_sha256),
        signal,
      },
      bundle,
      derivationSha,
    )
    if ('fact' in result) return observed(result.fact)
    const { preview } = result
    if (!preview.derivable)
      return observed({
        state: 'conversion_failed',
        failure: {
          code: 'derivation_rejected',
          message: modelText.derivationRejected(),
        },
      })
    if (!('converts' in preview))
      throw new Error('Preview did not include conversion facts.')
    if (!preview.converts)
      return observed({
        state: 'conversion_failed',
        failure: {
          code: [...preview.failure.code].slice(0, 128).join(''),
          message: preview.failure.message,
        },
      })
    const beforeCheckpoint = async () => {
      if (
        (await documentJobFileHash(this.host, samplePath)) !== sampleSha ||
        (await documentJobFileHash(this.host, request.draft_path)) !== draftSha
      )
        throw new HostCommitNotStarted('input_changed')
      await output.recheck()
    }
    try {
      const outcome = await withHostInternalCommit(
        this.host,
        this.options,
        {
          providerId: 'md-to-hwpx',
          toolName: 'export_note',
          args: {
            path: request.draft_path,
            expected_note_sha256: draftSha,
            derive_from: bundle,
            outputPath: request.output_path,
          },
          expectedDigest: data.descriptorDigest,
          expectedPolicyRevision: data.policyRevision,
          context,
          replaceOutput: output.replaceOutput,
          acceptPreparation: output.acceptPreparation,
          approvalFacts: (preparation) => [
            ...output.notes,
            ...documentJobApprovalFacts(
              data,
              draft.bytes,
              preview,
              preparation,
            ),
          ],
          beforeCheckpoint: () =>
            runBeforeDocumentJobCheckpoint(beforeCheckpoint),
        },
        async (facts) =>
          finalizeDocumentProduction({
            host: this.host,
            store: this.store,
            facts,
            data,
            key,
            sampleSha,
            preview,
            draftMarkdown: new TextDecoder().decode(draft.bytes),
            previous: output.previous,
            context,
          }),
      )
      return await output.settle(outcome)
    } catch (error) {
      return documentJobCommitFailure(error)
    }
  }
}
