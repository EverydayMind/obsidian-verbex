import type { AgentExecutionPorts } from './agentExecutionPorts'
import type { AgentRunExecution } from './AgentRunExecution'
import type { prepareAgentTurnPlan } from './agentTurnPlanning'
import type { TableContextSource } from './context/tableContextSources'
import type { ProviderRegistrySnapshot } from './provider/providerTurnTypes'
import type { ReexposureResult } from './provider/reexposureCheck'
import type { ExposureRefusal } from './provider/toolExposureRefusal'
import type { TurnRecord } from './runstate/turnLedger'
import type { ToolCallRequest } from './types/tool-call.types'

type Planning = Awaited<ReturnType<typeof prepareAgentTurnPlan>>
export type Context = {
  ports: AgentExecutionPorts
  input: Parameters<AgentRunExecution['run']>[0]
  turnRecord: TurnRecord
  toolsEnabled: boolean
  callableToolNames: ReadonlySet<string>
  workflowRuntime: Planning['workflowRuntime']
  plan: Extract<Planning['plan'], { kind: 'agent_loop' }>
  providerSnapshot?: ProviderRegistrySnapshot
  isPrivateTool: (name: string) => boolean
  onUnexposedTool?: (name: string) => void
  definedNames?: ReadonlySet<string>
  reexposeTool?: (
    name: string,
    reason: ExposureRefusal,
  ) => Promise<ReexposureResult>
  visibleNames?: readonly string[]
  readFilesLimit?: (call: ToolCallRequest) => number | undefined
  tableContextSources?: readonly TableContextSource[]
}
