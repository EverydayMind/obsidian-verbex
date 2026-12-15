import { z } from 'zod'

import { hostInternalRead } from '../../provider/interop/hostInternalRead'
import { resolveHostPlan } from '../../provider/interop/hostInternalSession'
import type { NativeProviderHost } from '../../provider/interop/NativeProviderHost'
import type { SessionApprovalHandler } from '../../provider/interop/sessionCall'
import { isAiPrivatePath } from '../../security/aiPrivatePaths'

const n = z.number().int().nonnegative()
const step = z.object({ controlIndex: n, cellIndex: n, cellParaIndex: n })
const address = z.object({
  section: n,
  paragraph: n,
  cellPath: z.array(step).max(16).optional(),
  row: n.optional(),
  col: n.optional(),
  rowSpan: n.optional(),
  colSpan: n.optional(),
  tableNth: n.optional(),
  depth: n.optional(),
  cellParagraph: n.optional(),
})
const paragraph = z.object({
  address,
  text: z.string(),
  outline: z.object({
    headType: z.string().nullable(),
    paraLevel: n.nullable(),
  }),
  formatting: z.object({
    runCount: n,
    runs: z.array(
      z.object({
        startOffset: n,
        endOffset: n,
        charShapeId: z.number().int(),
      }),
    ),
    rewriteFormatting: z.boolean(),
    diffReason: z.string().nullable(),
    preserveFormatting: z.enum(['unsupported', 'full', 'conditional']),
    reason: z.string().nullable(),
  }),
  protected: z.object({
    objects: z.array(z.unknown()),
    reason: z.string().nullable(),
  }),
})
const page = z.object({
  path: z.string(),
  revision: n,
  paragraphs: z.array(paragraph).max(256),
  cursor: z.string().min(1).nullable(),
})
const resource = z.object({
  path: z.string(),
  revision: n,
  sessionId: z.string().min(1),
  documentEpoch: z.string().min(1),
})
export type Paragraph = z.infer<typeof paragraph>
export type Snapshot = z.infer<typeof resource> & {
  providerId: string
  paragraphs: Paragraph[]
}

export function supportsRewrite(
  tools: readonly { name: string; effect: string }[],
) {
  return (
    tools.some((t) => t.name === 'list_paragraphs' && t.effect === 'read') &&
    tools.some((t) => t.name === 'plan_edits_at' && t.effect === 'session')
  )
}

export function workingCopyAdapter(native: NativeProviderHost) {
  const host = native.hostContext()
  return {
    async list(
      path: string,
      signal: AbortSignal,
      bound?: string,
    ): Promise<Snapshot> {
      await host.refresh(signal)
      const eligible = native
        .getStatuses()
        .filter(
          ({ providerId: id }) =>
            (!bound || id === bound) &&
            supportsRewrite(
              host.getActiveDiscovered(id)?.descriptor?.tools ?? [],
            ) &&
            host.isCurrent(id, 'list_paragraphs') &&
            host.isCurrent(id, 'plan_edits_at'),
        )
      if (eligible.length !== 1 || !native.options.sessionEffects)
        throw new Error(
          'rewrite_requires_list_paragraphs_and_plan_edits_at_v1.2',
        )
      const providerId = eligible[0].providerId
      const conversationId = crypto.randomUUID(),
        seen = new Set<string>()
      let cursor: string | null = null,
        snapshot: Snapshot | undefined
      do {
        signal.throwIfAborted()
        let meta: unknown
        const result = page.parse(
          await hostInternalRead(
            host,
            providerId,
            'list_paragraphs',
            { path, include_cells: true, ...(cursor ? { cursor } : {}) },
            signal,
            {
              conversationId,
              resource: (v) => {
                meta = v
              },
            },
          ),
        )
        const ref = resource.parse(meta)
        snapshot ??= { providerId, ...ref, paragraphs: [] }
        if (
          result.path !== path ||
          ref.path !== path ||
          ref.revision !== result.revision ||
          ref.revision !== snapshot.revision ||
          ref.documentEpoch !== snapshot.documentEpoch ||
          ref.sessionId !== snapshot.sessionId
        )
          throw new Error('stale_cursor')
        snapshot.paragraphs.push(...result.paragraphs)
        cursor = result.cursor
        if (cursor) {
          if (seen.has(cursor) || !result.paragraphs.length)
            throw new Error('invalid_cursor')
          seen.add(cursor)
        }
      } while (cursor)
      return snapshot
    },
    resolve(
      snapshot: Snapshot,
      jobId: string,
      operations: { id: string }[],
      signal: AbortSignal,
      approve: SessionApprovalHandler,
    ) {
      return resolveHostPlan(
        native,
        snapshot.providerId,
        jobId,
        snapshot.path,
        operations,
        signal,
        () => !isAiPrivatePath(snapshot.path),
        {
          sessionId: snapshot.sessionId,
          revision: snapshot.revision,
          approve,
        },
      )
    },
  }
}
export type WorkingCopy = ReturnType<typeof workingCopyAdapter>
