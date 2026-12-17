export * from './tidyScanText'
import * as text from './tidyScanText'

const limited = (heading: string, count: number, limit: number) =>
  heading + (count > limit ? text.displayLimit(limit) : '')

export const missingHeading = (count: number, limit: number) =>
  limited(text.missingLinksHeading(count), count, limit)
export const untypedLimitedHeading = (count: number, limit: number) =>
  limited(text.untypedHeading(count), count, limit)
export const unsafeLimitedHeading = (count: number, limit: number) =>
  limited(text.unsafeHeading(count), count, limit)
export const tasksLimitedHeading = (count: number, limit: number) =>
  limited(text.tasksHeading(count), count, limit)
