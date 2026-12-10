import type {
  ChangeDesc,
  EditorSelection,
  Transaction,
} from '@codemirror/state'

export function compositionChange(
  transactions: readonly Transaction[],
  changes: ChangeDesc,
): { from: number; to: number } | null {
  if (!transactions.some((tr) => tr.isUserEvent('input.type.compose')))
    return null
  let from = Infinity,
    to = -Infinity
  changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    from = Math.min(from, fromB)
    to = Math.max(to, toB)
  })
  return Number.isFinite(from) ? { from, to } : null
}

export function rewritesSameText(tr: Transaction): boolean {
  let same = tr.docChanged && tr.isUserEvent('input.type.compose')
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    if (tr.startState.doc.sliceString(fromA, toA) !== inserted.toString())
      same = false
  })
  return same
}

export function resolvePauseCursor(input: {
  selection: EditorSelection
  composeChange: { from: number; to: number } | null
}): number | null {
  const { selection, composeChange } = input
  if (selection.ranges.length !== 1) return null
  const main = selection.main
  if (main.empty) return main.head
  return composeChange &&
    composeChange.from <= main.from &&
    main.to <= composeChange.to
    ? main.to
    : null
}

export function caretStillAt(
  selection: EditorSelection,
  remembered: EditorSelection,
  cursor: number,
): boolean {
  return (
    selection.eq(remembered) ||
    (selection.ranges.length === 1 &&
      selection.main.empty &&
      selection.main.head === cursor)
  )
}

type ShownEntry = { path: string; from: number; to: number }

export class ShownAutoSuggestions {
  private entries: ShownEntry[] = []

  record(entries: readonly ShownEntry[]): void {
    for (const entry of entries) {
      if (!this.has(entry.path, entry.from, entry.to))
        this.entries.push({ ...entry })
    }
    if (this.entries.length > 32)
      this.entries.splice(0, this.entries.length - 32)
  }

  has(path: string, from: number, to: number): boolean {
    return this.entries.some(
      (entry) => entry.path === path && entry.from === from && entry.to === to,
    )
  }

  mapChanges(changes: ChangeDesc): void {
    this.entries = this.entries.flatMap((entry) => {
      let changed = false
      changes.iterChangedRanges((fromA, toA) => {
        if (
          (fromA < entry.to && toA > entry.from) ||
          (fromA === toA && entry.from < fromA && fromA < entry.to)
        )
          changed = true
      })
      if (changed) return []
      const from = changes.mapPos(entry.from, 1)
      const to = changes.mapPos(entry.to, -1)
      return from < to ? [{ ...entry, from, to }] : []
    })
  }

  clear(): void {
    this.entries = []
  }
}
