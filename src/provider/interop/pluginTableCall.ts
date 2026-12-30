import type { JsonObject } from './protocol'

/** One checked call of the plugin's read tool. */
export type PluginCall = (
  args: Record<string, unknown>,
) => Promise<{ structured: JsonObject; content: string }>

export type TableAnswer =
  | { kind: 'table'; csv: string; pick: string; notes: string[] }
  | { kind: 'problem'; reason: string }

export const problem = (reason: string): TableAnswer => ({
  kind: 'problem',
  reason,
})

export const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
