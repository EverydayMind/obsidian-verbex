import { copyJson } from './descriptorReader'
import { dropNullOptionalArgs } from './nullOptionalArgs'
import type { JsonObject, ToolDescriptor } from './protocol'
import * as schema from './schemaSubset'

type CheckedArgs = { args: JsonObject; problem?: string }
const limits = { maxDepth: 12, maxNodes: 5000, maxBytes: 64 * 1024 }

export function snapshotNativeToolArgs(
  input: Record<string, unknown>,
): CheckedArgs {
  let args: JsonObject
  try {
    args = copyJson(input, limits) as JsonObject
  } catch {
    return { args: {}, problem: schema.argumentSizeMessage() }
  }
  return { args }
}

/** Providers run in-process; give them a copy rather than the host's verified arguments. */
export function copyNativeToolArgs(args: JsonObject): JsonObject {
  const snapshot = snapshotNativeToolArgs(args)
  if (snapshot.problem) throw new Error(snapshot.problem)
  return snapshot.args
}

export function nativeToolArgs(
  input: Record<string, unknown>,
  tool: ToolDescriptor,
): CheckedArgs {
  const snapshot = snapshotNativeToolArgs(input)
  if (snapshot.problem) return snapshot
  return validateNativeToolArgs(snapshot.args, tool)
}

/** Validate a private snapshot returned by snapshotNativeToolArgs. */
export function validateNativeToolArgs(
  input: JsonObject,
  tool: ToolDescriptor,
  includeRawProblem = false,
): CheckedArgs & { rawProblem?: string } {
  const args = dropNullOptionalArgs(input, tool.inputSchema)
  const rawProblem = schema.argumentProblem(tool.inputSchema, args)
  if (!rawProblem) return { args }
  const problem = schema.schemaMismatchMessage(rawProblem)
  return includeRawProblem ? { args, problem, rawProblem } : { args, problem }
}
