import { commitAllowed } from './commitPolicy'
import { copyEditAccess, copyEditTools } from './copyEditAccess'
import { EDITOR, copyEditResult, unavailable } from './decompositionEditResult'
import type { HostContext } from './editorActions'
import type { NativeHostOptions } from './hostOptions'
import type { JsonObject } from './protocol'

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
  const access = copyEditAccess(tools, host, options, exposed)
  if (access.sessionDisabled) return unavailable('session_effects_disabled')
  if (!commitAllowed(options, found, tools.create))
    return unavailable('create_document_grant_missing')
  if (!commitAllowed(options, found, tools.save))
    return unavailable('save_document_grant_missing')
  if (!access.available) return unavailable('edit_tool_not_exposed')
  return copyEditResult(host, access.facts, outputPath, samplePath)
}
