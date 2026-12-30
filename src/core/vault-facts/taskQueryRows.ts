import { taskAsOfText, taskDays } from './taskDays'
import { taskDueDate } from './taskDueDate'
import { type TaskEntry, taskEntryReader } from './taskQueryEntries'

type Row = { entry: TaskEntry; heading: string; label: string }
const ROW_TEXT_LIMIT = 300
const DAYS_SUFFIX_BUDGET = 50
const PAGE_LIMIT = 11950
const cut = (text: string) =>
  text.length > ROW_TEXT_LIMIT ? `${text.slice(0, ROW_TEXT_LIMIT - 1)}…` : text

export async function renderTaskQueryRows(
  rows: Row[],
  headingText: string,
  asOf: string,
  check: () => void,
) {
  let last: string | undefined
  let body = ''
  let returned = 0
  let showAsOf = false
  const read = taskEntryReader(check)
  for (const { entry, heading, label } of rows) {
    const start = `${last === heading ? '' : `\n${heading}`}\n${label}L${entry.line + 1} `
    const available =
      PAGE_LIMIT - headingText.length - body.length - start.length
    // Leave room for a full row before reading a new note.
    const unread = entry.text === undefined && last !== heading
    if (
      returned &&
      available < (unread ? ROW_TEXT_LIMIT + DAYS_SUFFIX_BUDGET : 0)
    )
      break
    const original = await read(entry)
    const display = cut(original)
    const due = taskDueDate(original)
    const suffixBudget =
      due !== undefined && entry.mark === ' ' ? DAYS_SUFFIX_BUDGET : 0
    if (returned && available < display.length + suffixBudget) break
    const days = taskDays(due, entry.mark, asOf)
    body += start + display + (days ? ` ← [${days}]` : '')
    last = heading
    returned++
    showAsOf ||= due !== undefined && due !== 'invalid'
  }
  check()
  const text = headingText + (showAsOf ? `\n${taskAsOfText(asOf)}` : '') + body
  return { text, returned }
}
