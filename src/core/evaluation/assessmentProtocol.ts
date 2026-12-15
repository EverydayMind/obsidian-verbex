import { z } from 'zod'

import type { RequestTool } from '../../types/llm/request'
import type { ChatStepResult } from '../llm/chatStep'

import type { Excerpt } from './evidencePacket'

const insufficient = 'insufficient_evidence'
const bounded = (max: number) =>
  z.string().refine((s) => Array.from(s).length <= max)
const record = z.object({
  grade: z.string(),
  evidence: z
    .array(z.object({ source_id: z.string(), quote: bounded(400) }))
    .max(5),
  strengths: bounded(1500),
  weaknesses: bounded(1500),
  notes: bounded(1500).optional(),
})
const search = z.object({ query: z.string() })
const opinion = z.object({ text: bounded(3000) })
export type Failure =
  | 'truncated'
  | 'no_call'
  | 'multiple_calls'
  | 'invalid_args'
export type Action =
  | { kind: 'record_assessment'; data: z.infer<typeof record> }
  | { kind: 'search_candidate'; data: z.infer<typeof search> }
  | { kind: 'draft_opinion'; data: z.infer<typeof opinion> }

function tool(
  name: string,
  description: string,
  properties: Record<string, unknown>,
  required = Object.keys(properties),
): RequestTool {
  return {
    type: 'function',
    function: {
      name,
      description,
      parameters: {
        type: 'object',
        properties,
        required,
        additionalProperties: false,
      },
    },
  }
}
const prose = { type: 'string', maxLength: 1500 }
export function assessmentTools(
  grades: readonly string[],
  canSearch: boolean,
  opining: boolean,
) {
  if (opining)
    return [
      tool('draft_opinion', 'Draft the overall candidate opinion.', {
        text: { type: 'string', maxLength: 3000 },
      }),
    ]
  const tools = [
    tool(
      'record_assessment',
      'Record your judgment. Cite 1–5 excerpts for a grade, 0–5 for insufficient_evidence.',
      {
        grade: { type: 'string', enum: [...grades, insufficient] },
        evidence: {
          type: 'array',
          maxItems: 5,
          items: {
            type: 'object',
            required: ['source_id', 'quote'],
            additionalProperties: false,
            properties: {
              source_id: { type: 'string' },
              quote: { type: 'string', maxLength: 400 },
            },
          },
        },
        strengths: prose,
        weaknesses: prose,
        notes: prose,
      },
      ['grade', 'evidence', 'strengths', 'weaknesses'],
    ),
  ]
  if (canSearch)
    tools.push(
      tool(
        'search_candidate',
        'Search this candidate for additional excerpts.',
        { query: { type: 'string' } },
      ),
    )
  return tools
}

export function parseAction(
  raw: ChatStepResult,
  tools: RequestTool[],
  grades: readonly string[],
  excerpts: readonly Excerpt[],
): Action | Failure {
  if (
    raw.outputLimit ||
    ['length', 'max_tokens', 'max_output_tokens'].includes(
      raw.finishReason ?? '',
    )
  )
    return 'truncated'
  if (!raw.toolCalls.length) return 'no_call'
  if (raw.toolCalls.length !== 1) return 'multiple_calls'
  const fn = raw.toolCalls[0].function
  if (!fn || !tools.some((t) => t.function.name === fn.name))
    return 'invalid_args'
  let args: unknown
  try {
    args = JSON.parse(fn.arguments ?? '')
  } catch {
    return 'invalid_args'
  }
  if (fn.name === 'draft_opinion') {
    const parsed = opinion.safeParse(args)
    return parsed.success
      ? { kind: 'draft_opinion', data: parsed.data }
      : 'invalid_args'
  }
  if (fn.name === 'search_candidate') {
    const parsed = search.safeParse(args)
    return parsed.success
      ? { kind: 'search_candidate', data: parsed.data }
      : 'invalid_args'
  }
  const parsed = record.safeParse(args)
  if (!parsed.success) return 'invalid_args'
  const { grade, evidence } = parsed.data
  if (grade !== insufficient && (!grades.includes(grade) || !evidence.length))
    return 'invalid_args'
  if (evidence.some((c) => !excerpts.some((e) => e.source_id === c.source_id)))
    return 'invalid_args'
  return { kind: 'record_assessment', data: parsed.data }
}
