import {
  OBSERVATION_LIMITS,
  type ObservedProperty,
  type PropertyTally,
  type ValueDistribution,
  type ValueTally,
  atLeast80,
  bucket,
  ranked,
} from './conventionsObservations'
import { compareConventionNames } from './conventionsSchema'

type NamedValue = ValueTally & { label: string }

function variants(values: string[]): string[][] {
  const groups = new Map<string, string[]>()
  for (const name of values)
    bucket(groups, name.toLowerCase().replace(/[\s-]+/g, ''), () => []).push(
      name,
    )
  return [...groups.values()].filter((group) => group.length > 1)
}

function distribution(
  byCount: ValueTally[],
  displayed: NamedValue[],
): ValueDistribution {
  const represented = new Set<ValueTally>(displayed)
  const omittedNotes = new Set<number>()
  for (const value of byCount) {
    if (represented.has(value)) continue
    for (const note of value.notes) omittedNotes.add(note)
  }
  return {
    values: displayed.map(({ label, notes, folders }) => ({
      name: label,
      count: notes.length,
      folders: ranked(folders).slice(0, 3),
    })),
    otherValues: byCount.length - displayed.length,
    otherNotes: omittedNotes.size,
  }
}

export function observedProperty(
  key: string,
  tally: PropertyTally,
  inFolder: boolean,
): ObservedProperty {
  const byCount = [...tally.values.values()].sort(
    (a, b) =>
      b.notes.length - a.notes.length ||
      compareConventionNames(a.label ?? '', b.label ?? ''),
  )
  const best = byCount[0]
  const shape = ranked(tally.shapes).find(({ count }) =>
    atLeast80(count, tally.noteCount),
  )?.name
  const linkCount = tally.shapes.get('link') ?? 0
  const enumeration =
    tally.enumeration &&
    byCount.length > 0 &&
    byCount.length <= OBSERVATION_LIMITS.enumValues
  const repeated =
    enumeration || (!inFolder && tally.textOrBoolean)
      ? byCount.filter(
          (entry): entry is NamedValue =>
            entry.notes.length >= 2 && entry.label !== undefined,
        )
      : []
  // The focused property read can show a wider distribution without changing
  // what the automatic prompt or folder profiles consider enumerations.
  const globalDetail =
    !inFolder && tally.textOrBoolean && !enumeration
      ? { detail: distribution(byCount, repeated.slice(0, 30)) }
      : {}
  return {
    key,
    noteCount: tally.noteCount,
    dominantValue:
      shape !== 'link' &&
      best &&
      best.notes.length >= 3 &&
      atLeast80(best.notes.length, tally.noteCount)
        ? best.label
        : undefined,
    shape: shape === 'other' || shape === 'text' ? undefined : shape,
    linkFolders:
      shape === 'link'
        ? ranked(tally.links)
            .slice(0, 2)
            .map((entry) => ({
              ...entry,
              percent: Math.round((entry.count / linkCount) * 100),
            }))
        : [],
    enumeration,
    ...(enumeration
      ? distribution(
          byCount,
          inFolder
            ? repeated.slice(0, OBSERVATION_LIMITS.folderValues)
            : repeated,
        )
      : { values: [], otherValues: 0, otherNotes: 0 }),
    ...globalDetail,
    variants:
      inFolder || !enumeration
        ? []
        : variants(repeated.map(({ label }) => label)),
  }
}
