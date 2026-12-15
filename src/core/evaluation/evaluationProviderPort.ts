import { z } from 'zod'

import { hostInternalRead } from '../../provider/interop/hostInternalRead'
import type { NativeProviderHost } from '../../provider/interop/NativeProviderHost'

import type { Inspection } from './evaluationJob'

const n = z.number().int().nonnegative()
const address = z.object({ section: n, paragraph: n })
const text = z.object({ text: z.string(), clipped: z.boolean().optional() })
const inspection = z.object({
  path: z.string(),
  revision: n,
  truncated: z.boolean(),
  tables: z.array(
    z.object({
      index: n,
      address,
      nested: z.boolean(),
      following: z.array(address.merge(text)).max(5).default([]),
      partial: z.boolean().optional(),
      rowCount: n,
      colCount: n,
      cells: z.array(
        text.extend({
          row: n,
          col: n,
          rowSpan: n.min(1),
          colSpan: n.min(1),
          paragraphCount: n,
        }),
      ),
    }),
  ),
})

export async function inspectSheet(
  native: NativeProviderHost,
  path: string,
  signal: AbortSignal,
  boundProvider?: string,
): Promise<Inspection> {
  const host = native.hostContext()
  const name = 'inspect_table_cells'
  await host.refresh(signal)
  signal.throwIfAborted()
  const eligible = native
    .getStatuses()
    .filter(
      ({ providerId }) =>
        (!boundProvider || boundProvider === providerId) &&
        host.isCurrent(providerId, name) &&
        host
          .getActiveDiscovered(providerId)
          ?.descriptor?.tools.some(
            (t) => t.name === name && t.effect === 'read',
          ),
    )
  if (eligible.length !== 1) throw new Error('provider_unavailable')
  const result = inspection.parse(
    await hostInternalRead(
      host,
      eligible[0].providerId,
      name,
      { path },
      signal,
    ),
  )
  if (result.path !== path || result.tables.some((t, i) => t.index !== i))
    throw new Error('invalid_inspection')
  return {
    providerId: eligible[0].providerId,
    revision: result.revision,
    tables: result.tables,
    truncated: result.truncated,
  }
}
