import type { AgentExecutionPorts } from '../agentExecutionPorts'
import { splitAgentHistory } from '../context/agentSourcePolicy'
import { isBareContinuation } from '../context/bareContinuation'
import { type StoppedTurn, stoppedTurn } from '../context/priorReadCandidates'
import { RunArtifactStore } from '../runstate/RunArtifactStore'

import { prepareProviderTools } from './prepareProviderTools'

/** Read the persisted turn facts before provider preparation; never infer a turn ID. */
export async function prepareAgentProviderTools(
  ports: Pick<AgentExecutionPorts, 'runs' | 'providerRegistry'> &
    Partial<Pick<AgentExecutionPorts, 'readNoteText'>>,
  input: Parameters<typeof prepareProviderTools>[1] & {
    previousTurnToolResults?: number
  },
  simple: boolean,
  toolsEnabled: boolean,
): Promise<
  Awaited<ReturnType<typeof prepareProviderTools>> & {
    stoppedTurn?: StoppedTurn
  }
> {
  const { priorHistory } = splitAgentHistory(input.history ?? [], input.request)
  let previousTurnRecord
  if (
    toolsEnabled &&
    input.previousSubmittedTurnId &&
    isBareContinuation({ ...input, isFirstTurn: !priorHistory.length })
  ) {
    const run = await ports.runs.loadRunForUpdate(input.runId, input.request)
    previousTurnRecord = RunArtifactStore.getTurnLedger(run).records.at(-1)
  }
  const prepared = await prepareProviderTools(
    ports.providerRegistry,
    { ...input, previousTurnRecord, readNoteText: ports.readNoteText },
    simple,
    toolsEnabled,
  )
  return { ...prepared, stoppedTurn: stoppedTurn(previousTurnRecord, input) }
}
