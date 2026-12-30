import { L } from '../../i18n/modelText'

import type { GridTable } from './gridTable'

const clip = (text: string) => text.slice(0, 200)

/** What the grid rules did to a table, for a reader of its values. */
export function gridNotes(table: GridTable): string[] {
  const notes: string[] = []
  const row = table.headerRow
  if (table.headerMoved)
    notes.push(
      L({
        ko: `머리글은 ${row}행으로 읽었다.`,
        en: `Row ${row} was read as the header.`,
      }),
    )
  if (table.above.length) {
    const text = table.above.slice(0, 5).map(clip).join(' / ')
    notes.push(
      L({
        ko: `머리글 위의 줄은 표에서 뺐다: ${text}`,
        en: `The lines above the header are not in the table: ${text}`,
      }),
    )
  }
  if (table.joined)
    notes.push(
      L({
        ko: `두 줄 머리글을 합쳐 이름 ${table.joined}개를 만들었다(위 이름 뒤에 아래 이름).`,
        en: `${table.joined} column names were joined from two header rows (upper name, then lower name).`,
      }),
    )
  if (table.filled)
    notes.push(
      L({
        ko: `세로로 합친 칸의 글자를 ${table.filled}칸에 되풀이했다. 합친 칸의 수는 첫 행에만 있다.`,
        en: `The text of vertically merged cells was repeated into ${table.filled} cells. A merged number is only in its first row.`,
      }),
    )
  if (table.mergesUnknown)
    notes.push(
      L({
        ko: '병합 칸의 위치를 받지 못해 합친 칸을 채우지 않았다.',
        en: 'The places of merged cells are unknown, so merged cells were not filled.',
      }),
    )
  return notes
}
