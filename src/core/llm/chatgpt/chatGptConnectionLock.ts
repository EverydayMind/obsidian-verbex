import { runtimeGlobal, runtimeTimers } from '../../../platform/runtime'

import { ChatGptPlanError } from './chatGptErrors'
import { CHAT_GPT_SECRET_ID } from './chatGptRecord'

export type ChatGptLocks = { run<T>(work: () => Promise<T>): Promise<T> }

let queue = Promise.resolve()

export async function withChatGptLock<T>(
  locks: ChatGptLocks | undefined,
  work: () => Promise<T>,
): Promise<T> {
  try {
    if (locks) return await locks.run(work)
    const webLocks = runtimeGlobal().navigator?.locks
    if (webLocks) {
      let result!: T
      await webLocks.request(CHAT_GPT_SECRET_ID, async () => {
        result = await work()
      })
      return result
    }
    const result = queue.then(work)
    queue = result.then(
      () => undefined,
      () => undefined,
    )
    return await result
  } catch (error) {
    if (error instanceof ChatGptPlanError) throw error
    throw new ChatGptPlanError('request_failed')
  }
}

export async function waitForChatGptWork<T>(
  work: Promise<T>,
  signal?: AbortSignal,
  timeoutMs?: number,
): Promise<T> {
  let abandon!: () => void
  const abandoned = new Promise<never>((_, reject) => {
    abandon = () => reject(new ChatGptPlanError('temporarily_unavailable'))
  })
  const timer =
    timeoutMs === undefined
      ? undefined
      : runtimeTimers.setTimeout(abandon, timeoutMs)
  signal?.addEventListener('abort', abandon, { once: true })
  try {
    if (signal?.aborted) abandon()
    return await Promise.race([abandoned, work])
  } finally {
    runtimeTimers.clearTimeout(timer)
    signal?.removeEventListener('abort', abandon)
  }
}
