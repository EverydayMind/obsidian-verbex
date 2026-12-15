import { z } from 'zod'

import { validateDocumentJobArgs } from './documentJobArgs'
import type { NativeProviderHost } from './NativeProviderHost'
import { ObservationLedger } from './observationLedger'
import { nativeToolName } from './protocol'
import type { SessionApprovalHandler } from './sessionCall'
import { executeSessionTool } from './sessionExecution'
import type { SessionEditReceipt } from './sessionProtocol'

const page = z.object({
  planDigest: z.string().optional(),
  plan_id: z.string().min(1),
  cursor: z.string().optional(),
  operations: z
    .array(
      z.object({
        id: z.string(),
        status: z.string(),
        reason: z.string().optional(),
      }),
    )
    .min(1),
})
export type PlanResult =
  | {
      status: 'resolved'
      planId: string
      planDigest?: string
      apply: () => Promise<
        | {
            status: 'applied'
            revision: number
            receipt?: SessionEditReceipt
          }
        | { status: 'failed' | 'rejected' | 'paused' }
      >
    }
  | {
      status: 'failed' | 'rejected' | 'paused' | 'unresolved'
      issues?: z.infer<typeof page>['operations']
    }

/** One host-only observation ledger and one submitted turn per plan. */
export async function resolveHostPlan(
  native: NativeProviderHost,
  providerId: string,
  jobId: string,
  path: string,
  operations: { id: string }[],
  signal: AbortSignal,
  available: () => boolean,
  addressed?: {
    sessionId: string
    revision: number
    approve: SessionApprovalHandler
  },
): Promise<PlanResult> {
  const host = native.hostContext()
  const found = host.getActiveDiscovered(providerId)
  const tool = found?.descriptor?.tools.find(
    (t) =>
      t.name === (addressed ? 'plan_edits_at' : 'plan_edits') &&
      t.effect === 'session',
  )
  if (!found || !tool) return { status: 'failed' }
  const { options } = native
  const current = () => {
    const latest = host.getActiveDiscovered(providerId)
    return (
      !signal.aborted &&
      options.sessionEffects === true &&
      available() &&
      latest?.handle.provider === found.handle.provider &&
      latest?.generation === found.generation &&
      latest?.digest === found.digest &&
      host.isCurrent(providerId, tool.name)
    )
  }
  const turnId = crypto.randomUUID()
  const observations = new ObservationLedger()
  const transcript: {
    role: string
    tool_call: { id: string }
    content: string
  }[] = []
  const name = nativeToolName(providerId, tool.name)
  const ctx = {
    conversationId: jobId,
    runId: jobId,
    turnId,
    signal,
    snapshot: {
      snapshotId: turnId,
      generation: String(found.generation),
      toolNames: [name],
      observations,
    },
  }
  const invoke = async (input: Record<string, unknown>) => {
    const { args, problem } = validateDocumentJobArgs({ path, ...input }, tool)
    if (problem || !current() || host.busy.has(providerId))
      return { status: 'failed' as const }
    const id = turnId + '-' + String(transcript.length)
    let data: unknown, receipt: SessionEditReceipt | undefined
    const outcome = await executeSessionTool({
      ...host,
      name,
      tool,
      handle: found.handle,
      digest: found.digest,
      generation: found.generation,
      args,
      ctx,
      current,
      providerName: found.descriptor?.provider.name ?? providerId,
      grants: native.grants,
      approve: addressed
        ? (request, signal) =>
            request.plan
              ? addressed.approve(request, signal)
              : (options.approveSession?.(request, signal) ??
                Promise.resolve('reject' as const))
        : options.approveSession,
      assertOwnership: (target, opts) =>
        options.assertOwnership?.(target, providerId, opts) ??
        Promise.resolve(),
      hostPlan: {
        observationId: id,
        matches: addressed
          ? (session, revision) =>
              session === addressed.sessionId && revision === addressed.revision
          : undefined,
        receive: (value, fact) => {
          data = value
          receipt = fact
        },
      },
    })
    transcript.push({
      role: 'tool',
      tool_call: { id },
      content: outcome.displayText,
    })
    observations.sent(transcript)
    return { status: outcome.status, data, receipt }
  }
  let planDigest: string | undefined,
    planId = '',
    cursor: string | undefined
  const rows: z.infer<typeof page>['operations'] = []
  for (let n = 0; n < 3; n++) {
    const result = await invoke({
      mode: 'resolve',
      ...(cursor
        ? { plan_id: planId, cursor }
        : {
            operations,
            ...(addressed ? { expected_revision: addressed.revision } : {}),
          }),
    })
    if (result.status !== 'succeeded') return { status: result.status }
    const parsed = page.safeParse(result.data)
    if (!parsed.success || (planId && planId !== parsed.data.plan_id))
      return { status: 'failed' }
    if (
      addressed &&
      (!parsed.data.planDigest ||
        (planDigest && planDigest !== parsed.data.planDigest) ||
        JSON.stringify(result.data).length + 6 > 11000)
    )
      return { status: 'failed' }
    planDigest = parsed.data.planDigest
    planId = parsed.data.plan_id
    rows.push(...parsed.data.operations)
    cursor = parsed.data.cursor
    if (!cursor) break
  }
  const ids = [...new Set(rows.map((o) => o.id))]
  if (
    cursor ||
    rows.some((o) => o.status !== 'resolved') ||
    ids.length !== operations.length ||
    operations.some((op, i) => ids[i] !== op.id)
  )
    return { status: 'unresolved', issues: rows }
  return {
    status: 'resolved',
    planId,
    ...(addressed ? { planDigest } : {}),
    async apply() {
      const result = await invoke({ mode: 'apply', plan_id: planId })
      if (result.status !== 'succeeded') return { status: result.status }
      if (result.receipt?.revisionAfter === undefined)
        return { status: 'paused' }
      return {
        status: 'applied',
        revision: result.receipt.revisionAfter,
        ...(addressed ? { receipt: result.receipt } : {}),
      }
    },
  }
}
