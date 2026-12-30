import { modelMarker } from '../../i18n/modelMarkers'
import { L } from '../../i18n/modelText'

import type { ChartRowScope } from './chartRows'
import type { OddRows, TableComparison } from './compareTables'
import { type SourceTable, isColumnLetter } from './readTables'

/** `unread`: the first and last row of the sheet below the ones that were read. */
export type UnreadRows = readonly [first: number, last: number]
type NamedTable = {
  path: string
  table: SourceTable
  unread?: UnreadRows
  scope?: ChartRowScope
}

const rowRange = ([first, last]: UnreadRows) =>
  first === last ? `${last}` : `${first}~${last}`

/** A caution beside the list was not kept to: rows in the unread part were reported as missing. */
function unfinished(name: string, { unread }: NamedTable): string {
  if (!unread) return ''
  const rows = rowRange(unread)
  return L({
    ko: `${name}의 ${rows}행을 읽지 않아 아직 다 견주지 못했습니다. ${name}를 같은 열로 ${unread[1]}행까지 읽으면 끝까지 견준 결과가 나옵니다. `,
    en: `The comparison is not finished: row ${rows} of ${name} was not read. Read ${name} down to row ${unread[1]} in the same columns to get the whole result. `,
  })
}

function columnName(headers: string[], index: number): string {
  const header = headers[index]
  if (!header)
    return L({ ko: `${index + 1}번째 열`, en: `column ${index + 1}` })
  return isColumnLetter(headers, index)
    ? L({ ko: `${header}열`, en: `column ${header}` })
    : header
}

const cellText = (value: string) => value || L({ ko: '(빈칸)', en: '(blank)' })
const none = () => L({ ko: '없음', en: 'none' })

function branch(prefix: string, items: string[], separator: string): string {
  if (!items.length) return prefix + none()
  const limit = 3000
  const full = items.join(separator)
  if (prefix.length + full.length <= limit) return prefix + full
  let text = prefix
  let i = 0
  const more = (count: number, first: boolean) =>
    (first ? '' : separator) +
    L({ ko: `외 ${count}건`, en: `and ${count} more` })
  for (; i < items.length; i++) {
    const part = (i ? separator : '') + items[i]
    if (
      text.length + part.length + more(items.length - i - 1, false).length >
      limit
    )
      break
    text += part
  }
  return text + more(items.length - i, i === 0)
}

const LONGEST_VALUE = 60
const MOST_ODD_COLUMNS = 2
const quoted = (value: string) =>
  value
    ? `'${value.length > LONGEST_VALUE ? value.slice(0, LONGEST_VALUE) + '…' : value}'`
    : cellText(value)

function oddText({ table }: NamedTable, odd: OddRows): string {
  const { side, rows, usualRows } = odd
  const column = columnName(table.header, odd.column)
  const usual = quoted(odd.usual)
  const others = odd.others
    .map(
      ({ key, value, inBoth }) =>
        cellText(key) +
        (inBoth
          ? L({ ko: '(두 표에 모두 있음)', en: ' (in both tables)' })
          : '') +
        ` ${quoted(value)}`,
    )
    .join(', ')
  const blank = odd.blankRows
    ? L({
        ko: `, 빈칸이 ${odd.blankRows}행`,
        en: `, ${odd.blankRows} are blank`,
      })
    : ''
  return L({
    ko: `- 견주지 않은 열 ${side}의 ${column}: ${rows}행 가운데 ${usualRows}행이 ${usual}${blank}, 다른 값은 ${others}.`,
    en: `- Not compared, ${column} of ${side}: ${usualRows} of ${rows} rows have ${usual}${blank}; other values: ${others}.`,
  })
}

function describe({ path, table, scope }: NamedTable): string {
  const header = table.header
    .map((_, i) => columnName(table.header, i))
    .join('·')
  const rows = table.rows.length
  const source = scope?.tableNumber
    ? L({
        ko: `\`${path}\`의 ${scope.tableNumber}번 표`,
        en: `table ${scope.tableNumber} in \`${path}\``,
      })
    : L({ ko: `\`${path}\`의 표`, en: `the table in \`${path}\`` })
  if (scope?.filter.length) {
    const filter = scope.filter
      .map(
        ({ column, op, value }) =>
          `${column} ${op === 'eq' ? '=' : op} ${value}`,
      )
      .join(' · ')
    return L({
      ko: `${source}에서 고른 ${rows}행(${filter}), 열 ${header}`,
      en: `the ${rows} selected rows (${filter}) from ${source}, columns ${header}`,
    })
  }
  return L({
    ko: `${source}(${header}, ${rows}행)`,
    en: `${source} (${header}, ${rows} rows)`,
  })
}

