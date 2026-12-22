import type {
  ResponsesOutputItem,
  ResponsesWireResponse,
} from '../../types/llm/responses'

import { ResponsesProtocolError } from './responsesErrors'

export function trackResponsesDoneItems() {
  const added = new Map<number, ResponsesOutputItem>()
  const done = new Map<number, ResponsesOutputItem>()
  let invalid = false

  function record(
    items: Map<number, ResponsesOutputItem>,
    index?: number,
    item?: ResponsesOutputItem,
  ) {
    if (
      index === undefined ||
      !Number.isSafeInteger(index) ||
      index < 0 ||
      !item?.id ||
      items.has(index) ||
      (items === added && done.has(index))
    ) {
      invalid = true
      return
    }
    items.set(index, item)
  }

  return {
    added: (index?: number, item?: ResponsesOutputItem) =>
      record(added, index, item),
    done: (index?: number, item?: ResponsesOutputItem) =>
      record(done, index, item),
    complete(response: ResponsesWireResponse): ResponsesWireResponse {
      if (
        !['completed', 'incomplete'].includes(response.status) ||
        (response.output !== undefined &&
          (!Array.isArray(response.output) || response.output.length > 0))
      )
        return response

      const output = Array.from({ length: done.size }, (_, index) =>
        done.get(index),
      )
      if (
        invalid ||
        done.size === 0 ||
        output.some((item) => item === undefined) ||
        [...added].some(([index, item]) => {
          const final = done.get(index)
          return final?.id !== item.id || final.type !== item.type
        })
      ) {
        throw new ResponsesProtocolError(
          'Incomplete Responses output Item sequence.',
        )
      }
      return { ...response, output: output as ResponsesOutputItem[] }
    },
  }
}
