import { compactedDisclosure } from '../../context/compaction'
import { isAiPrivatePath } from '../../security/aiPrivatePaths'
import type { ConnectorDisclosure } from '../../types/llm/request'
import type { ToolCallRequest } from '../../types/tool-call.types'
import { tokenCountPlainText } from '../../utils/llm/token'
import type { DigestInput } from '../large-document/readPageStep'
import { chatMessageBudget, gatedChatStep } from '../llm/budgetGate'
import type { ChatStepResult } from '../llm/chatStep'
import type { AgentToolOutcome } from '../llm/toolOutcome'
import { TOOL_REGISTRY, canonicalToolName } from '../tools/toolDefinitions'

import type { DraftCheckKind } from './draftCheckKinds'
import { draftCheckMessages, reportPlacesTool } from './draftCheckRequest'
import {
  type DraftCheckResult,
  draftCheckLead,
  draftCheckText,
  selectPlaces,
} from './draftCheckText'
import {
  type DraftPlace,
  bare,
  distinctPlaces,
  holdsQuote,
  parsePlaces,
  unclippedSourceQuote,
  withoutLines,
} from './draftPlaces'

/** The note as saved, and once more after the model changed it. */
const CHECKS_PER_NOTE = 2
const CHECKS_PER_TURN = 4
/**
 * What must not go outside is asked again with the lines found so far taken
 * out, up to so many times in the first check and in the second. In the second,
 * a third question named only lines that were right.
 */
const INTERNAL_PASSES = [3, 2]
const MAX_SOURCE_TOKENS = 60_000
/** Room for the question and the tool besides the draft and the sources. */
const REQUEST_TOKENS = 1_500

type Source = {
  text: string
  tokens: number
  found: boolean
  paths: readonly string[]
  disclosure?: ConnectorDisclosure
}
type SourceCandidate = Omit<Source, 'tokens'> & { tokens?: number }
type Leak = {
  place: DraftPlace
  lines: readonly string[]
  /** The quote runs over several lines, so none of them says it alone. */
  together: boolean
}
type OmittedPlace = {
  kind: DraftCheckKind
  quote: string
  lines: readonly string[]
}
type NoteNotice = 'too_large' | 'turn_limit' | 'unreadable'
type CheckedNote = {
  checks: number
  /** The note when it was last checked. */
  draft?: string
  /** The lines named so far, each with the kind it was named for. */
  named: ReadonlyMap<string, ReadonlySet<DraftCheckKind>>
  /** Places named for `internal` the first time that question was asked. */
  leaks: readonly Leak[]
  /** Places omitted due to count or character caps, remembered for the next check. */
  omitted: readonly OmittedPlace[]
  /** Per-note notices already appended once; never repeated even after a later check. */
  notices: Set<NoteNotice>
}

export type DraftCheckerOptions = {
  kinds: readonly DraftCheckKind[]
  request: string
  /** Vault text that came with the request, for a turn that read nothing. */
  attached: () => { text: string; disclosure?: ConnectorDisclosure } | undefined
  input: DigestInput
  readNote: (path: string) => Promise<string | undefined>
  /** Tools whose results are kept out of the saved conversation. */
  isPrivateTool: (name: string) => boolean
  addUsage: (result: ChatStepResult) => void
  onStart?: (path: string) => void
}

export type DraftChecker = (
  calls: readonly ToolCallRequest[],
  outcomes: AgentToolOutcome[],
) => Promise<AgentToolOutcome[]>

/**
 * Compares a note the model has just written with what it read in this turn,
 * and adds the places that may be wrong to the result of the save. The save
 * stands whatever is found, and the model decides what to change. It takes the
 * results as the model will get them, and never throws: a note that was saved
 * has to be reported even if the check fails or the user stops.
 */
