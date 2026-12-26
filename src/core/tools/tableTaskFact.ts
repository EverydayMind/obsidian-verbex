import { L } from '../../i18n/modelText'
import type { LineRange } from '../../runstate/changedLines'

import { blockAt, tableAt } from './markdownLines'

// A cell that opens with a box. One at the start of the line is a list line, and so a task.
const BOXED_CELL = /(?<!\\)\|\s*[-*+] \[.\]\s/g
const ANY_BOX = /[-*+] \[.\](?=\s)/g
const boxes = (line: string) => line.match(BOXED_CELL)?.length ?? 0

// Where a write call carries it. The rest names a place: a path, the line to write below, the text to replace.
const NEW_TEXT =
  /^(?:content|text|add_lines|set|summary|new_?(?:string|str|text|content|lines?))$/i

/** The new text of a write call. */
export function writtenText(args = '{}'): string {
  const texts: string[] = []
  const collect = (value: unknown, taken: boolean): void => {
    if (typeof value === 'string') {
      if (taken) texts.push(value)
    } else if (value && typeof value === 'object')
      for (const [key, inner] of Object.entries(value))
        collect(inner, taken || NEW_TEXT.test(key))
  }
  try {
    collect(JSON.parse(args), false)
  } catch {
    return ''
  }
  return texts.join('\n')
}

/** Whether the new text can make such a cell at all, before the note is read. An edit may put a box into a cell alone. */
export const mayBoxCells = (written: string, edit: boolean): boolean =>
  boxes(written) > 0 || (edit && /^\s*[-*+] \[.\]\s/m.test(written))

/**
 * Obsidian makes a task only of a list line: a box in a table cell is plain text that
 * nobody can tick and no task query finds. A model that puts its tasks into a table
 * tells the user that they are in, so the save result says it.
 */
export function tableTaskFact(
  note: string,
  written: string,
  changed?: LineRange,
): string | undefined {
  const lines = note.split(/\r?\n/)
  const own = new Set(written.split(/\r?\n/).map((line) => line.trim()))
  const rows = lines.flatMap((line, i) =>
    boxes(line) &&
    (changed
      ? changed.from <= i + 1 && i + 1 <= changed.to
      : own.has(line.trim())) &&
    !blockAt(lines, i) &&
    tableAt(lines, i)
      ? [i + 1]
      : [],
  )
  if (!rows.length) return undefined
  const [first, last] = [rows[0], rows[rows.length - 1]]
  // A cell of its own is put into a row that may hold boxes already.
  const count = Math.min(
    rows.reduce((sum, row) => sum + boxes(lines[row - 1]), 0),
    written.match(ANY_BOX)?.length ?? Infinity,
  )
  if (count === 1)
    return L({
      ko: `표 칸 안에 적은 '- [ ]' 1개(${first}번째 줄)는 체크할 수 없는 글자로 보이고, 할 일을 모으는 기능에도 잡히지 않습니다. 할 일로 쓰려면 표 밖에 '- [ ] …' 목록 줄로 적으십시오.`,
      en: `The '- [ ]' written in a table cell (line ${first}) shows as plain text that cannot be ticked, and no list of tasks finds it. To make it a task, write it outside the table as a list line: '- [ ] …'.`,
    })
  return L({
    ko: `표 칸 안에 적은 '- [ ]' ${count}개(${first === last ? first : `${first}~${last}`}번째 줄)는 체크할 수 없는 글자로 보이고, 할 일을 모으는 기능에도 잡히지 않습니다. 할 일로 쓰려면 표 밖에 '- [ ] …' 목록 줄로 적으십시오.`,
    en: `The ${count} '- [ ]' written in table cells (${first === last ? `line ${first}` : `lines ${first} to ${last}`}) show as plain text that cannot be ticked, and no list of tasks finds them. To make them tasks, write them outside the table as list lines: '- [ ] …'.`,
  })
}
