import { editDistance } from '../../utils/editDistance'

/**
 * Where an old_string that was not found stops matching the file. A long block
 * is often copied right but for one line, and "not found" alone does not say which.
 */
const SHOWN = 80
// Lines compared at most, for a file that repeats the first line thousands of times.
const BUDGET = 200_000
// Character pairs compared at most in search of a line that is almost the same.
const CLOSE_BUDGET = 2_000_000

/** Both lines from a little before the first character that differs. */
function around(actual: string, given: string): [string, string] {
  let same = 0
  while (same < actual.length && actual[same] === given[same]) same += 1
  const from = same > SHOWN / 2 ? same - SHOWN / 4 : 0
  return [actual, given].map((line) => {
    const part = line.slice(from, from + SHOWN)
    return JSON.stringify(
      `${from ? '…' : ''}${part}${from + SHOWN < line.length ? '…' : ''}`,
    )
  }) as [string, string]
}

/** Says which line is almost the first line of old_string, copied with a slip. */
function closeLine(file: readonly string[], wanted: string): string {
  let best = { at: -1, distance: Math.floor(wanted.length / 4) + 1 }
  let compared = 0
  file.forEach((line, at) => {
    if (Math.abs(line.length - wanted.length) >= best.distance) return
    const pairs = line.length * wanted.length
    if (compared + pairs > CLOSE_BUDGET) return
    compared += pairs
    const distance = editDistance(line, wanted)
    if (distance < best.distance) best = { at, distance }
  })
  if (best.at < 0) return ''
  const [actual, given] = around(file[best.at], wanted)
  return ` No line is the same as the first line of old_string, but line ${best.at + 1} is close: the file has ${actual} where old_string has ${given}. If that is the line you mean, copy it as it is in the file and call again.`
}

export function oldStringMismatch(text: string, wanted: string): string {
  const file = text.split(/\r?\n/)
  if (file.at(-1) === '') file.pop()
  const old = wanted.split(/\r?\n/)
  const first = old[0].trim()
  if (!first) return ''
  let best = { start: -1, same: -1 }
  let compared = 0
  file.forEach((line, start) => {
    // The first line may start in the middle of a line of the file.
    const exact = old.length > 1 ? line.endsWith(old[0]) : line.includes(old[0])
    if (!exact && line.trim() !== first) return
    let same = exact ? 1 : 0
    if (exact && compared < BUDGET)
      while (same < old.length && file[start + same] === old[same]) same += 1
    compared += same
    if (same > best.same) best = { start, same }
  })
  const { start, same } = best
  if (start < 0) return closeLine(file, old[0])
  if (same >= old.length) return ''
  const at = start + same
  const matched = !same
    ? ''
    : same === 1
      ? `Line ${start + 1} of the file matches, but `
      : `It matches the file from line ${start + 1} to line ${at}, but `
  if (at >= file.length)
    return ` ${matched}the file ends there and old_string goes on with ${around('', old[same])[1]}.`
  const [actual, given] = around(file[at], old[same])
  return ` ${matched}line ${at + 1} of the file is ${actual} where old_string has ${given}. Copy that line and the lines after it as they are in the file and call again.`
}
