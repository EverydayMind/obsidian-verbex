export type RelatedReloadGate = { quietMs: number; maxDeferMs: number }

/** Milliseconds left before a deferred reload must run. 0 = run now. */
export function relatedDeferRemaining(
  now: number,
  deferStartedAt: number,
  maxDeferMs: number,
): number {
  // The clock went backwards: treat it as the deadline.
  if (now < deferStartedAt) return 0
  return Math.max(0, deferStartedAt + maxDeferMs - now)
}

/** 0 = reload now; otherwise how long to wait before checking again. */
export function relatedReloadDelay(input: {
  now: number
  lastInputAt: number | null
  deferStartedAt: number
  gate: RelatedReloadGate
}): number {
  const { now, lastInputAt, deferStartedAt, gate } = input
  const remaining = relatedDeferRemaining(now, deferStartedAt, gate.maxDeferMs)
  if (remaining <= 0) return 0
  if (lastInputAt === null) return 0
  const since = now - lastInputAt
  if (since >= gate.quietMs) return 0
  // A negative `since` means the clock went backwards.
  const wait = since < 0 ? gate.quietMs : gate.quietMs - since
  // The deadline wins over the 50 ms minimum.
  return Math.min(Math.max(wait, 50), remaining)
}
