import { splitAgentHistory } from '../../context/agentSourcePolicy'
import { isBareContinuation } from '../../context/bareContinuation'
import {
  extractUserRequest,
  lastSubstantiveUserText,
  requestMessageText,
} from '../../context/taskPinning'
import type { RequestMessage } from '../../types/llm/request'

import { choiceIntent } from './choiceIntent'

/**
 * The request plugin tools are chosen for, and what the user asked before it.
 * A turn that only says "continue" goes on with the task under way, so its
 * tools follow that task's sentence: "진행하세요" alone names no file type.
 * A number picks one of the offered choices, which has a text of its own.
 */
export function exposureRequest(input: {
  request: string
  isContinuationSignal?: boolean
  history?: readonly RequestMessage[]
}): { requestText: string; priorUserText: string } {
  const prior = splitAgentHistory(
    input.history ?? [],
    input.request,
  ).priorHistory.filter(
    (message) => message.role === 'user' && !message.toolImageSource,
  )
  const continues =
    choiceIntent(input.request, '').kind !== 'choice' &&
    isBareContinuation({ ...input, isFirstTurn: !prior.length })
  return {
    requestText: continues
      ? lastSubstantiveUserText(prior, input.request)
      : input.request,
    priorUserText: prior
      .map((message) => extractUserRequest(requestMessageText(message)))
      .join('\n'),
  }
}
