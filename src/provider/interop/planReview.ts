import { z } from 'zod'

import { editPlanProblem } from '../../../contracts/agentinterop/edit-plan-v1.3/validate'
import { toolFailed, toolRejected } from '../../core/llm/toolOutcome'
import { L } from '../../i18n/modelText'

import { planFailure } from './planFailure'
import { type LocalPicture, verifyPicture } from './planPictures'
import { knownOperation, operation, sameFragment } from './planReviewOperations'
import type { NativeToolResult } from './resultReader'
import type { SessionCall } from './sessionExecution'
import * as wording from './sessionExecutionText'
import type { SessionGrant } from './sessionGrants'
import type { ResolvedTarget, SessionEditReceipt } from './sessionProtocol'

const positive = z.number().int().min(1).max(3)
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const unknownOperationKo = '이 Verbex가 모르는 편집 연산'
const envelope = z.object({
  plan_id: z.string().min(1).max(128),
  operations: z.array(z.object({ op: z.string() })),
})
const page = z.object({
  plan_id: z.string().min(1).max(128),
  planDigest: digest,
  pages: z.object({ current: positive, total: positive }),
  cursor: z.string().min(1).optional(),
  operations: z.array(operation).min(1).max(20),
})
type Page = z.infer<typeof page>
export type Review = {
  pictures?: Map<string, LocalPicture>
  operations: Page['operations']
  planDigest: string
  plan_id: string
}
type Target = Extract<ResolvedTarget, { kind: 'existing' }>
type Entry = {
  binding: string
  revision: Target['revision']
  epoch: Target['document']['documentEpoch']
  lastCursor?: string
  unknownOp?: string
  pages: Page[]
  tokens: string[][]
  expires: number
}
function assemble(pages: Page[]) {
  const rows = pages.flatMap((p) => p.operations)
  const result: Page['operations'] = []
  for (let i = 0; i < rows.length; ) {
    const first = rows[i]
    if (!first.part) {
      result.push(first)
      i++
      continue
    }
    const group = rows.slice(i, i + first.part.total)
    if (
      group.length !== first.part.total ||
      group.some(
        (o, j) =>
          o.part?.current !== j + 1 ||
          o.part.total !== first.part?.total ||
          !sameFragment(o, first),
      )
    )
      return
    result.push({ ...first, before: group.flatMap((o) => o.before ?? []) })
    i += group.length
  }
  return result
}
const cache = new WeakMap<object, Map<string, Entry>>()
const key = (grant: SessionGrant, target: Target, id: string) =>
  JSON.stringify([grant, target.document.documentEpoch, target.revision, id])