export function createDraftChecker(
  options: DraftCheckerOptions,
): DraftChecker | undefined {
  if (!options.kinds.length) return undefined
  const sources: Source[] = []
  const notes = new Map<string, CheckedNote>()
  let checks = 0
  const stopped = () => options.input.options?.signal?.aborted === true

  const noticeOnce = (
    note: CheckedNote,
    outcome: AgentToolOutcome,
    path: string,
    state: NoteNotice,
  ): AgentToolOutcome => {
    if (note.notices.has(state)) return outcome
    note.notices.add(state)
    return withText(outcome, path, '', { state })
  }

  const checkNote = async (
    path: string,
    note: CheckedNote,
    outcome: AgentToolOutcome,
  ): Promise<AgentToolOutcome> => {
    // What the model wrote in this turn is no source for it.
    const read = sources.filter(
      ({ paths }) => !paths.length || paths.some((one) => !notes.has(one)),
    )
    let draft: string | undefined
    try {
      draft = await options.readNote(path)
    } catch (error) {
      warn('read', error)
      return !stopped() && eligibleSources(options, read).length
        ? noticeOnce(note, outcome, path, 'unreadable')
        : outcome
    }
    if (stopped()) return outcome
    if (draft === undefined)
      return eligibleSources(options, read).length
        ? noticeOnce(note, outcome, path, 'unreadable')
        : outcome
    if (!draft.trim() || draft === note.draft) return outcome
    const candidates = eligibleSources(options, read)
    if (!candidates.length) return outcome
    if (checks >= CHECKS_PER_TURN)
      return note.checks === 0
        ? noticeOnce(note, outcome, path, 'turn_limit')
        : outcome
    const material = await fitSources(options, candidates, draft)
    if (stopped()) return outcome
    if (material === 'too_large')
      return noticeOnce(note, outcome, path, 'too_large')
    checks++
    options.onStart?.(path)
    const result = await check(options, draft, material, note.checks)
    if (stopped()) return outcome
    if (result.state !== 'checked')
      return withText(outcome, path, draft, result)
    note.checks++
    const told = sinceLast(result, note, draft)
    if (note.draft === undefined) note.leaks = leaksOf(result.places, draft)
    note.named = namedLines(note.named, told.places, draft)
    note.omitted = nextOmitted(
      note.omitted,
      told.places,
      told.omitted ?? [],
      draft,
    )
    note.draft = draft
    const quoted = material.sources.filter((source) =>
      told.places.some(
        ({ source: quote }) =>
          quote && holdsQuote(source.text, unclippedSourceQuote(quote.text)),
      ),
    )
    const disclosure = mergedDisclosure([
      outcome.disclosure,
      ...quoted.map((source) => source.disclosure),
    ])
    return {
      ...withText(outcome, path, draft, told),
      ...(disclosure ? { disclosure } : {}),
    }
  }

  return async (calls, outcomes) => {
    const saved = new Map<string, number>()
    for (const [index, outcome] of outcomes.entries()) {
      const name = canonicalToolName(calls[index]?.name ?? '')
      if (!options.isPrivateTool(name) && isSource(name, outcome)) {
        const text = `### ${name} ${(calls[index].arguments ?? '').slice(0, 300)}\n${outcome.displayText}`
        sources.push({
          text,
          tokens: await tokenCountPlainText(text),
          found: TOOL_REGISTRY[name]?.evidenceRole === 'discovery',
          paths: [
            ...(outcome.evidence?.paths ?? []),
            ...(outcome.disclosure?.canonicalVaultPaths ?? []),
          ],
          disclosure: outcome.disclosure,
        })
      }
      const path = outcome.changedPath
      if (
        outcome.mutation !== 'applied' ||
        path === undefined ||
        !/\.md$/i.test(path) ||
        isAiPrivatePath(path)
      )
        continue
      if (name === 'write_file' && !notes.has(path))
        notes.set(path, {
          checks: 0,
          named: new Map(),
          leaks: [],
          omitted: [],
          notices: new Set(),
        })
      if (notes.has(path)) saved.set(path, index)
    }
    const results = [...outcomes]
    for (const [path, index] of saved) {
      const note = notes.get(path)
      if (!note || note.checks >= CHECKS_PER_NOTE || stopped()) continue
      try {
        results[index] = await checkNote(path, note, results[index])
      } catch (error) {
        warn('check', error)
      }
    }
    return results
  }
}

const withText = (
  outcome: AgentToolOutcome,
  path: string,
  draft: string,
  result: DraftCheckResult,
): AgentToolOutcome => ({
  ...outcome,
  displayText: `${draftCheckLead(result)}${outcome.displayText}\n${draftCheckText(path, draft, result)}`,
})

function warn(step: string, error: unknown): void {
  console.warn(
    '[Verbex][draft-check]',
    JSON.stringify({
      step,
      status: 'failed',
      errorName: error instanceof Error ? error.name : 'Error',
    }),
  )
}

function isSource(name: string, outcome: AgentToolOutcome): boolean {
  return (
    outcome.status === 'succeeded' &&
    outcome.mutation === 'none' &&
    outcome.mutationScope !== 'provider_session' &&
    !outcome.privateTranscript &&
    !outcome.notExecuted &&
    name !== 'request_tools' &&
    outcome.displayText.trim().length > 0
  )
}

