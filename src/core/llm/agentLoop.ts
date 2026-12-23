import {
  appliedMutationFact,
  mutationFact,
} from '../../context/repeatedToolCalls'
import { L } from '../../i18n/modelText'
import type { AnswerCheckAttempt } from '../../provider/interop/hostCapabilities/answerCheckCall'
import { RequestMessage } from '../../types/llm/request'
import { ResponseUsage, ToolCall } from '../../types/llm/response'
import { ToolCallRequest } from '../../types/tool-call.types'
import type { ExecutionExecutor } from '../batch/contextPacker'
import type { CoverageLedger } from '../routing/coverage'
import { TOOL_REGISTRY } from '../tools/toolDefinitions'

import {
  INVALID_NO_TOOL_RESPONSE_MESSAGE,
  ITERATION_BUDGET_MESSAGE,
  NO_TOOL_EXECUTION_CLAIM_CORRECTION,
  VERIFICATION_FAILED_MESSAGE,
} from './agentLoopCompletionMessages'
import {
  claimsMutationSuccess,
  emptyEvidenceProgress,
  evidenceLedger,
  findSingleMentionedToolName,
  looksLikeNoToolExecutionClaim,
  mutationTargetKey,
  normalizeEvidencePath,
  recordEvidenceProgress,
  reportsMutationFailure,
} from './agentLoopEvidence'
import {
  REQUIRED_ANY_TOOL_CALL_NOTICE,
  REQUIRED_TOOL_CALL_NOTICE,
} from './agentLoopNotices'
import {
  assistantProtocolMessage,
  beginAgentTranscript,
  incompleteAgentResult,
  mergeDirectedArguments,
  recordUnexecutedCalls,
  seedChatStepResult,
} from './agentProtocol'
import type { AnswerSyntaxAudit } from './answerSyntaxCheck'
import { ChatStepResult } from './chatStep'
import type {
  CoverageFinalNoticeAudit,
  CoverageFinalNoticeRoute,
} from './coverageFinalNotice'
import { invalidDirectiveResponse } from './directiveResponse'
import { executePreparedCalls } from './executeValidatedCalls'
import { createFinalAnswerSession } from './finalAnswerSession'
import { invalidToolArguments } from './invalidToolArguments'
import {
  type MutationLogEntry,
  laterAppliedMutationCount,
  missingToolExecutionResult,
  mutationCallTarget,
  mutationFailureCorrectionNotice,
  mutationResultStatus,
  unreportedMutationFailureFacts,
} from './mutationFailureFacts'
import { createNotAppliedTracker } from './notAppliedCalls'
import {
  publicToolCall,
  publicToolOutcome,
  publishToolResult,
  toolResultMessage,
} from './privateToolTranscript'
import {
  type ResponseCallPlanCounts,
  type ToolEffectSource,
} from './responseCallPlan'
import { publicAgentMessages } from './responsesReplay'
import {
  type AgentToolOutcome,
  recordMutationResult,
  vaultMutated,
} from './toolOutcome'
import { stopsToolSequence } from './toolSequence'

/**
 * Agentic tool-calling loop (PRD §13). The model is given the Local Tool set
 * and, on each turn, may emit `tool_use` calls. Each call is executed (read
 * tools return text; mutating tools go through the Diff / checkpoint / approval
 * pipeline) and the result is fed back as a `tool` message until the model
 * stops calling tools or the iteration budget is exhausted.
 *
 * The completion call and tool execution are injected so the loop is
 * deterministic and unit-tested without a live provider.
 */

export type { AgentToolOutcome }

export type AgentToolExecutionResult = AgentToolOutcome

export type AgentToolExecutor = (
  call: ToolCallRequest,
) => Promise<AgentToolExecutionResult>

export type MutationResultStatus =
  | 'applied'
  | 'partial'
  | 'rejected'
  | 'failed'
  | 'unknown'

export type AgentCompletionDirective = {
  /** Expose only this tool on the next completion. */
  selectedToolName?: string
  /** Expose only read-classified tools on the next completion. */
  readOnlyTools?: boolean
  /** Require a native tool call instead of allowing a text-only response. */
  requireToolCall?: boolean
  /**
   * Primitive arguments deterministically merged over the directed tool
   * call's own arguments before execution (the model does not need to echo
   * them back verbatim).
   */
  requiredArguments?: Record<string, string | number | boolean | null>
}