export function comparisonText(
  a: NamedTable,
  b: NamedTable,
  comparison: TableComparison,
): string {
  const pairName = ([i, j]: [number, number]) => {
    const left = columnName(a.table.header, i)
    const right = columnName(b.table.header, j)
    return left === right ? left : `${left}=${right}`
  }
  const key = pairName(comparison.key)
  const columns = comparison.columns.map(pairName)
  const { onlyA, onlyB, different, duplicates, blank } = comparison
  const rowText = ({ key, values }: TableComparison['onlyA'][number]) =>
    values.length ? `${key}(${values.map(cellText).join(', ')})` : key
  const changes = different.map(
    ({ key, cells }) =>
      `${key}: ${cells
        .map(
          ({ column, a, b }) =>
            `${columns[column]} A ${cellText(a)} / B ${cellText(b)}`,
        )
        .join(', ')}`,
  )
  const other = comparison.paired - different.length
  const differing = onlyA.length + onlyB.length + different.length
  const onlyIn = (
    name: string,
    rows: TableComparison['onlyA'],
    otherName: string,
    { unread, scope }: NamedTable,
  ) =>
    unread && rows.length
      ? L({
          ko: `- ${name}에만 있음: 아직 정할 수 없습니다. ${otherName}의 ${rowRange(unread)}행을 읽지 않았고, ${name}의 ${rows.length}행이 거기 있을 수 있습니다.`,
          en: `- Only in ${name}: not known yet. Row ${rowRange(unread)} of ${otherName} was not read, and ${rows.length} rows of ${name} can be there.`,
        })
      : branch(
          scope?.filter.length
            ? L({
                ko: `- ${name}의 ${rows.length}행은 ${otherName}에서 고른 행에 없음: `,
                en: `- ${rows.length} rows in ${name} are not among the selected rows in ${otherName}: `,
              })
            : L({
                ko: `- ${name}에만 있음 ${rows.length}: `,
                en: `- Only in ${name} ${rows.length}: `,
              }),
          rows.map(rowText),
          '; ',
        )
  return [
    modelMarker('harnessFact') +
      ' ' +
      unfinished('A', a) +
      unfinished('B', b) +
      L({
        ko: `이 표를 이번 요청에서 앞서 읽은 표와 '${key}'의 글자가 같은 행끼리 짝지어 글자 그대로 견준 결과입니다. 견준 열은 눈으로 다시 견주지 않아도 됩니다.`,
        en: `This table was compared, character by character, with a table read earlier in this request; rows with the same '${key}' were paired. The compared columns need no second check by eye.`,
      }),
    `A = ${describe(a)}, B = ${describe(b)}. ` +
      L({
        ko: `견준 열: ${columns.join(', ') || none()}.`,
        en: `Compared columns: ${columns.join(', ') || none()}.`,
      }),
    onlyIn('A', onlyA, 'B', b),
    onlyIn('B', onlyB, 'A', a),
    branch(
      L({
        ko: `- 값이 다름 ${different.length}: `,
        en: `- Different values ${different.length}: `,
      }),
      changes,
      '; ',
    ),
    // The sum is given: a model that added the three up itself reported 12 for 9.
    !a.unread &&
      !b.unread &&
      differing > 0 &&
      L({
        ko: `- 서로 다른 행은 모두 ${differing}행입니다.`,
        en: `- Rows that differ, all together: ${differing}.`,
      }),
    ...(duplicates.length
      ? [
          branch(
            L({
              ko: '- 한 표에 두 번 이상 나와 견주지 않은 값: ',
              en: '- Values skipped because they appear more than once in a table: ',
            }),
            duplicates,
            ', ',
          ),
        ]
      : []),
    blank.some(Boolean) &&
      L({
        ko: `- '${key}' 칸이 비어 있어 견주지 않은 행: A ${blank[0]}, B ${blank[1]}.`,
        en: `- Rows not compared because '${key}' is blank: A ${blank[0]}, B ${blank[1]}.`,
      }),
    other > 0 &&
      (columns.length
        ? L({
            ko: `- 나머지 ${other}행은 견준 열의 값이 모두 같습니다.`,
            en: `- The other ${other} rows have equal values in all compared columns.`,
          })
        : L({
            ko: `- 나머지 ${other}행은 두 표에 모두 있습니다.`,
            en: `- The other ${other} rows appear in both tables.`,
          })),
    ...[a, b].flatMap((named, i) =>
      named.unread
        ? []
        : comparison.odd
            .filter(({ side }) => side === (i ? 'B' : 'A'))
            .slice(0, MOST_ODD_COLUMNS)
            .map((odd) => oddText(named, odd)),
    ),
  ]
    .filter(Boolean)
    .join('\n')
}
