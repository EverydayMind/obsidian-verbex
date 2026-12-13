import { commitAllowed } from './commitPolicy'
import {
  copyEditResult,
  copyEditTools,
  unavailable,
} from './decompositionEditResult'
import type { HostContext } from './editorActions'
import type { NativeHostOptions } from './hostOptions'
import type { JsonObject } from './protocol'

const EDITOR = 'hwp-hands'

/** Availability is a fact about exposed tools and permissions, never a fallback execution. */
export function decompositionEditPath(
  host: HostContext,
  options: NativeHostOptions,
  exposed: readonly string[] = [],
  outputPath?: string,
  samplePath?: string,
): JsonObject {
  const found = host.getActiveDiscovered(EDITOR)
  if (!found || !host.isCurrent(EDITOR))
    return unavailable('editor_unavailable')
  const tools = copyEditTools(found.descriptor?.tools)
  if (!tools) return unavailable('edit_tools_unavailable')
  const current = (name: string) => host.isCurrent(EDITOR, name)
  const callable = (name: string) =>
    current(name) && exposed.includes(`plg__hwp-hands__${name}`)
  const enabled = tools.edits.filter((tool) => current(tool.name))
  const allowed = enabled.filter(
    (tool) => tool.effect !== 'session' || options.sessionEffects,
  )
  if (enabled.length && !allowed.length)
    return unavailable('session_effects_disabled')
  if (!commitAllowed(options, found, tools.create))
    return unavailable('create_document_grant_missing')
  if (!commitAllowed(options, found, tools.save))
    return unavailable('save_document_grant_missing')
  if (
    !tools.required.every((tool) => callable(tool.name)) ||
    !allowed.some((tool) => callable(tool.name))
  )
    return unavailable('edit_tool_not_exposed')
  return copyEditResult(host, outputPath, samplePath)
}
