import { z } from 'zod'

import { documentUserRequest } from '../../provider/interop/exposureTier'
import type { NativeProviderHost } from '../../provider/interop/NativeProviderHost'
import type { ProviderRegistrySnapshot } from '../../provider/providerTurnTypes'
import { toolFailed, toolSucceeded } from '../llm/toolOutcome'

import type { RewriteJobs } from './rewriteJobs'
import { rewriteRegistry } from './rewriteToolSchemas'

export const rewrites = new WeakMap<NativeProviderHost, RewriteJobs>()
// withBrowserImages copies the top-level snapshot for every call. The frozen
// caller identity is shared by those copies and unique to the prepared turn.
const requests = new WeakMap<
  NonNullable<ProviderRegistrySnapshot['caller']>,
  string
>()
export function rememberRewriteRequest(
  snapshot: ProviderRegistrySnapshot,
  request: string,
) {
  if (snapshot.caller)
    requests.set(snapshot.caller, documentUserRequest(request))
}
export const isRewriteTool = (name: string) =>
  Object.hasOwn(rewriteRegistry, name)
export function rewriteNames(
  request: string,
  jobs?: Pick<RewriteJobs, 'running' | 'resumable' | 'hasJob'>,
) {
  if (jobs?.running || jobs?.resumable)
    return [
      'rewrite_status',
      'rewrite_cancel',
      ...(jobs.resumable ? ['rewrite_resume'] : []),
    ]
  return /다듬|윤문|문장\s*(?:손질|정리)|문체|어투|개조식|교정\s*(?:해|하|봐)|\b(?:polish|rewrite|copy-?edit|proofread)\b/i.test(
    documentUserRequest(request),
  )
    ? [...(jobs?.hasJob ? ['rewrite_status'] : []), 'rewrite_start']
    : []
}
export async function rewriteTurnNames(
  host: NativeProviderHost | undefined,
  request: string,
  enabled: boolean,
  excluded: Set<string>,
) {
  const jobs = host && rewrites.get(host)
  if (enabled) await jobs?.ready
  const allowed = enabled ? rewriteNames(request, jobs) : []
  for (const name of Object.keys(rewriteRegistry))
    if (!allowed.includes(name)) excluded.add(name)
  return allowed
}
const anchor = z.string().min(1).optional()
const start = z
  .object({
    path: z
      .string()
      .trim()
      .min(1)
      .refine(
        (p) =>
          !/^([a-z]:|[\\/])/i.test(p) &&
          !p.split(/[\\/]/).some((s) => !s || s === '..' || s === '.'),
      ),
    guidance: z.string().optional(),
    scope: z
      .object({
        start: anchor,
        end: anchor,
        include_cells: z.boolean().optional(),
        include_outline: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
const limits = z
  .object({
    calls: z.number().int().positive().safe().optional(),
    minutes: z.number().finite().nonnegative().optional(),
  })
  .strict()
  .optional()
export async function dispatchRewrite(
  host: NativeProviderHost | undefined,
  name: string,
  args: Record<string, unknown>,
  snapshot?: ProviderRegistrySnapshot,
  signal?: AbortSignal,
) {
  const jobs = host && rewrites.get(host)
  const fail = (reason: string, extra?: object) =>
    toolFailed(JSON.stringify({ reason, ...extra }), { mutationScope: 'none' })
  const success = (facts: object) =>
    toolSucceeded(JSON.stringify(facts), { mutationScope: 'none' })
  if (!jobs || signal?.aborted) return fail('unavailable')
  try {
    if (name === 'rewrite_start') {
      const userInstruction = snapshot?.caller && requests.get(snapshot.caller)
      if (!userInstruction) return fail('missing_user_request')
      const { path, guidance, scope } = start.parse(args)
      return success(
        await jobs.launch(
          {
            path,
            userInstruction,
            guidance,
            scope: scope && {
              start: scope.start,
              end: scope.end,
              includeCells: scope.include_cells ?? true,
              includeOutline: scope.include_outline ?? false,
            },
          },
          undefined,
          undefined,
          signal,
        ),
      )
    }
    const id = args.job_id
    if (name === 'rewrite_status' && id === undefined)
      return success(await jobs.status())
    if (typeof id !== 'string' || !/^[a-z0-9-]+$/i.test(id))
      return fail('invalid_id')
    if (name === 'rewrite_cancel') return success(await jobs.cancel(id))
    if (name === 'rewrite_resume')
      return success(
        await jobs.launch(
          undefined,
          id,
          limits.parse(args.raise_limits),
          signal,
        ),
      )
    return success(await jobs.status(id))
  } catch (e) {
    const reason = e instanceof Error ? e.message : ''
    if (
      reason === 'anchor_missing_or_ambiguous' &&
      e instanceof Error &&
      'matches' in e &&
      'anchor' in e
    )
      return fail(reason, { matches: e.matches, anchor: e.anchor })
    return fail(
      [
        'rewrite_requires_list_paragraphs_and_plan_edits_at_v1.2',
        'ai_private',
        'anchor_order',
        'no_targets',
        'job_running',
        'missing',
        'unavailable',
        'not_resumable',
        'cancelled',
      ].includes(reason)
        ? reason
        : e instanceof z.ZodError
          ? 'invalid_input'
          : 'rewrite_unavailable',
    )
  }
}