export type AgentLoopStatus =
  | { type: 'llm_request'; iteration: number }
  | { type: 'output_limit_retry'; maxTokens: number }
  | { type: 'tool_start'; toolName: string; args: string; iteration: number }
  | {
      type: 'large_file_progress'
      operation: 'analysis' | 'transform'
      phase: 'mapping' | 'reducing' | 'verifying' | 'transforming'
      path: string
      index: number
      total: number
    }

export type AgentLoopDeps = {
  seedToolCalls?: ToolCallRequest[]
  executeHumanSeed?: (call: ToolCallRequest) => Promise<AgentToolOutcome>
  repeatedToolSummary?: () =>
    | import('../../context/repeatedToolCalls').RepeatedToolSummary
    | undefined
  isPrivateTool?: (name: string) => boolean
  /** Effect class used to skip repeated reads within one response; absent means unknown. */
  toolEffect?: ToolEffectSource
  onResponseCallPlanAudit?: (counts: ResponseCallPlanCounts) => void
  onToolOutcome?: (outcome: AgentToolOutcome) => void
  complete: (
    messages: RequestMessage[],
    directive?: AgentCompletionDirective,
  ) => Promise<ChatStepResult>
  executeTool: AgentToolExecutor
  /** Optional first-turn tool routing for deterministic server-side workflows. */
  initialDirective?: AgentCompletionDirective
  /** Tool names that may be selected from malformed prose/JSON responses. */
  availableToolNames?: readonly string[]
  /** Names actually sent in the most recent completion request. */
  sentToolNames?: () => readonly string[]
  /**
   * Tools that are steps of a host-tracked multi-step job. A text-only
   * answer that names one of them does not tell which step comes next, so
   * the correction retry requires a tool call without narrowing to it.
   */
  jobStepToolNames?: readonly string[]
  /** Immutable workflow objective used by completion guards across local rework turns. */
  workflowGoal?: string
  /** Optional override or indicator that the current workflow step behaves as a mutating task. */
  workflowIsMutating?: boolean
  /**
   * Executes all of a turn's tool calls together, returning one result per call
   * in order. When set and a turn has more than one call, this is used so the
   * mutating calls can be reviewed in a single multi-file Diff. Falls back to
   * {@link executeTool} per call otherwise.
   */
  executeToolBatch?: (
    calls: ToolCallRequest[],
  ) => Promise<AgentToolExecutionResult[]>
  /** Reduce newly read pages before their first transmission, never replay Items. */
  prepareToolResults?: (
    results: AgentToolOutcome[],
  ) => Promise<AgentToolOutcome[]>
  turnRoom?: import('../../context/turnRoom').TurnRoom
  maxIterations?: number
  /** Notified after each tool call resolves (for logs / status). */
  onToolResult?: (
    call: ToolCallRequest,
    result: string,
    outcome?: AgentToolOutcome,
  ) => void
  /** Optionally constrain the completion immediately following a tool result. */
  nextDirectiveAfterToolResult?: (
    call: ToolCallRequest,
    result: string,
  ) => AgentCompletionDirective | undefined
  /** Notified when the loop transitions between LLM and tool execution states. */
  onStatusChange?: (status: AgentLoopStatus) => void
  /**
   * Optionally compacts the accumulated agent transcript before each LLM call.
   * This lets small-context runs fold older turns into a summary while keeping
   * the latest tool-call exchange verbatim.
   */
  compactMessages?: (
    messages: RequestMessage[],
    context?: { protectedRecentToolCallIds: Set<string> },
  ) => Promise<{
    messages: RequestMessage[]
    compactedCount: number
    summary: string | null
  }>
  /** Final hard-budget fitting after compaction and before every completion. */
  preflightMessages?: (messages: RequestMessage[]) => Promise<{
    messages: RequestMessage[]
    truncatedToolResults: number
    reducedOlderMessages: number
  }>
  /** Notified when transcript compaction actually folded older messages. */
  onCompaction?: (result: { compactedCount: number; summary: string }) => void
  /** Optional controller-owned mechanical check for a text-only final answer. */
  validateFinalOutput?: (text: string) => string | null
  /** 최종 출력 검증이 재시도 한도까지 실패했을 때, 그대로 수용할지 사용자에게 묻는다.
   *  true를 반환하면 실패 처리하지 않고 현재 텍스트를 최종 결과로 채택한다. */
  confirmValidationOverride?: (info: {
    failureMessage: string
    attempt: number
    reason: 'validation_failed' | 'identical_repeat' | 'max_iterations'
  }) => Promise<boolean>
  /**
   * Prefix used when a provider omits native tool_call ids. Without a run-local
   * prefix, every completion can create `call_0`, colliding with prior history.
   */
  toolCallIdPrefix?: string
  coverageFinalNoticeRoute?: CoverageFinalNoticeRoute
  assertActive?: () => void
  onCoverageFinalNoticeAudit?: (event: CoverageFinalNoticeAudit) => void
  checkAnswerSyntax?: (answer: string) => Iterable<AnswerCheckAttempt>
  onAnswerSyntaxAudit?: (event: AnswerSyntaxAudit) => void
}

