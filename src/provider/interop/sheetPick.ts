import {
  type CellRange,
  parseCellRange,
  rangeText,
} from '../../core/tables/sheetValues'
import { L } from '../../i18n/modelText'

import { problem } from './pluginTableCall'

/** `A1:F20`, or several ranges of the same columns: `A1:F1,A50:F90`. */
function parseRanges(text: string): CellRange[] | undefined {
  const ranges = text.split(',').flatMap((part) => parseCellRange(part) ?? [])
  return ranges.length === text.split(',').length ? ranges : undefined
}
export const rangesText = (ranges: CellRange[]) =>
  ranges.map(rangeText).join(',')

/** `sheet`, `sheet!A1:F20`, or a bare range such as `A1:F20`. */
export function parsePick(pick: string | undefined): {
  sheet?: string
  ranges?: CellRange[]
} {
  if (!pick) return {}
  const mark = pick.lastIndexOf('!')
  const unquoted = (name: string) => name.trim().replace(/^'(.*)'$/, '$1')
  const ranges = parseRanges(pick.slice(mark + 1))
  if (mark >= 0 && ranges)
    return { sheet: unquoted(pick.slice(0, mark)), ranges }
  // A sheet can be called A1, and its name can hold a "!".
  return ranges && pick.includes(':') ? { ranges } : { sheet: unquoted(pick) }
}

/** The name of a sheet as a pick that means this sheet. */
export const sheetText = (name: string): string => {
  const { sheet, ranges } = parsePick(name)
  return sheet === name && !ranges ? name : `'${name}'`
}

export function chooseSheet(
  path: string,
  names: string[],
  more: boolean,
  ranges?: CellRange[],
) {
  const list = names.map((name) => JSON.stringify(name)).join(', ')
  const example = `${path}#${sheetText(names[0])}${ranges ? `!${rangesText(ranges)}` : ''}`
  return problem(
    more
      ? L({
          ko: `시트가 많아 값이 있는 시트를 다 알 수 없다. 읽을 시트를 경로 뒤에 #으로 적는다. 예: \`${example}\`. 알려진 시트: ${list} 등`,
          en: `There are too many sheets to know which have values. Name the sheet behind the path with #. Example: \`${example}\`. Known sheets include: ${list}`,
        })
      : L({
          ko: `값이 있는 시트가 여럿이다: ${list}. 읽을 시트를 경로 뒤에 #으로 적는다. 예: \`${example}\``,
          en: `Several sheets have values: ${list}. Name the sheet to read behind the path with #. Example: \`${example}\``,
        }),
  )
}
