import { emitAgentAuditEvent } from './audit/agentRunEvent'
import { TOOL_REGISTRY } from './core/tools/toolCatalogRegistry'
import { t } from './i18n'

export function emitToolWriteAudit(
  onAuditEvent: Parameters<typeof emitAgentAuditEvent>[0],
  runId: string,
  tool: string,
  requestedPath: unknown,
) {
  const path =
    TOOL_REGISTRY[tool]?.fixedTargetPath ??
    (typeof requestedPath === 'string' ? requestedPath : '')
  emitAgentAuditEvent(
    onAuditEvent,
    runId,
    'checkpoint',
    t('runtimeR5.checkpoint'),
    path,
  )
  emitAgentAuditEvent(
    onAuditEvent,
    runId,
    'tool_permission_decision',
    t('runtimeR5.toolPermission', { tool, path }),
    path,
  )
}