export type AgentLoopResult = {
  mutations: {
    tool: string
    target?: string
    status: string
    scope: 'vault' | 'provider_session' | 'browser' | 'unspecified'
    recoveryRecordFailed?: true
  }[]
  repeatedTool?: import('../../context/repeatedToolCalls').RepeatedToolSummary
  messages: RequestMessage[]
  finalText: string
  iterations: number
  toolCalls: ToolCallRequest[]
  stoppedReason:
    | 'completed'
    | 'max_iterations'
    | 'failed'
    | 'paused'
    | 'degenerate_repetition'
  failureReason?:
    | 'invalid_no_tool_response'
    | 'iteration_budget'
    | 'verification_failed'
    | 'mutation_failure_unreported'
  evidence: {
    discoveredPaths: string[]
    inspectedPaths: string[]
  }
  /** Mechanical coverage facts produced by a batch executor, when present. */
  coverage?: CoverageLedger
  /** Deterministic executor selected by the harness for this result. */
  executor?: ExecutionExecutor
  validationOverridden?: boolean
  documentReadSummary?: string[]
  /** Aggregate completion usage for the whole agent run. */
  usage?: ResponseUsage & {
    completion_calls: number
    estimated: boolean
  }
}

export const DEFAULT_MAX_ITERATIONS = 16

/** IDs from the latest assistant tool-call batch. Older reads may be evicted,
 * but this batch must survive the next completion. */
export function recentToolCallBatchIds(
  messages: RequestMessage[],
): Set<string> {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message.role !== 'assistant' || !message.tool_calls?.length) continue
    return new Set(message.tool_calls.map((call) => call.id))
  }
  return new Set()
}
const MAX_IDENTICAL_VERIFICATION_FAILURES = 2

export const MUTATION_TOOL_NAMES = new Set([
  ...Object.entries(TOOL_REGISTRY)
    .filter(
      ([_, entry]) =>
        entry.category === 'write' ||
        entry.category === 'delete' ||
        entry.category === 'move',
    )
    .map(([name]) => name),
  'build_treaty_wiki',
  'submit_wiki_finding',
  'verify_wiki_links',
  'compile_wiki_report',
])

function toToolCallRequest(
  call: ToolCall,
  fallbackId: string,
): ToolCallRequest {
  return {
    id: call.id ?? fallbackId,
    name: call.function.name,
    arguments: call.function.arguments,
  }
}

