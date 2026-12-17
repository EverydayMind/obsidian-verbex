import { mcpArgumentPrecheck } from '../../provider/mcp/mcpArgumentPrecheck'
import { canonicalDigest } from '../../security/promptInjectionBoundary'
import { McpServerState, McpServerStatus } from '../../types/mcp.types'

import { parseToolName } from './tool-name-utils'
import { McpToolIdentity } from './toolCatalog'

/**
 * The argument check of the direct permit path, on the tool the identity was
 * computed from. It reads the connected server's tool list only: no OAuth
 * preparation, reconnect or agent catalog filter runs before a permit.
 */
export async function precheckPermitArguments(
  servers: readonly McpServerState[],
  name: string,
  identity: McpToolIdentity,
  args: unknown,
): Promise<void> {
  const { serverName, toolName } = parseToolName(name)
  const server = servers.find((candidate) => candidate.name === serverName)
  const tool =
    server?.status === McpServerStatus.Connected
      ? server.tools.find((candidate) => candidate.name === toolName)
      : undefined
  if (!tool || (await canonicalDigest(tool)) !== identity.toolSchemaHash)
    throw new Error('MCP tool identity changed.')
  let checked: unknown
  try {
    // The agent path checks JSON-normalized arguments; do the same here.
    checked = JSON.parse(JSON.stringify(args)) as unknown
  } catch {
    return
  }
  const problem = mcpArgumentPrecheck(tool.inputSchema, checked)
  if (problem) throw new Error(problem)
}
