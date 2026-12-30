import { estimateTokens } from '../../utils/llm/estimateTokens'
import { truncateTextToTokens } from '../batch/contextPacker'

import * as text from './documentReadText'

export type ReadEntry = {
  path: string
  content: string
  header: string
  sourceTruncated: boolean
}

/** Bodies in the order asked for, until the budget is used up. */
export function packReadFiles(entries: ReadEntry[], bodyBudget: number) {
  const sections: string[] = [],
    included: string[] = [],
    omitted: string[] = [],
    truncated: string[] = [],
    sourceTruncated: string[] = [],
    partialPaths: string[] = []
  let usedTokens = 0
  for (const {
    path,
    content,
    header,
    sourceTruncated: sourcePartial,
  } of entries) {
    const remaining = bodyBudget - usedTokens
    if (remaining < 200) {
      omitted.push(path)
      continue
    }
    const notice = text.batchTruncation()
    let section = header + content
    let returnedContent = content
    if (estimateTokens(section) > remaining) {
      if (estimateTokens(header + notice) > remaining) {
        omitted.push(path)
        continue
      }
      let budget = remaining - estimateTokens(header + notice)
      section = header + truncateTextToTokens(content, budget) + notice
      while (estimateTokens(section) > remaining && budget > 0) {
        budget--
        section = header + truncateTextToTokens(content, budget) + notice
      }
      returnedContent = truncateTextToTokens(content, budget)
      truncated.push(path)
    }
    if (sourcePartial) sourceTruncated.push(path)
    if (returnedContent && (truncated.includes(path) || sourcePartial))
      partialPaths.push(path)
    included.push(path)
    sections.push(section)
    usedTokens += estimateTokens(section)
  }
  return {
    sections,
    included,
    omitted,
    truncated,
    sourceTruncated,
    partialPaths,
    usedTokens,
  }
}