export async function runAgentLoop(
  initialMessages: RequestMessage[],
  deps: AgentLoopDeps,
): Promise<AgentLoopResult> {
  const paths = new Set<string>()
  let unknown = false
  let pathMissing = false
  const mutations: AgentLoopResult['mutations'] = []
  const finalAnswer = createFinalAnswerSession(deps)
  let result: Omit<AgentLoopResult, 'mutations'>
  try {
    result = await runAgentLoopInternal(
      initialMessages,
      {
        ...deps,
        onToolOutcome: (outcome) => {
          if (vaultMutated(outcome)) {
            if (outcome.changedPath) paths.add(outcome.changedPath)
            else pathMissing = true
          }
          if (
            outcome.mutation === 'unknown' &&
            (outcome.mutationScope === undefined ||
              outcome.mutationScope === 'vault')
          )
            unknown = true
          deps.onToolOutcome?.(outcome)
        },
      },
      mutations,
      finalAnswer,
    )
  } finally {
    finalAnswer.flushAudit()
  }
  const repeatedTool = deps.repeatedToolSummary?.()
  return {
    ...result,
    mutations,
    ...(result.stoppedReason === 'degenerate_repetition'
      ? {
          finalText: `${result.finalText}\n${appliedMutationFact(paths, unknown, pathMissing)}`,
        }
      : {}),
    ...(repeatedTool ? { repeatedTool } : {}),
    ...(repeatedTool && result.stoppedReason === 'max_iterations'
      ? {
          finalText: L({
            ko: `${result.failureReason === 'iteration_budget' ? '자동 반복 한도에 도달하여 작업을 완료하지 못했습니다.' : result.finalText} \`${repeatedTool.name}\` 도구를 같은 인자로 ${repeatedTool.count}회 호출했고 결과가 같았습니다. ${mutationFact(repeatedTool)} 요청을 나누거나 필요한 값·범위를 직접 알려 주세요.`,
            en: `${result.failureReason === 'iteration_budget' ? 'The task could not be completed within the automatic iteration limit.' : result.finalText} The \`${repeatedTool.name}\` tool was called ${repeatedTool.count} times with the same arguments and the same result. ${mutationFact(repeatedTool)} Split the request or provide the required values/scope directly.`,
          }),
        }
      : {}),
    messages: publicAgentMessages(result.messages, deps.isPrivateTool),
  }
}

