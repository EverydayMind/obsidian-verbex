import { taskDays } from '../vault-facts/taskDays'
import { taskDueDate } from '../vault-facts/taskDueDate'

const cell = (value: string) =>
  value.replace(/\|/g, '\\|').replace(/\r\n|[\r\n]/g, ' ')

/** The header names the status, so rows that are all open need no checkbox. */
export const taskText = (line: string, status: string) =>
  status === 'open'
    ? line.replace(/^[\s>]*(?:[-*+]|\d+[.)])\s+\[ \]\s*/, '')
    : line

export function taskExportRow(
  path: string,
  line: number,
  text: string,
  mark: string,
  asOf: string,
) {
  const slash = path.lastIndexOf('/')
  const folder = slash < 0 ? '' : path.slice(0, slash)
  const due = taskDueDate(text)
  const date = due === 'invalid' ? undefined : due
  const cells = [
    folder,
    `[[${path.replace(/\.md$/i, '')}]]`,
    String(line + 1),
    text,
    date ?? '',
    taskDays(due, mark, asOf),
  ]
  return {
    folder,
    date: date ?? '~',
    path,
    line,
    table: `| ${cells.map(cell).join(' | ')} |`,
  }
}

type Row = ReturnType<typeof taskExportRow>
export function sortTaskExportRows(rows: Row[], sortBy: unknown) {
  return rows.sort(
    (a, b) =>
      (sortBy === 'due' ? 0 : a.folder.localeCompare(b.folder, 'ko')) ||
      (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) ||
      a.path.localeCompare(b.path, 'ko') ||
      a.line - b.line,
  )
}