type Material = {
  text: string
  sources: readonly Source[]
  /** Whether search results were left out for want of room. */
  trimmed: boolean
  disclosure?: ConnectorDisclosure
}

function eligibleSources(
  options: DraftCheckerOptions,
  read: readonly Source[],
): SourceCandidate[] {
  const attached = read.length ? undefined : options.attached()
  const raw: SourceCandidate[] = attached?.text.trim()
    ? [
        {
          text: attached.text,
          found: false,
          paths: attached.disclosure?.canonicalVaultPaths ?? [],
          disclosure: attached.disclosure,
        },
      ]
    : [...read]
  return raw.filter((source) => !source.paths.some(isAiPrivatePath))
}

/** What was read comes first; what a search found gives way when there is no room. */
async function fitSources(
  options: DraftCheckerOptions,
  candidates: readonly SourceCandidate[],
  draft: string,
): Promise<Material | 'too_large'> {
  const all: Source[] = []
  for (const candidate of candidates) {
    all.push({
      ...candidate,
      tokens: candidate.tokens ?? (await tokenCountPlainText(candidate.text)),
    })
  }
  const room = Math.min(
    MAX_SOURCE_TOKENS,
    chatMessageBudget(options.input.inputBudget ?? 8000, 0) -
      (await tokenCountPlainText(draft)) -
      (await tokenCountPlainText(options.request)) -
      REQUEST_TOKENS,
  )
  const count = all.length
  let total = all.reduce((sum, source) => sum + source.tokens, 0)
  for (let i = 0; total > room && i < all.length; )
    if (all[i].found) total -= all.splice(i, 1)[0].tokens
    else i++
  if (!all.length || total > room) return 'too_large'
  return {
    text: all.map((source) => source.text).join('\n\n'),
    sources: all,
    trimmed: all.length < count,
    disclosure: mergedDisclosure(all.map((source) => source.disclosure)),
  }
}

function mergedDisclosure(
  all: readonly (ConnectorDisclosure | undefined)[],
): ConnectorDisclosure | undefined {
  const present = all.filter((disclosure) => disclosure !== undefined)
  return present.length < 2
    ? present[0]
    : compactedDisclosure(
        present.map((disclosure) => ({
          role: 'tool',
          content: '',
          disclosure,
        })),
        'draft-check',
      )
}

async function check(
  options: DraftCheckerOptions,
  draft: string,
  material: Material,
  earlier: number,
): Promise<DraftCheckResult> {
  const found = await Promise.all(
    options.kinds.map(async (kind) => {
      const places: DraftPlace[] = []
      const passes = kind === 'internal' ? INTERNAL_PASSES[earlier] : 1
      for (let pass = 0; pass < passes; pass++) {
        const rest = withoutLines(
          draft,
          places.flatMap((place) => place.lines),
        )
        const more = await ask(options, kind, rest, material)
        // The first reply decides whether this question was answered at all.
        if (!more)
          return pass
            ? {
                places,
                partial: options.input.options?.signal?.aborted !== true,
              }
            : { places: undefined, partial: false }
        if (!more.length) break
        places.push(...more.map((place) => ({ ...place, first: !pass })))
      }
      return { places, partial: false }
    }),
  )
  const unanswered = options.kinds.filter((_, index) => !found[index].places)
  const partial = options.kinds.filter((_, index) => found[index].partial)
  return unanswered.length === found.length
    ? { state: 'failed' }
    : {
        state: 'checked',
        places: distinctPlaces(found.flatMap((one) => one.places ?? [])),
        unanswered,
        ...(partial.length ? { partial } : {}),
        trimmed: material.trimmed,
      }
}

async function ask(
  { input, request, addUsage }: DraftCheckerOptions,
  kind: DraftCheckKind,
  draft: string,
  material: Material,
): Promise<DraftPlace[] | undefined> {
  if (input.options?.signal?.aborted) return undefined
  try {
    const reply = await gatedChatStep({
      ...input,
      requiredBlocks: draftCheckMessages({
        kind,
        request,
        draft,
        sources: material.text,
        disclosure: material.disclosure,
      }),
      tools: [reportPlacesTool(kind)],
    })
    addUsage(reply)
    return parsePlaces(reply, kind, draft, material.text)
  } catch (error) {
    if (!input.options?.signal?.aborted) warn(kind, error)
    return undefined
  }
}

/**
 * The second check speaks only of what changed: a line that stood there before
 * and was not named is left alone, and one that was named is counted. What must
 * not go outside is named wherever it stands. A line that disclosed it from the
 * start is named until it is gone, also when this reading missed it: told only
 * that some lines are unchanged, a model left the plainest one, and an edit
 * that failed left another. What was named after lines had been taken out is
 * less often right and is only counted.
 */
