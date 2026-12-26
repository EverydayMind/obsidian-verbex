/**
 * Where an old_string that was not found stops matching the file. A long block
 * is often copied right but for one line, and "not found" alone does not say which.
 */
const SHOWN = 80
// Lines compared at most, for a file that repeats the first line thousands of times.
const BUDGET = 200_000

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
  if (start < 0 || same >= old.length) return ''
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