export function planReview(
  call: SessionCall,
  grant: SessionGrant,
  target: Target,
  mutationKey: string,
) {
  const ledger = call.ctx.snapshot?.observations
  const enabled =
    (!!call.hostPlan && call.tool.name === 'plan_edits_at') ||
    ((!!call.hostPlan || grant.providerId === 'hwp-hands') &&
      call.tool.name === 'plan_edits')
  const store = (ledger && cache.get(ledger)) || new Map<string, Entry>()
  if (enabled && ledger) cache.set(ledger, store)
  const id = call.args.plan_id
  const applying =
    enabled && call.args.mode === 'apply' && typeof id === 'string'
  const index = key(grant, target, typeof id === 'string' ? id : '')
  const binding = (planId: string) => JSON.stringify([grant, planId])
  const fresh = (planId: string): Entry => ({
    binding: binding(planId),
    revision: target.revision,
    epoch: target.document.documentEpoch,
    pages: [],
    tokens: [],
    expires: Date.now() + 300000,
  })
  let approved: Review | undefined
  function collect(result: NativeToolResult, tokens: string[]) {
    if (
      !enabled ||
      call.args.mode !== 'resolve' ||
      result.truncated ||
      result.isError
    )
      return
    const parsed = page.safeParse(result.structuredContent)
    if (!parsed.success) {
      const raw = envelope.safeParse(result.structuredContent)
      if (!raw.success) return
      const k = key(grant, target, raw.data.plan_id)
      store.delete(k)
      const unknown = raw.data.operations.find(
        (o) => !knownOperation.safeParse(o.op).success,
      )
      if (unknown)
        remember(k, {
          ...fresh(raw.data.plan_id),
          unknownOp: unknown.op.slice(0, 64),
        })
      return
    }
    const p = parsed.data,
      k = key(grant, target, p.plan_id)
    const { current, total } = p.pages
    const previous = store.get(k)
    if (previous?.unknownOp !== undefined && previous.expires > Date.now())
      return
    if (
      current > total ||
      current < total !== !!p.cursor ||
      (current > 1 &&
        (!previous ||
          previous.pages[current - 2]?.cursor !== call.args.cursor ||
          id !== p.plan_id))
    ) {
      store.delete(k)
      return
    }
    const entry = previous ?? fresh(p.plan_id)
    if (
      entry.pages.some(
        (q) => q.planDigest !== p.planDigest || q.pages.total !== total,
      ) ||
      entry.expires <= Date.now()
    ) {
      store.delete(k)
      return
    }
    entry.lastCursor = p.cursor
    entry.pages[current - 1] = p
    entry.tokens[current - 1] = tokens
    remember(k, entry)
  }
  function remember(k: string, entry: Entry) {
    if (!store.has(k) && store.size >= 32) {
      const oldest = store.keys().next()
      if (!oldest.done) store.delete(oldest.value)
    }
    store.set(k, entry)
  }
  let validated: Entry | undefined
  let validatedSnapshot: string | undefined
  function validate() {
    if (!applying) return
    // A malformed apply neither opens the approval window nor spends the plan
    // record: the provider rejects its shape first, refuses an apply without
    // planApproval anyway, and valid() refuses a success receipt without one.
    if (editPlanProblem('plan', call.args)) return
    const entry = store.get(index)
    const first = entry?.pages[0]
    const invalid = (message: string) =>
      toolFailed(message, {
        terminal: false,
        retry: { allowed: false },
        mutationScope: 'provider_session',
        mutationKey,
      })
    const refuse = (...args: Parameters<typeof planFailure>) =>
      invalid(planFailure(...args))
    if (!entry) {
      const expected = binding(id)
      const match = Array.from(store.values())
        .reverse()
        .find(
          (e) =>
            e.binding === expected &&
            (e.revision !== target.revision ||
              e.epoch !== target.document.documentEpoch),
        )
      return match
        ? refuse('document_changed', {
            planRevision: match.revision,
            currentRevision: target.revision,
            epochChanged: match.epoch !== target.document.documentEpoch,
          })
        : refuse('plan_unknown')
    }
    if (entry.expires <= Date.now()) return refuse('plan_expired')
    if (entry.unknownOp !== undefined)
      return invalid(
        L({
          ko: unknownOperationKo,
          en: 'Edit operation unknown to this Verbex',
        }) +
          ' (' +
          entry.unknownOp +
          ')',
      )
    if (!first) return refuse('plan_unknown')
    const total = first.pages.total
    const observed = entry.pages.map((p) => p.pages.current).filter(Boolean)
    if (observed.length !== total) {
      const missing = Array.from({ length: total }, (_, i) => i + 1).filter(
        (n) => !observed.includes(n),
      )
      return refuse('pages_missing', {
        plan_id: id,
        total,
        observed,
        missing,
        cursor: entry.lastCursor,
      })
    }
    const operations = assemble(entry.pages)
    if (
      !operations ||
      operations.length > 20 ||
      new Set(operations.map((o) => o.id)).size !== operations.length
    )
      return refuse('plan_malformed')
    if (operations.some((o) => o.status !== 'resolved')) {
      const facts = operations.map(({ id, status, reason }) => ({
        id,
        status,
        reason: reason ?? null,
      }))
      return invalid(
        L({
          ko: '해결되지 않았거나 바꿀 것이 없는 연산이 있어 적용하지 않았다. apply는 resolve로 받은 이 plan_id의 계획을 그대로 적용한다. 연산을 고치려면 고친 operations를 mode resolve로 보내 새 계획을 받는다.',
          en: 'The plan was not applied because some operations are unresolved or have nothing to change. apply applies the plan resolved under this plan_id as is. To change operations, send the corrected operations with mode resolve to get a new plan.',
        }) +
          '\n' +
          JSON.stringify({ operations: facts }),
      )
    }
    const current = new Set(ledger?.current())
    const stale = entry.pages.findIndex(
      (_, i) => !entry.tokens[i]?.some((t) => current.has(t)),
    )
    if (stale >= 0) return refuse('observation_stale', { page: stale + 1 })
    validated = entry
    validatedSnapshot = JSON.stringify(entry)
  }
  async function request() {
    const prior = validated
    const priorSnapshot = validatedSnapshot
    const failure = validate()
    if (failure) return failure
    if (!applying || !validated) return
    if (prior && (prior !== validated || priorSnapshot !== validatedSnapshot))
      return toolFailed(planFailure('approval_binding_changed'), {
        terminal: false,
        retry: { allowed: false },
        mutationScope: 'provider_session',
        mutationKey,
      })
    const entry = validated
    const first = entry.pages[0]
    const refuse = (...args: Parameters<typeof planFailure>) =>
      toolFailed(planFailure(...args), {
        terminal: false,
        retry: { allowed: false },
        mutationScope: 'provider_session',
        mutationKey,
      })
    const operations = assemble(entry.pages)
    if (!operations) return refuse('plan_malformed')
    const invalid = (message: string) =>
      toolFailed(message, {
        terminal: false,
        retry: { allowed: false },
        mutationScope: 'provider_session',
        mutationKey,
      })
    store.delete(index)
    const pictures = new Map<string, LocalPicture>()
    for (const o of operations)
      if (o.after?.picture) {
        if (call.ctx.signal?.aborted) return refuse('cancelled')
        pictures.set(o.id, await verifyPicture(call.app, o.after.picture))
      }
    const problem = Array.from(pictures.values()).find((p) => p.error)?.error
    const review = {
      ...(pictures.size ? { pictures } : {}),
      plan_id: first.plan_id,
      planDigest: first.planDigest,
      operations,
    }
    if (call.ctx.signal?.aborted) return refuse('cancelled')
    if (entry.expires <= Date.now()) return refuse('plan_expired')
    const decision = await call.approve?.(
      {
        providerId: grant.providerId,
        providerName: call.providerName,
        pluginVersion: call.handle.pluginVersion,
        toolTitle: call.tool.title ?? call.tool.name,
        path: grant.path,
        plan: structuredClone(review),
        ...(call.tool.name === 'plan_edits_at'
          ? { revision: target.revision }
          : {}),
      },
      call.ctx.signal,
    )
    if (problem) return invalid(problem)
    if (decision !== 'allow')
      return toolRejected(wording.rejected(wording.userRejected(grant.path)), {
        ...(decision === 'reject' && !call.ctx.signal?.aborted && call.current()
          ? { userRejected: true as const }
          : {}),
        mutationScope: 'provider_session',
        mutationKey,
      })
    if (entry.expires <= Date.now()) return refuse('plan_expired')
    if (
      key(grant, target, review.plan_id) !== index ||
      call.args.plan_id !== review.plan_id ||
      call.generation !== grant.generation
    )
      return refuse('approval_binding_changed')
    approved = review
  }
  function valid(result: NativeToolResult, receipt: SessionEditReceipt) {
    if (!applying || result.isError) return true
    const parsed = z
      .object({
        plan_id: z.string(),
        planDigest: digest,
        revision: z.number().int(),
        operations: z.array(
          z.object({
            id: z.string(),
            status: z.enum(['applied', 'skipped']),
            before: z.string().max(100),
            after: z.string().max(100),
          }),
        ),
      })
      .safeParse(result.structuredContent)
    if (!approved || !consumed || !parsed.success || result.truncated)
      return false
    const value = parsed.data
    return (
      value.plan_id === approved.plan_id &&
      value.planDigest === approved.planDigest &&
      receipt.revisionBefore === target.revision &&
      value.revision === receipt.revisionAfter &&
      (receipt.applied === 'yes'
        ? value.revision > target.revision
        : value.revision === target.revision) &&
      value.operations.length === approved.operations.length &&
      value.operations.every((o, i) => o.id === approved?.operations[i].id) &&
      value.operations.some((o) => o.status === 'applied') ===
        (receipt.applied === 'yes')
    )
  }
  let consumed = false
  function proof() {
    if (
      !approved ||
      consumed ||
      call.args.plan_id !== approved.plan_id ||
      key(grant, target, approved.plan_id) !== index ||
      call.generation !== grant.generation
    )
      return {}
    consumed = true
    return {
      planApproval: {
        plan_id: approved.plan_id,
        planDigest: approved.planDigest,
        revision: target.revision,
        incarnation: target.document.incarnation,
      },
    }
  }
  return { collect, validate, request, valid, proof }
}
