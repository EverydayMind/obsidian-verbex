import type { ToolCallRequest } from '../../types/tool-call.types'

/** A save is held back this often per run, so a model that never reads the check still gets its file. */
const MAX_HOLDS = 2

export type HeldSaves = Map<string, number>

type PluginCall = { plugin: string; tool: string; path: string }

function pluginCall(call: ToolCallRequest): PluginCall | undefined {
  const [, plugin, tool] = /^plg__(.+?)__(.+)$/.exec(call.name) ?? []
  if (!plugin) return undefined
  try {
    const { path } = JSON.parse(call.arguments ?? '{}') as { path?: unknown }
    return typeof path === 'string' ? { plugin, tool, path } : undefined
  } catch {
    return undefined
  }
}

/**
 * The check of a plugin whose result this save would overtake: both came in one
 * response, so the model has not read what the check says about the same file.
 */
export function unreadCheck(
  save: ToolCallRequest,
  earlierReads: readonly ToolCallRequest[],
  held: HeldSaves,
): { check: string; save: string } | undefined {
  const target = pluginCall(save)
  if (!target) return undefined
  const check = earlierReads
    .map(pluginCall)
    .find(
      (read) =>
        read?.plugin === target.plugin &&
        read.path === target.path &&
        read.tool.startsWith('check_'),
    )
  const key = JSON.stringify([save.name, target.path])
  const count = held.get(key) ?? 0
  if (!check || count >= MAX_HOLDS) return undefined
  held.set(key, count + 1)
  return { check: check.tool, save: target.tool }
}

const heldByRun = new WeakMap<object, HeldSaves>()

/** The holds of one run; the key is an object that lives as long as the run. */
export function heldSavesOf(run: object): HeldSaves {
  const held = heldByRun.get(run) ?? new Map<string, number>()
  heldByRun.set(run, held)
  return held
}