function sinceLast(
  result: Extract<DraftCheckResult, { state: 'checked' }>,
  note: CheckedNote,
  draft: string,
): Extract<DraftCheckResult, { state: 'checked' }> {
  if (note.draft === undefined) {
    const { shown, omitted } = selectPlaces(result.places, draft, note.named)
    return {
      ...result,
      places: shown,
      ...(omitted.length ? { omitted } : {}),
    }
  }
  const now = draft.split(/\r?\n/)
  const count = (lines: readonly string[], line: string) =>
    lines.filter((one) => one === line).length
  const before = note.draft.split(/\r?\n/)
  // A line that now stands there once more than before was added.
  const added = (line: string) => count(now, line) > count(before, line)
  const left = note.leaks.flatMap(({ place, lines, together }) => {
    if (together && !lines.every((line) => now.includes(line))) return []
    const at = now.flatMap((line, i) => (lines.includes(line) ? [i + 1] : []))
    return at.length ? [{ ...place, lines: at }] : []
  })
  const again = new Set(left.flatMap((place) => place.lines))
  const candidates = [
    ...left,
    ...result.places.filter((place) => {
      const lines = place.lines.map((line) => now[line - 1])
      const wasOmitted = matchesOmitted(place, lines, note.omitted)
      if (place.kind !== 'internal') return lines.some(added) || wasOmitted
      return place.lines.some(
        (line, i) =>
          !again.has(line) &&
          (added(lines[i]) ||
            wasOmitted ||
            !note.named.get(lines[i])?.has('internal')),
      )
    }),
  ]
  const { shown, omitted } = selectPlaces(
    candidates,
    draft,
    note.named,
    (place, placeLines) => matchesOmitted(place, placeLines, note.omitted),
  )
  return {
    ...result,
    kept: [...note.named.keys()].filter((line) => now.includes(line)).length,
    places: shown,
    ...(omitted.length ? { omitted } : {}),
  }
}

function omittedEntry(
  place: DraftPlace,
  lines: readonly string[],
): OmittedPlace {
  return {
    kind: place.kind,
    quote: place.quote,
    lines: [...new Set(place.lines.map((line) => lines[line - 1]))],
  }
}

function sameOmitted(
  entry: OmittedPlace,
  place: DraftPlace,
  placeLines: readonly string[],
): boolean {
  return (
    entry.kind === place.kind &&
    entry.quote.length > 0 &&
    place.quote.length > 0 &&
    (entry.quote.includes(place.quote) || place.quote.includes(entry.quote)) &&
    entry.lines.some((line) => placeLines.includes(line))
  )
}

function matchesOmitted(
  place: DraftPlace,
  placeLines: readonly string[],
  omitted: readonly OmittedPlace[],
): boolean {
  return omitted.some((entry) => sameOmitted(entry, place, placeLines))
}

function nextOmitted(
  before: readonly OmittedPlace[],
  shown: readonly DraftPlace[],
  omitted: readonly DraftPlace[],
  draft: string,
): OmittedPlace[] {
  const lines = draft.split(/\r?\n/)
  const kept = before.filter(
    (entry) =>
      entry.lines.some((line) => lines.includes(line)) &&
      !shown.some((place) =>
        sameOmitted(
          entry,
          place,
          place.lines.map((line) => lines[line - 1]),
        ),
      ),
  )
  const added = omitted.map((place) => omittedEntry(place, lines))
  const seen = new Set<string>()
  return [...kept, ...added].filter((entry) => {
    const key = `${entry.kind}:${entry.quote}:${entry.lines.join('\0')}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function leaksOf(places: readonly DraftPlace[], draft: string): Leak[] {
  const lines = draft.split(/\r?\n/)
  return places
    .filter(({ kind, first }) => kind === 'internal' && first)
    .map((place) => {
      const named = place.lines.map((line) => lines[line - 1])
      return {
        place,
        lines: named,
        together: !named.every((line) => bare(line).includes(place.quote)),
      }
    })
}

function namedLines(
  before: CheckedNote['named'],
  places: readonly DraftPlace[],
  draft: string,
): CheckedNote['named'] {
  const lines = draft.split(/\r?\n/)
  const named = new Map([...before].filter(([line]) => lines.includes(line)))
  for (const { kind, lines: at } of places)
    for (const line of at.map((one) => lines[one - 1]))
      named.set(line, new Set([...(named.get(line) ?? []), kind]))
  return named
}
