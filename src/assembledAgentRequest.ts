import type {
  RequestMessage,
  RequestTool,
  RequestToolChoice,
} from './types/llm/request'

export type AssembledAgentRequest = {
  modelId: string
  messages: RequestMessage[]
  tools: RequestTool[]
  inputBudget: number
  maxTokens: number
  temperature?: number
  toolChoice?: RequestToolChoice
  disclosureContext: {
    runId: string
    turnId: string
    approvedConnectorVaultRead: boolean
  }
}
