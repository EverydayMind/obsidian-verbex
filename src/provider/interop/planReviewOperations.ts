import { z } from 'zod'

import { newPicture, oldPicture } from './planPictures'

const positive = z.number().int().min(1).max(3)
export const knownOperation = z.enum([
  'replace',
  'set_paragraph',
  'insert_after',
  'delete_paragraph',
  'table_set',
  'form_set',
  'check_set',
  'insert_picture',
  'replace_picture',
  'delete_picture',
  'renumber',
  'toc_pages',
  'insert_like',
])

const count = z.number().int().nonnegative()
const nonzero = count.min(1)
// JSON Schema string bounds count Unicode code points.
const bounded = (max: number, min = 1) =>
  z.string().refine((value) => {
    const size = Array.from(value).length
    return size >= min && size <= max
  })
const token = bounded(100)
const tokens = z.array(token).max(200)
const excerpt = { location: bounded(256), text: bounded(120, 0) }
const details = {
  mapping: z
    .array(z.strictObject({ from: token, to: token, count: nonzero }))
    .min(1)
    .max(200)
    .optional(),
  renumber: z
    .strictObject({
      occurrences: z
        .array(
          z.strictObject({
            token,
            cell: count,
            start: count,
            inline: count,
            ...excerpt,
          }),
        )
        .max(200),
      not_found: tokens,
      to_present: tokens,
      same_to: tokens,
      outside: z.strictObject({
        header: count,
        footer: count,
        footnote: count,
        endnote: count,
      }),
      unsearched: count,
      too_long: count,
      truncated: z.boolean(),
    })
    .optional(),
  toc: z
    .strictObject({
      layoutSource: z.literal('rhwp_estimate'),
      entries: count,
      changed: count.max(75),
      unchanged: count,
      items: z
        .array(
          z.strictObject({
            match: z.enum(['exact', 'without_numbering', 'heading']),
            shown: z.string().regex(/^[0-9]{1,4}$/),
            page: count.max(9999),
            source: z.enum(['position', 'header_footer']),
          }),
        )
        .max(75),
      unpaired: z
        .array(
          z.strictObject({
            entry: bounded(200),
            reason: z.enum([
              'no_match',
              'multiple',
              'prefix_only',
              'ambiguous_entry',
              'page_format',
              'page_format_unknown',
              'page_hidden',
              'page_too_long',
              'heading_not_rendered',
            ]),
            candidates: z
              .array(z.strictObject({ ...excerpt, page: count.optional() }))
              .max(3),
          }),
        )
        .max(20),
      truncated: z.boolean(),
    })
    .optional(),
  like: z
    .strictObject({ ...excerpt, charShapes: nonzero, candidateCount: nonzero })
    .optional(),
  measuredPages: count.optional(),
}
export const operation = z
  .object({
    id: z.string().min(1).max(64),
    op: knownOperation,
    ...details,
    label: z
      .object({ text: z.string(), location: z.string().min(1) })
      .optional(),
    formatting: z.string().optional(),
    status: z.enum([
      'resolved',
      'ambiguous',
      'unresolved',
      'conflict',
      'unsupported',
      'too_large',
      'unchanged',
    ]),
    reason: z.string().optional(),
    part: z.object({ current: positive, total: positive }).optional(),
    before: z
      .array(
        z.object({
          location: z.string().min(1),
          text: z.string(),
          kind: z
            .enum([
              'paragraph',
              'table_header',
              'table_match',
              'table_target',
              'toc_entry',
              'toc_heading',
              'like_sample',
            ])
            .optional(),
          picture: oldPicture.optional(),
        }),
      )
      .min(1)
      .optional(),
    after: z
      .object({
        picture: newPicture.optional(),
        changes: z
          .array(
            z.object({
              from: z.string(),
              to: z.string(),
              at: z.number().int().nonnegative(),
            }),
          )
          .optional(),
        texts: z.array(z.string()).min(1).optional(),
        lengths: z.array(z.number().int().nonnegative()).optional(),
        insertedCount: z.number().int().optional(),
      })
      .optional(),
  })
  .refine(
    (o) =>
      ((!o.mapping && !o.renumber) || o.op === 'renumber') &&
      (!o.toc || o.op === 'toc_pages') &&
      (!o.like || o.op === 'insert_like') &&
      (o.status !== 'unchanged' ||
        o.op === 'renumber' ||
        o.op === 'toc_pages') &&
      (o.measuredPages === undefined ||
        (o.op === 'toc_pages' &&
          o.status === 'unsupported' &&
          o.reason === 'layout_incomplete')),
  )
  .refine(
    (o) =>
      o.status !== 'resolved' ||
      (o.before &&
        (o.op === 'insert_picture'
          ? !!o.after?.picture
          : o.op === 'replace_picture'
            ? !!o.before[0]?.picture && !!o.after?.picture
            : o.op === 'delete_picture'
              ? !!o.before[0]?.picture && !o.after?.picture
              : !o.after?.picture &&
                (o.after?.texts ||
                  o.after?.lengths?.length ||
                  o.op === 'delete_paragraph'))),
  )

type Operation = z.infer<typeof operation>
// Only before blocks are split. Never discard conflicting review evidence.
// Optional renumber facts ride on the first fragment only (edit-plan v1.3).
export function sameFragment(o: Operation, first: Operation) {
  const common = ({
    part: _part,
    before: _before,
    renumber: _renumber,
    ...rest
  }: Operation) => JSON.stringify(rest)
  return (o === first || !o.renumber) && common(o) === common(first)
}
