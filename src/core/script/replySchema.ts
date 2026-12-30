import { z } from 'zod'

import { SCRIPT_LIMITS, type ScriptReply } from './protocol'

const count = z.number().int().nonnegative()
const words = (most: number, length = 1000) =>
  z.array(z.string().max(length)).max(most)
const keys = z.object({ count, samples: words(3) })

/** What a worker may answer. Anything else is dropped. */
const reply: z.ZodType<ScriptReply> = z.object({
  value: z.string().max(SCRIPT_LIMITS.result),
  length: count,
  stopped: z.boolean(),
  error: z
    .object({
      kind: z.enum([
        'syntax',
        'runtime',
        'time',
        'memory',
        'stack',
        'pending',
        'unwritable',
        'engine',
      ]),
      name: z.string().max(200),
      message: z.string().max(1000),
      line: count.optional(),
      source: z.string().max(200).optional(),
      hides: z.string().max(20).optional(),
    })
    .optional(),
  log: words(SCRIPT_LIMITS.logLines, SCRIPT_LIMITS.logLine),
  logDropped: count,
  read: words(SCRIPT_LIMITS.files),
  unread: z
    .array(
      z.object({ path: z.string().max(1000), reason: z.string().max(4000) }),
    )
    .max(2 * SCRIPT_LIMITS.files),
  listed: words(SCRIPT_LIMITS.files),
  tables: z
    .array(
      z.object({
        path: z.string().max(1000).optional(),
        rows: count,
        headers: words(30, 100),
        columns: z
          .array(
            z.object({
              name: z.string().max(100),
              numbers: count,
              blanks: count,
              texts: count,
              sample: z.string().max(40).optional(),
              sum: z.string().max(100).optional(),
            }),
          )
          .max(8),
        totals: z
          .array(z.object({ row: count, label: z.string().max(100) }))
          .max(5),
        renamed: words(5, 100),
        uneven: z.object({ rows: count, first: count }),
        emptyRows: count,
        fractions: z.boolean(),
      }),
    )
    .max(SCRIPT_LIMITS.files),
  missing: words(5, 100),
  joins: z
    .array(
      z.object({
        both: count,
        leftOnly: keys,
        rightOnly: keys,
        leftRepeated: keys,
        rightRepeated: keys,
        withoutKey: count,
      }),
    )
    .max(5),
  matched: words(5, 20),
  skipped: count,
  zeroUnit: z.boolean(),
  arithmetic: z.object({
    state: z.enum(['none', 'decimal', 'mixed', 'binary']),
    noisy: words(5),
    converted: count,
    rounded: z.array(z.object({ name: z.string().max(20), count })).max(5),
  }),
  invalid: words(5),
  empty: z.enum(['none', 'undefined', 'empty']),
})

export function readReply(data: unknown): ScriptReply | undefined {
  const parsed = reply.safeParse(data)
  return parsed.success ? parsed.data : undefined
}
