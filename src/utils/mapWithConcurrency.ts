/** How many finished items lie between two pauses. */
const PAUSE_EVERY = 8

/**
 * Maps the items with at most `concurrency` of them in work at a time and
 * keeps their order. `pause` runs now and then between items, for work that
 * would otherwise hold the window.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>,
  pause?: () => Promise<void>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let cursor = 0
  let completed = 0
  const workerCount = Math.min(Math.max(concurrency, 1), items.length)
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await mapper(items[index], index)
      completed += 1
      if (pause && completed % PAUSE_EVERY === 0) await pause()
    }
  })
  await Promise.all(workers)
  return results
}
