import type { App } from 'obsidian'

import { isAiPrivatePath } from '../../security/aiPrivatePaths'
import type { VerbexSettings } from '../../settings/schema/setting.types'
import {
  computeInputBudget,
  resolveContextWindow,
  resolveOutputBudget,
} from '../llm/contextWindow'
import { getChatModelClient } from '../llm/manager'
import { resolveChatModelId } from '../llm/modelSelection'
import { chatModelSupportsTools } from '../llm/toolSupport'

import { assessmentCall, draftOpinion } from './assessmentCall'
import { changed } from './evaluationInputs'
import type { Inspection, Job } from './evaluationJob'
import { initialDrafts, initializeTables } from './evaluationReview'
import { evaluationSource } from './evaluationSource'
import type { EvaluationStore } from './evaluationStore'
import { evidencePacket } from './evidencePacket'

export type Ports = {
  app: App
  store: EvaluationStore
  settings: () => VerbexSettings
  inspect: (path: string, signal: AbortSignal) => Promise<Inspection>
  writer: (
    jobId: string,
    signal: AbortSignal,
    valid: () => boolean,
  ) => ReturnType<typeof import('./evaluationWriter').connectWriter>
  progress: (job: Job) => void
  open: (job: Job) => void
}

export function checkInputs(app: App, job: Job) {
  const change = changed(app, job)
  if (!change) return true
  Object.assign(job, change)
  job.affectedRows = change.affected.map((i) => ({
    candidate: i + 1,
    rows: job.tables[i]?.criteria.map((c) => c.row) ?? [],
    opinion: !!job.rules.selections[i]?.anchor,
  }))
  job.state = 'input_changed'
  return false
}
export async function prepare(p: Ports, job: Job, signal: AbortSignal) {
  const { input } = job
  const paths = new Set(input.candidates.flatMap((c) => c.sources))
  if (input.criteria_source) paths.add(input.criteria_source)
  job.sources = []
  job.inspections = []
  for (const path of paths) {
    signal.throwIfAborted()
    if (!checkInputs(p.app, job)) return
    const result = await evaluationSource(p.app, path, { signal })
    signal.throwIfAborted()
    if ('projection' in result) {
      const { projection, unpaged: _, ...facts } = result
      await p.store.saveSource(job.id, job.sources.length, projection, signal)
      job.sources.push({ path, facts })
    } else
      job.sources.push({
        path,
        facts: {
          status: result.status,
          approvalNeeded: !!result.approvalNeeded?.length,
        },
      })
    p.progress(job)
  }
  for (const { path } of input.sheets) {
    signal.throwIfAborted()
    if (!checkInputs(p.app, job)) return
    const inspection = await p.inspect(path, signal)
    signal.throwIfAborted()
    job.inspections.push(inspection)
    p.progress(job)
  }
  if (!checkInputs(p.app, job)) return
  initializeTables(job)
  job.state = 'awaiting_prep'
}

function modelOptions(settings: VerbexSettings) {
  const { modelId } = resolveChatModelId({ settings })
  const { model } = getChatModelClient({ modelId, settings })
  if (!chatModelSupportsTools({ model, settings }))
    throw new Error('tools_unavailable')
  const output = resolveOutputBudget(
    model,
    settings.verbex.context.reservedOutputTokens,
  )
  return {
    settings,
    inputBudget: computeInputBudget(resolveContextWindow(model), output),
  }
}

export async function run(p: Ports, job: Job, signal: AbortSignal) {
  const start = Date.now(),
    base = job.elapsed
  const elapsed = () => base + Math.max(0, Date.now() - start)
  const budget = {
    beforeSend() {
      if (
        signal.aborted ||
        changed(p.app, job) ||
        job.calls >= job.rules.calls ||
        elapsed() >= job.rules.minutes * 60000
      )
        return false
      job.calls++
      return true
    },
  }
  const { criteria_source, guidance, candidates, sheets } = job.input
  const reference = criteria_source
    ? await p.store.projection(job, criteria_source)
    : []
  try {
    for (const [i, candidate] of candidates.entries()) {
      const { criteria } = job.tables[i]
      const result = job.results[i]
      const projections = []
      for (const path of candidate.sources) {
        signal.throwIfAborted()
        projections.push(...(await p.store.projection(job, path)))
      }
      for (let r = 0; r <= criteria.length; r++) {
        const opinion = r === criteria.length
        if (
          opinion
            ? !job.rules.selections[i].anchor || result.opinion
            : job.rules.human[i][r] || result.cells[r]
        )
          continue
        signal.throwIfAborted()
        if (!checkInputs(p.app, job)) return
        const turnId = [
          job.id,
          i,
          opinion ? 'opinion' : criteria[r].row,
          job.calls,
        ].join(':')
        const common = {
          ...modelOptions(p.settings()),
          supportsRequired: job.rules.toolChoice !== 'auto',
          onRequiredToolChoiceDropped: () => {
            job.rules.toolChoice = 'auto'
          },
          signal,
          budget,
          guidance,
          disclosure: { runId: job.id, turnId },
          sourcePaths: [sheets[i].path],
        }
        const label = criteria[r]?.label ?? ''
        const criteriaExcerpts = opinion
          ? []
          : evidencePacket(reference, common.inputBudget, label).excerpts.slice(
              0,
              2,
            )
        const packet = opinion
          ? undefined
          : evidencePacket(
              projections,
              common.inputBudget,
              label,
              criteriaExcerpts.map((e) => e.text),
              guidance,
            )
        const max = criteria[r]?.max
        if (packet && max === undefined) throw new Error('missing_max')
        const response =
          packet && max !== undefined
            ? await assessmentCall({
                ...common,
                criterion: {
                  label,
                  max,
                  group: criteria[r].group,
                },
                grades: job.rules.grades,
                criteriaExcerpts,
                packet,
              })
            : await draftOpinion({
                ...common,
                assessments: criteria.flatMap((c, index) => {
                  const cell = result.cells[index]
                  if (!cell || cell.sourcePaths.some(isAiPrivatePath)) return []
                  const { grade, strengths, weaknesses, sourcePaths } = cell
                  return [
                    {
                      label: c.label ?? '',
                      grade,
                      strengths,
                      weaknesses,
                      sourcePaths,
                    },
                  ]
                }),
              })
        signal.throwIfAborted()
        const { attempts, searches, ...cell } = response
        await p.store.ledger(
          job.id,
          {
            turnId,
            candidate: i,
            row: criteria[r]?.row,
            opinion,
            sourcePaths: cell.sourcePaths,
            calls: cell.calls,
            status: cell.status,
            reason: cell.reason,
            excerpts: packet?.excerpts.map((e) => e.source),
            criteria: criteriaExcerpts.map((e) => e.source),
            attempts,
            searches,
          },
          signal,
        )
        signal.throwIfAborted()
        if (!checkInputs(p.app, job)) return
        if (cell.status === 'blocked') {
          job.state = 'paused'
          job.reason = cell.reason
          return
        }
        if (opinion) result.opinion = cell
        else result.cells[r] = cell
        job.elapsed = elapsed()
        await p.store.save(job, signal)
        signal.throwIfAborted()
        p.progress(job)
      }
    }
    job.drafts = initialDrafts(job)
    job.state = 'awaiting_review'
  } finally {
    job.elapsed = elapsed()
  }
}
