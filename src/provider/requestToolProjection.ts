import {
  SAFETY_MARGIN_TOKENS,
  countMessages,
} from '../context/requestPreflight'
import type { AgentCompletionDirective } from '../core/llm/agentLoop'
import { chatMessageBudget } from '../core/llm/budgetGate'
import type { ToolEffectSource } from '../core/llm/responseCallPlan'
import type { RequestMessage, RequestTool } from '../types/llm/request'
import { tokenCount } from '../utils/llm/token'

import {
  directiveToolDefinitions,
  projectedMessages,
} from './directiveToolProjection'
import type { prepareAgentProviderTools } from './prepareAgentProviderTools'
import { requestToolsDefinition } from './requestTools'

/** Project the current request without changing the next turn's source notes. */
export async function projectRequestTools(
  prepared: Awaited<ReturnType<typeof prepareAgentProviderTools>>,
  messages: RequestMessage[],
  definitions: RequestTool[],
  directive: AgentCompletionDirective | undefined,
  inputBudget: number,
  wrap: boolean,
  enabled = true,
  toolEffect?: ToolEffectSource,
) {
  const { canonicalSelectedName, selectedTools: tools } =
    await directiveToolDefinitions(
      enabled && !directive?.readOnlyTools
        ? directive?.selectedToolName
        : undefined,
      directive?.readOnlyTools
        ? definitions.filter(
            (tool) =>
              tool.function.name !== 'request_tools' &&
              toolEffect?.(tool.function.name) === 'read',
          )
        : definitions,
      prepared.projectTools,
    )
  const omit =
    !!canonicalSelectedName ||
    !!directive?.requireToolCall ||
    !!directive?.readOnlyTools ||
    !enabled
  const facts = prepared.toolFacts
  const base = {
    canonicalSelectedName,
    selectedTools: tools,
    visibleNames: [] as string[],
    projected: projectedMessages(messages, facts, true),
  }
  if (!facts || omit) return base
  const system = messages.find(
    (m) => m.role === 'system' && m.content.includes(facts),
  )
  if (!system || system.role !== 'system') return base
  const project = (text: string) =>
    text === facts
      ? messages
      : messages.map((m) =>
          m === system
            ? { ...system, content: system.content.replace(facts, () => text) }
            : m,
        )
  // Only the system message varies when a shorter block is tried.
  const otherTokens = await countMessages(
    messages.filter((m) => m !== system),
    tokenCount,
    wrap,
  )
  const { text, visibleNames, complete } = await prepared.renderFacts(
    async (text, names, complete) => {
      const proposed = [...tools, requestToolsDefinition(names, complete)]
      const budget = chatMessageBudget(
        inputBudget,
        await tokenCount(JSON.stringify(proposed)),
      )
      const estimatedTokens = await countMessages(
        [project(text)[messages.indexOf(system)]],
        tokenCount,
        wrap,
      )
      return otherTokens + estimatedTokens <= budget - SAFETY_MARGIN_TOKENS
    },
  )
  if (!visibleNames.length) return base
  return {
    canonicalSelectedName,
    projected: project(text),
    visibleNames,
    selectedTools: [...tools, requestToolsDefinition(visibleNames, complete)],
  }
}