async function runAgentLoopInternal(
  initialMessages: RequestMessage[],
  deps: AgentLoopDeps,
  mutations: AgentLoopResult['mutations'],
  finalAnswer: ReturnType<typeof createFinalAnswerSession>,
): Promise<Omit<AgentLoopResult, 'mutations'>> {
  const maxIterations = deps.maxIterations ?? DEFAULT_MAX_ITERATIONS
  const messages = beginAgentTranscript(initialMessages)
  const executedCalls: ToolCallRequest[] = []
  const evidenceProgress = emptyEvidenceProgress()
  const verificationFailures = new Map<string, number>()
  let fallbackToolCallSeq = 0
  let finalText = ''
  const mutationProgress = new Map<
    string,
    {
      status: MutationResultStatus
      text: string
    }
  >()
  let noToolExecutionClaimCorrected = false
  let answerBeforeFailureCorrection: string | undefined
  const mutationLog: MutationLogEntry[] = []
  const notApplied = createNotAppliedTracker()
  const finalContext = (iterations: number) => ({
    messages,
    toolCalls: executedCalls,
    iterations,
    evidence: evidenceLedger(evidenceProgress),
    appendNotApplied: (text: string) =>
      notApplied.appendFacts(text, mutationLog),
  })
  const correctionFallback = (iteration: number) =>
    finalAnswer.fallbackResult(
      finalContext(iteration),
      mutationProgress,
      mutationLog,
    )
  let nextCompletionDirective: AgentCompletionDirective | undefined =
    deps.initialDirective

  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    const seed = iteration === 1 ? deps.seedToolCalls : undefined
    if (!seed?.length && deps.compactMessages) {
      const compacted = await deps.compactMessages(messages, {
        protectedRecentToolCallIds: recentToolCallBatchIds(messages),
      })
      if (compacted.messages !== messages) {
        messages.splice(0, messages.length, ...compacted.messages)
      }
      if (compacted.compactedCount > 0 && compacted.summary) {
        deps.onCompaction?.({
          compactedCount: compacted.compactedCount,
          summary: compacted.summary,
        })
      }
    }

    if (!seed?.length && deps.preflightMessages) {
      const preflight = await deps.preflightMessages(messages)
      if (preflight.messages !== messages) {
        messages.splice(0, messages.length, ...preflight.messages)
      }
    }

    if (!seed?.length) deps.onStatusChange?.({ type: 'llm_request', iteration })
    const directive = seed?.length ? undefined : nextCompletionDirective
    if (!seed?.length) nextCompletionDirective = undefined
    let result: ChatStepResult
    if (seed?.length) result = seedChatStepResult(seed)
    else {
      const completed = await finalAnswer.completeOrFallback(
        () => deps.complete(messages, directive),
        () => correctionFallback(iteration),
      )
      if (!completed.ok) return completed.result
      result = completed.value
    }
    finalText = result.text

    const sentNames = deps.sentToolNames?.() ?? deps.availableToolNames ?? []
    const invalidDirective = invalidDirectiveResponse(
      directive,
      result.toolCalls,
      sentNames,
      deps.toolEffect && ((name) => deps.toolEffect?.(name) === 'read'),
    )
    if (invalidDirective) {
      recordUnexecutedCalls(messages, result)
      if (iteration >= maxIterations) {
        return {
          messages,
          finalText: INVALID_NO_TOOL_RESPONSE_MESSAGE(),
          iterations: iteration,
          toolCalls: executedCalls,
          stoppedReason: 'max_iterations',
          failureReason: 'invalid_no_tool_response',
          evidence: evidenceLedger(evidenceProgress),
        }
      }
      nextCompletionDirective = invalidDirective.directive
      messages.push({ role: 'user', content: invalidDirective.notice })
      continue
    }

    const fallbackPrefix = deps.toolCallIdPrefix
      ? `${deps.toolCallIdPrefix}:`
      : 'run:'
    const toolCalls = result.toolCalls.map((call) =>
      toToolCallRequest(call, `${fallbackPrefix}call_${fallbackToolCallSeq++}`),
    )
    const invalidArguments = new Map(
      toolCalls.map((call) => [call, invalidToolArguments(call.arguments)]),
    )
    messages.push(assistantProtocolMessage(result, toolCalls))
    const incomplete = incompleteAgentResult(
      result,
      messages,
      executedCalls,
      iteration,
      evidenceLedger(evidenceProgress),
    )
    if (incomplete)
      return finalAnswer.hasFallback()
        ? correctionFallback(iteration)
        : incomplete

    if (
      directive?.requireToolCall &&
      toolCalls.length === 0 &&
      (!directive.readOnlyTools || sentNames.length > 0)
    ) {
      if (iteration >= maxIterations) {
        return {
          messages,
          finalText: INVALID_NO_TOOL_RESPONSE_MESSAGE(),
          iterations: iteration,
          toolCalls: executedCalls,
          stoppedReason: noToolExecutionClaimCorrected
            ? 'failed'
            : 'max_iterations',
          failureReason: 'invalid_no_tool_response',
          evidence: evidenceLedger(evidenceProgress),
        }
      }
      nextCompletionDirective = directive
      messages.push({
        role: 'user',
        content: directive.selectedToolName
          ? REQUIRED_TOOL_CALL_NOTICE()
          : REQUIRED_ANY_TOOL_CALL_NOTICE(),
      })
      continue
    }

    if (directive?.requiredArguments && toolCalls.length > 0) {
      // The harness already knows the exact arguments this directed call must
      // use, so merge them in deterministically instead of rejecting the call
      // and round-tripping a correction turn through the model — small models
      // routinely drop or reorder echoed arguments.
      mergeDirectedArguments(toolCalls, directive.requiredArguments)
    }

    if (toolCalls.length === 0) {
      const hasDirective = Boolean(
        directive ??
          nextCompletionDirective ??
          deps.initialDirective?.selectedToolName,
      )
      const failedMutations = [...mutationProgress.entries()].filter(
        ([, entry]) =>
          entry.status === 'rejected' ||
          entry.status === 'failed' ||
          entry.status === 'partial',
      )
      const hasSuccessfulMutation = [...mutationProgress.values()].some(
        (entry) => entry.status === 'applied' || entry.status === 'partial',
      )
      if (failedMutations.length > 0) {
        finalAnswer.noteA13(
          iteration,
          maxIterations,
          hasDirective,
          executedCalls,
        )
        if (
          !claimsMutationSuccess(result.text) &&
          reportsMutationFailure(result.text)
        ) {
          return {
            messages,
            finalText: notApplied.appendFacts(finalText, mutationLog),
            iterations: iteration,
            toolCalls: executedCalls,
            stoppedReason: 'completed',
            evidence: evidenceLedger(evidenceProgress),
          }
        }
        // One correction request; after that the answer is kept as written
        // and the host appends the ledger facts (DECISIONS §4 A13).
        const unresolved = failedMutations
          .map(([key, entry]) => ({
            entry,
            at: mutationLog.map((item) => item.key).lastIndexOf(key),
          }))
          .filter(({ at }) => laterAppliedMutationCount(mutationLog, at) === 0)
          .sort((a, b) => a.at - b.at)
        const latestFailure = unresolved.at(-1)?.entry
        if (
          answerBeforeFailureCorrection !== undefined ||
          iteration >= maxIterations ||
          !latestFailure
        ) {
          return {
            messages,
            finalText: notApplied.appendFacts(
              [
                result.text.trim() || answerBeforeFailureCorrection?.trim(),
                unreportedMutationFailureFacts(mutationProgress, mutationLog),
              ]
                .filter(Boolean)
                .join('\n\n'),
              mutationLog,
            ),
            iterations: iteration,
            toolCalls: executedCalls,
            stoppedReason: 'completed',
            evidence: evidenceLedger(evidenceProgress),
          }
        }
        answerBeforeFailureCorrection = result.text
        messages.push({
          role: 'user',
          content: mutationFailureCorrectionNotice(
            latestFailure.text,
            hasSuccessfulMutation,
          ),
        })
        continue
      }
      if (
        executedCalls.length === 0 &&
        looksLikeNoToolExecutionClaim(
          result.text,
          deps.availableToolNames ?? [],
        )
      ) {
        if (noToolExecutionClaimCorrected || iteration >= maxIterations) {
          return {
            messages,
            finalText: INVALID_NO_TOOL_RESPONSE_MESSAGE(),
            iterations: iteration,
            toolCalls: executedCalls,
            stoppedReason: noToolExecutionClaimCorrected
              ? 'failed'
              : 'max_iterations',
            failureReason: 'invalid_no_tool_response',
            evidence: evidenceLedger(evidenceProgress),
          }
        }
        noToolExecutionClaimCorrected = true
        const mentionedToolName = findSingleMentionedToolName(
          result.text,
          deps.availableToolNames ?? [],
        )
        const selectedToolName =
          mentionedToolName &&
          !deps.jobStepToolNames?.includes(mentionedToolName) &&
          deps.toolEffect?.(mentionedToolName) === 'read'
            ? mentionedToolName
            : undefined
        nextCompletionDirective = selectedToolName
          ? { selectedToolName, requireToolCall: true }
          : mentionedToolName &&
              deps.jobStepToolNames?.includes(mentionedToolName)
            ? { requireToolCall: true }
            : sentNames.some(
                  (name) =>
                    name !== 'request_tools' &&
                    deps.toolEffect?.(name) === 'read',
                )
              ? { readOnlyTools: true, requireToolCall: true }
              : undefined
        messages.push({
          role: 'user',
          content: NO_TOOL_EXECUTION_CLAIM_CORRECTION(),
        })
        continue
      }
      const checked = finalAnswer.inspect(
        result.text,
        iteration,
        maxIterations,
        hasDirective,
        executedCalls,
      )
      if (checked.notice) {
        messages.push({ role: 'user', content: checked.notice })
        continue
      }
      return finalAnswer.finish(
        finalContext(iteration),
        result.text,
        checked.answer,
      )
    }

    toolCalls.forEach((call) => {
      deps.onStatusChange?.({
        type: 'tool_start',
        toolName: call.name,
        args: deps.isPrivateTool?.(call.name) ? '{}' : (call.arguments ?? ''),
        iteration,
      })
    })

    const results = await executePreparedCalls(
      toolCalls,
      invalidArguments,
      Object.keys(directive?.requiredArguments ?? {}).length > 0,
      Boolean(seed?.length),
      deps,
    )

    let repeatedVerificationFailure: string | null = null
    let pausedToolResult: string | null = null
    toolCalls.forEach((call, callIndex) => {
      const executionResult = results[callIndex] ?? missingToolExecutionResult()
      if (deps.isPrivateTool?.(call.name))
        executionResult.privateTranscript = true
      if (executionResult.notExecuted) {
        if (
          executionResult.notExecuted === 'after_pause' &&
          pausedToolResult === null
        )
          pausedToolResult = publicToolOutcome(executionResult).displayText
        // The harness skipped this call: it is shown and answered by id, but
        // never counted as executed, failed, verified or evidence.
        deps.onToolOutcome?.(executionResult)
        notApplied.record(call, executionResult, mutationLog.length)
        publishToolResult(deps.onToolResult, call, executionResult)
        messages.push(toolResultMessage(call, executionResult))
        return
      }
      finalAnswer.recordOutcome(executionResult)
      deps.onToolOutcome?.(publicToolOutcome(executionResult))
      const toolResult = executionResult.displayText
      executedCalls.push(publicToolCall(call, executionResult))
      if (
        executionResult.status === 'succeeded' &&
        executionResult.evidence &&
        !executionResult.privateTranscript
      ) {
        const { role, paths } = executionResult.evidence
        for (const path of paths) {
          if (role === 'discovery')
            evidenceProgress.discoveredPaths.set(
              normalizeEvidencePath(path),
              path,
            )
          if (role === 'reading')
            evidenceProgress.inspectedPaths.set(
              normalizeEvidencePath(path),
              path,
            )
        }
        if (role === 'discovery')
          evidenceProgress.latestDiscoveryPaths = new Set(
            paths.map(normalizeEvidencePath),
          )
      } else if (
        executionResult.status === 'succeeded' &&
        !executionResult.privateTranscript
      )
        recordEvidenceProgress(evidenceProgress, call, toolResult)
      const mutationStatus = mutationResultStatus(executionResult)
      if (
        pausedToolResult === null &&
        stopsToolSequence(call, executionResult)
      ) {
        pausedToolResult = publicToolOutcome(executionResult).displayText
      }
      recordMutationResult(
        mutationProgress,
        publicToolOutcome(executionResult),
        mutationTargetKey(call),
        mutationStatus,
      )
      notApplied.record(call, executionResult, mutationLog.length)
      if (executionResult.mutationScope !== 'none')
        mutationLog.push({
          key: executionResult.mutationKey ?? mutationTargetKey(call),
          tool: call.name,
          target: mutationCallTarget(call),
          retryFolder: executionResult.retryFolder,
          status: mutationStatus,
        })
      if (executionResult.mutationScope !== 'none')
        mutations.push({
          tool: call.name,
          scope: executionResult.mutationScope ?? 'unspecified',
          ...(!executionResult.privateTranscript &&
          executionResult.mutationScope !== 'browser'
            ? { target: mutationCallTarget(call, executionResult) }
            : {}),
          status: mutationStatus,
          ...(executionResult.recoveryRecordFailed
            ? { recoveryRecordFailed: true as const }
            : {}),
        })
      publishToolResult(deps.onToolResult, call, executionResult)
      messages.push(toolResultMessage(call, executionResult))
      const followUpDirective = deps.nextDirectiveAfterToolResult?.(
        call,
        toolResult,
      )
      if (followUpDirective) nextCompletionDirective = followUpDirective
      const signature =
        executionResult.verification?.ok === false
          ? (executionResult.verification.ruleSignature ??
            executionResult.verification.message ??
            call.name)
          : null
      if (signature) {
        const count = (verificationFailures.get(signature) ?? 0) + 1
        verificationFailures.set(signature, count)
        if (count >= MAX_IDENTICAL_VERIFICATION_FAILURES) {
          repeatedVerificationFailure = signature
        } else if (executionResult.retry?.allowed !== false) {
          nextCompletionDirective = {
            selectedToolName: call.name,
            requireToolCall: true,
          }
        }
      }
    })
    if (pausedToolResult !== null) {
      return {
        messages,
        finalText: pausedToolResult,
        iterations: iteration,
        toolCalls: executedCalls,
        stoppedReason: 'paused',
        evidence: evidenceLedger(evidenceProgress),
      }
    }
    if (repeatedVerificationFailure) {
      return {
        messages,
        finalText: VERIFICATION_FAILED_MESSAGE(),
        iterations: iteration,
        toolCalls: executedCalls,
        stoppedReason: 'failed',
        failureReason: 'verification_failed',
        evidence: evidenceLedger(evidenceProgress),
      }
    }
  }

  if (finalAnswer.hasFallback()) return correctionFallback(maxIterations)

  return {
    messages,
    finalText: ITERATION_BUDGET_MESSAGE(),
    iterations: maxIterations,
    toolCalls: executedCalls,
    stoppedReason: 'max_iterations',
    failureReason: 'iteration_budget',
    evidence: evidenceLedger(evidenceProgress),
  }
}
