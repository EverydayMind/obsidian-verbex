import type { SkillReservation } from '../provider/interop/exposureReservations'
import type { TurnRecord } from '../runstate/turnLedger'

/** The turn before this one ended because it ran out of iterations. */
export const ranOut = (
  previousSubmittedTurnId: string | undefined,
  last: TurnRecord | undefined,
): last is TurnRecord =>
  last?.stoppedReason === 'max_iterations' &&
  last.turnId === previousSubmittedTurnId

/** Models write a path as './A.md' or '/A.md' as well. */
const noteKey = (path: string) => path.replace(/^(?:\.?\/)+/, '')

/**
 * Notes that a turn saved last without running the checks that the host named with the save.
 * That line stands in the result of the save, which the next turn no longer sees: a model went
 * on after a stop, checked nothing and answered that the note works.
 */
export function openNoteChecks(
  turn: TurnRecord,
): { path: string; tools: string[] }[] {
  const open = new Map(
    turn.openNoteChecks?.map(({ path, tools }) => [noteKey(path), tools]),
  )
  for (const {
    name,
    status,
    mutation,
    target,
    savedNoteChecks,
  } of turn.toolCalls)
    if (savedNoteChecks)
      open.set(noteKey(savedNoteChecks.path), savedNoteChecks.tools)
    else if (status !== 'succeeded' || target === undefined) continue
    else if (mutation === 'applied') open.delete(noteKey(target))
    else
      open.set(
        noteKey(target),
        (open.get(noteKey(target)) ?? []).filter((tool) => tool !== name),
      )
  return [...open].flatMap(([path, tools]) =>
    tools.length ? [{ path, tools }] : [],
  )
}

/** A turn that goes on takes over what the one before left open: a second stop must not lose it. */
export function inheritNoteChecks(
  turn: TurnRecord,
  previousSubmittedTurnId: string | undefined,
  last: TurnRecord | undefined,
): void {
  if (!turn.bareContinuation || !ranOut(previousSubmittedTurnId, last)) return
  const open = openNoteChecks(last)
  if (open.length) turn.openNoteChecks = open
}

/** Keeps those checks in the request of the turn that goes on. */
export function openCheckReservations(
  previousSubmittedTurnId: string | undefined,
  last: TurnRecord | undefined,
): SkillReservation[] {
  if (!ranOut(previousSubmittedTurnId, last)) return []
  const tools = openNoteChecks(last).flatMap((note) => note.tools)
  return tools.length ? [{ skill: '', tools: [...new Set(tools)] }] : []
}
