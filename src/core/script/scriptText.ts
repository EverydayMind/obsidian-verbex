import { L } from '../../i18n/modelText'

import {
  type Arithmetic,
  type ColumnFact,
  type JoinFact,
  type KeyFact,
  SCRIPT_LIMITS,
  SCRIPT_NAMES,
  type ScriptError,
  type ScriptReply,
  type TableFact,
} from './protocol'
import type { ScriptInput } from './scriptFiles'

const HANGUL = /\p{Script=Hangul}/u
const count = (value: number) => value.toLocaleString('en-US')
const seconds = SCRIPT_LIMITS.milliseconds / 1000
const quoted = (text: string) => JSON.stringify(text)

/** What the call handed over: its program, the files and the folders cut short. */
export type ScriptSource = Pick<ScriptInput, 'files' | 'cut' | 'hosts'> & {
  code: string
}

const tableName = ({ path }: TableFact) =>
  path ?? L({ ko: '글로 만든 표', en: 'table from text' })

function filesLine({ read, tables }: ScriptReply): string {
  if (!read.length) return ''
  const list = read.map((path) => {
    const table = tables.find((item) => item.path === path)
    return table
      ? `${path} ${L({ ko: `${count(table.rows)}행`, en: `(${count(table.rows)} rows)` })}`
      : path
  })
  return L({
    ko: `읽은 파일: ${list.join(', ')}`,
    en: `Files read: ${list.join(', ')}`,
  })
}

function columnText(fact: ColumnFact): string {
  const { name, numbers, blanks, texts, sample, sum } = fact
  const parts = [
    numbers && sum !== undefined
      ? L({ ko: `합 ${sum}`, en: `sum ${sum}` })
      : '',
    blanks
      ? L({ ko: `빈칸 ${count(blanks)}`, en: `${count(blanks)} blank` })
      : '',
    numbers && texts
      ? L({
          ko: `수가 아닌 칸 ${count(texts)}(예: ${quoted(sample ?? '')})`,
          en: `${count(texts)} not a number (e.g. ${quoted(sample ?? '')})`,
        })
      : '',
  ].filter(Boolean)
  return parts.length ? `${name} ${parts.join(', ')}` : ''
}

function tableLines(table: TableFact): string[] {
  const name = tableName(table)
  const columns = table.columns.map(columnText).filter(Boolean)
  const { totals, renamed, uneven, emptyRows } = table
  return [
    columns.length ? `${name}: ${columns.join(' / ')}` : '',
    totals.length
      ? L({
          ko: `${name}: 합계로 보이는 행이 들어 있습니다(${totals.map(({ row, label }) => `${row}번째 행 ${quoted(label)}`).join(', ')}). 더할 때 뺐는지 확인하세요.`,
          en: `${name}: holds rows that look like totals (${totals.map(({ row, label }) => `row ${row} ${quoted(label)}`).join(', ')}). Check that sums leave them out.`,
        })
      : '',
    renamed.length
      ? L({
          ko: `${name}: 머리글이 비었거나 겹쳐서 새로 붙인 열 이름: ${renamed.join(', ')}`,
          en: `${name}: names given to empty or repeated headers: ${renamed.join(', ')}`,
        })
      : '',
    uneven.rows
      ? L({
          ko: `${name}: 칸 수가 머리글과 다른 행이 ${count(uneven.rows)}개 있습니다(처음은 ${uneven.first}번째 행).`,
          en: `${name}: ${count(uneven.rows)} rows have another number of cells than the header (first: row ${uneven.first}).`,
        })
      : '',
    emptyRows
      ? L({
          ko: `${name}: 모든 칸이 빈 행 ${count(emptyRows)}개는 뺐습니다.`,
          en: `${name}: ${count(emptyRows)} rows with nothing but empty cells were left out.`,
        })
      : '',
  ]
}

const headersLine = (tables: readonly TableFact[]): string =>
  tables.length
    ? `${L({ ko: '있는 열', en: 'Columns' })}: ${tables
        .slice(0, 5)
        .map((table) => `${tableName(table)} — ${table.headers.join(', ')}`)
        .join(' / ')}`
    : ''

const keys = ({ count: many, samples }: KeyFact, which: string): string => {
  if (!many) return ''
  const some = samples.join(', ') + (many > samples.length ? ', …' : '')
  return L({
    ko: `${which} ${count(many)}개(${some})`,
    en: `${which}: ${count(many)} (${some})`,
  })
}
function joinLine(fact: JoinFact): string {
  const { both, leftOnly, rightOnly, leftRepeated, rightRepeated } = fact
  const parts = [
    L({
      ko: `양쪽에 있는 키 ${count(both)}개`,
      en: `keys on both sides: ${count(both)}`,
    }),
    keys(leftOnly, L({ ko: '왼쪽에만 있는 키', en: 'only on the left' })),
    keys(rightOnly, L({ ko: '오른쪽에만 있는 키', en: 'only on the right' })),
    keys(
      leftRepeated,
      L({ ko: '왼쪽에서 되풀이된 키', en: 'repeated on the left' }),
    ),
    keys(
      rightRepeated,
      L({ ko: '오른쪽에서 되풀이된 키', en: 'repeated on the right' }),
    ),
    fact.withoutKey
      ? L({
          ko: `키가 빈 행 ${count(fact.withoutKey)}개`,
          en: `rows without a key: ${count(fact.withoutKey)}`,
        })
      : '',
  ].filter(Boolean)
  return `join: ${parts.join(', ')}${
    rightRepeated.count
      ? L({
          ko: '. 오른쪽에서 되풀이된 키의 왼쪽 행은 짝마다 한 번씩 나오므로, 왼쪽 값을 더하면 겹쳐 더해집니다.',
          en: '. A left row whose key is repeated on the right comes once for each pair, so a sum of left values counts it more than once.',
        })
      : ''
  }`
}

function arithmeticLine(arithmetic: Arithmetic): string {
  const { state, noisy, converted, rounded } = arithmetic
  if (state === 'none') return ''
  if (state === 'decimal')
    return L({
      ko: '계산 방식: 십진수 Decimal',
      en: 'Arithmetic: decimal (Decimal)',
    })
  if (state === 'binary') {
    const digits = noisy.length
      ? L({
          ko: '(소수는 유효숫자 15자리로 적음)',
          en: ' (fractions written with 15 digits)',
        })
      : ''
    return L({
      ko: `계산 방식: 이진 부동소수점${digits}. 금액·세금·이자·환산·잔액처럼 끝자리까지 맞아야 하는 값이면 이 결과를 쓰지 말고 Decimal로 다시 계산하세요.`,
      en: `Arithmetic: binary floating point${digits}. If the values must be right to the last digit (money, tax, interest, exchange, balances), do not use this result; calculate them again with Decimal.`,
    })
  }
  const why = [
    converted
      ? L({
          ko: `보통 수로 계산해 끝자리가 어긋난 값 ${count(converted)}개를 Decimal로 바꿨습니다`,
          en: `${count(converted)} values that plain arithmetic had left slightly off were made into Decimal`,
        })
      : '',
    rounded.length
      ? L({
          ko: `보통 수를 ${rounded.map(({ name, count: times }) => `${name}로 ${count(times)}번`).join(', ')} 깎거나 반올림했습니다`,
          en: `plain numbers were rounded by ${rounded.map(({ name, count: times }) => `${name} (${count(times)} times)`).join(', ')}`,
        })
      : '',
    noisy.length
      ? L({
          ko: `결과에서 보통 수로 계산한 값: ${noisy.join(', ')}`,
          en: `Values of the result that came from plain arithmetic: ${noisy.join(', ')}`,
        })
      : '',
  ].filter(Boolean)
  return L({
    ko: `계산 방식: 십진수 Decimal에 이진 부동소수점이 섞였습니다. ${why.join('. ')}. 끝자리까지 맞아야 하는 값이면 그 부분도 Decimal로 계산하세요.`,
    en: `Arithmetic: decimal mixed with binary floating point. ${why.join('. ')}. Values that must be right to the last digit need Decimal there as well.`,
  })
}

/** In JavaScript \w means English letters, so a name in Hangul is never found. */
function lettersLine({ read }: ScriptReply, { code, files }: ScriptSource) {
  if (!/\\[wb]/i.test(code)) return ''
  const other = files.some(
    ({ path, text }) => read.includes(path) && HANGUL.test(text),
  )
  return other
    ? L({
        ko: '정규식의 \\w와 \\b는 영문자와 숫자만 봅니다. 한글까지 찾으려면 [가-힣]이나 \\p{L}(u 플래그)을 쓰세요.',
        en: 'In a regular expression \\w and \\b know only English letters and digits. For Hangul and other letters use \\p{L} with the u flag.',
      })
    : ''
}

function matchedLine({ matched }: ScriptReply): string {
  if (!matched.length) return ''
  const some = matched.map(quoted).join(', ')
  return L({
    ko: `따옴표로 적은 ${some}를 같은 수와 같은 값으로 보았습니다. parseCsv가 주는 수 칸은 글자가 아니라 수입니다.`,
    en: `${some} in quotes counted as equal to the same number. Number cells from parseCsv are numbers, not text.`,
  })
}

/** A file whose reading failed, also when the script caught the error. */
const unreadLines = (
  { unread }: ScriptReply,
  stopped: ScriptError | undefined,
): string[] =>
  unread
    // The error that stopped the script is told above.
    .filter(
      ({ reason }) => !stopped?.message || !reason.startsWith(stopped.message),
    )
    .map(({ path, reason }) =>
      stopped
        ? L({
            ko: `${path}도 읽지 못했습니다. 까닭: ${reason}`,
            en: `${path} could not be read either. Why: ${reason}`,
          })
        : L({
            ko: `${path} 파일을 읽지 못한 채 나온 값입니다. 까닭: ${reason}`,
            en: `This value was made without reading ${path}. Why: ${reason}`,
          }),
    )

/** What a plugin said about the tables that were read. */
const noteLines = (
  { read, tables }: ScriptReply,
  { files, hosts }: ScriptSource,
): string[] =>
  read.flatMap((path) => {
    const host = hosts.get(path)
    if (!host) return []
    const notes = host.notes.map((note) => `${path}: ${note}`)
    if (tables.some((table) => table.path === path)) return notes
    // A script that takes the text apart itself may expect another form.
    const text = files.find((file) => file.path === path)?.text ?? ''
    const first = text.split('\n', 1)[0].slice(0, 120)
    return [
      L({
        ko: `${path}: 표를 CSV 글로 받았습니다. 첫 줄: ${first} — 글을 직접 나누지 말고 parseCsv(readText(${quoted(path)}))로 읽으세요.`,
        en: `${path}: the table came as CSV text. First line: ${first} — do not split the text yourself; read it with parseCsv(readText(${quoted(path)})).`,
      }),
      ...notes,
    ]
  })

/** Tables and other files named in files that the script never read. */
function notReadLine(
  { read, unread }: ScriptReply,
  { files, hosts }: ScriptSource,
): string {
  const done = [...read, ...unread.map(({ path }) => path)]
  const used = new Set(done.map((path) => hosts.get(path)?.real ?? path))
  const left = files.flatMap(({ path }) => {
    const host = hosts.get(path)
    return host?.asked && !used.has(host.real) ? [{ path, ...host }] : []
  })
  if (!left.length) return ''
  const names = left.map(({ path }) => path).join(', ')
  const table = left.find(({ readable }) => readable)?.path
  return `${L({
    ko: `files에 적었지만 스크립트가 읽지 않은 파일: ${names}.`,
    en: `Named in files but not read by the script: ${names}.`,
  })}${
    table
      ? L({
          ko: ` 옮겨 적은 값으로 계산했다면 parseCsv(readText(${quoted(table)}))로 바로 읽을 수 있습니다.`,
          en: ` If you calculated with copied values, read the table itself: parseCsv(readText(${quoted(table)})).`,
        })
      : ''
  }`
}

/** Facts beside the value: what was read, what looks wrong, how it was calculated. */
function facts(
  reply: ScriptReply,
  source: ScriptSource,
  showHeaders: boolean,
  stopped?: ScriptError,
): string[] {
  const { missing, invalid, empty, skipped } = reply
  return [
    ...unreadLines(reply, stopped),
    filesLine(reply),
    ...noteLines(reply, source),
    notReadLine(reply, source),
    ...source.cut
      .filter(({ path }) => reply.listed.includes(path))
      .map(({ path, all }) =>
        L({
          ko: `${path || '볼트 전체'}: 파일 ${count(all)}개 가운데 앞 ${count(SCRIPT_LIMITS.listed)}개의 이름만 넘겼습니다.`,
          en: `${path || 'the vault'}: only the first ${count(SCRIPT_LIMITS.listed)} of ${count(all)} file names were handed over.`,
        }),
      ),
    ...reply.tables.flatMap(tableLines),
    matchedLine(reply),
    ...reply.joins.map(joinLine),
    skipped
      ? L({
          ko: `sum과 stats가 빼고 계산한 빈칸: ${count(skipped)}칸`,
          en: `Blank cells that sum and stats left out: ${count(skipped)}`,
        })
      : '',
    reply.zeroUnit
      ? L({
          ko: '단위 0은 1(정수까지)로 읽었습니다.',
          en: 'A unit of 0 was read as 1 (a whole number).',
        })
      : '',
    invalid.length
      ? L({
          ko: `NaN이나 무한대가 된 값: ${invalid.join(', ')}. 0으로 나눴는지, 빈칸이나 없는 열을 계산했는지 확인하세요.`,
          en: `Values that became NaN or infinite: ${invalid.join(', ')}. Check for a division by 0, blank cells or a wrong column name.`,
        })
      : '',
    empty === 'empty'
      ? L({
          ko: '돌려준 값이 비어 있습니다. 조건에 맞는 것이 정말 없는지, 열 이름과 값의 표기가 맞는지 확인하세요.',
          en: 'The returned value is empty. Check that nothing really matches, and that the column names and the spelling of the values are right.',
        })
      : '',
    missing.length
      ? L({
          ko: `행에 없는 열을 읽었습니다: ${missing.join(', ')}`,
          en: `The script read columns that the row does not have: ${missing.join(', ')}`,
        })
      : '',
    showHeaders || missing.length || invalid.length || empty === 'empty'
      ? headersLine(reply.tables)
      : '',
    lettersLine(reply, source),
    arithmeticLine(reply.arithmetic),
  ].filter(Boolean)
}
const inBrackets = (lines: string[]) => lines.map((line) => `(${line})`)

function logLines({ log, logDropped }: ScriptReply): string[] {
  if (!log.length) return []
  return [
    '[log]',
    ...log,
    ...(logDropped
      ? inBrackets([
          L({
            ko: `log ${count(log.length + logDropped)}줄 가운데 앞 ${count(log.length)}줄입니다.`,
            en: `The first ${count(log.length)} of ${count(log.length + logDropped)} log lines.`,
          }),
        ])
      : []),
  ]
}

export function resultText(reply: ScriptReply, source: ScriptSource): string {
  const { value, length, stopped } = reply
  return [
    L({ ko: '[스크립트 결과]', en: '[Script result]' }),
    ...(reply.empty === 'undefined' ? [] : [value]),
    ...(length > value.length
      ? inBrackets([
          L({
            ko: `값이 ${count(length)}자${stopped ? '를 넘어' : '여서'} 앞 ${count(value.length)}자만 보입니다. 필요한 것만 돌려주도록 고쳐 다시 부르세요.`,
            en: `The value has ${stopped ? 'more than ' : ''}${count(length)} characters; these are the first ${count(value.length)}. Return only what is needed and call again.`,
          }),
        ])
      : []),
    ...logLines(reply),
    ...inBrackets(facts(reply, source, false)),
  ].join('\n')
}

const STRING = /(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g
const DECIMAL = /\b(?:Decimal|sum|avg|cutBelow|cutUp|roundTo)\b/
const OF_DECIMAL =
  /\.(?:plus|add|minus|sub|times|mul|div|mod|pow|cmp|eq|gte?|lte?)\s*\(/
const OF_TEXT =
  /\.(?:trim|split|replace|replaceAll|match|startsWith|endsWith|substring|padStart|toLowerCase|toUpperCase)\s*\(/

function whatStopped({ kind, name, message, line }: ScriptError): string {
  const told = [name, message].filter(Boolean).join(': ')
  const at = line ? L({ ko: `${line}행에서 `, en: ` in line ${line}` }) : ''
  switch (kind) {
    case 'syntax':
      return L({
        ko: `스크립트의 문법이 맞지 않아 돌리지 못했습니다${line ? `(${line}행)` : ''}. ${told}`,
        en: `The script did not run: its syntax is wrong${at}. ${told}`,
      })
    case 'time':
      return L({
        ko: `스크립트가 ${seconds}초 안에 끝나지 않아 멈췄습니다. 끝나지 않는 반복이 있는지, 행마다 표 전체를 다시 훑는지 보세요. 키로 찾는 일은 Map이나 join이 빠릅니다.`,
        en: `The script was stopped after ${seconds} seconds. Look for a loop without an end, or a scan of the whole table for every row; Map or join finds rows by key much faster.`,
      })
    case 'memory':
      return L({
        ko: `스크립트가 메모리 ${SCRIPT_LIMITS.memory / 1024 / 1024}MB를 넘어 멈췄습니다. 중간 결과를 모두 모으지 말고 필요한 것만 남기세요.`,
        en: `The script needed more than ${SCRIPT_LIMITS.memory / 1024 / 1024} MB of memory. Keep only what is needed instead of every intermediate result.`,
      })
    case 'stack':
      return L({
        ko: '함수가 자신을 너무 깊이 불러 멈췄습니다. 반복문으로 바꾸세요.',
        en: 'A function called itself too deeply. Use a loop.',
      })
    case 'pending':
      return L({
        ko: '끝나지 않는 await에서 멈췄습니다. 스크립트에는 타이머와 네트워크가 없습니다.',
        en: 'The script waits for something that never comes. It has no timers and no network.',
      })
    case 'unwritable':
      return L({
        ko: `돌려준 값을 글로 옮기지 못했습니다. ${told}`,
        en: `The returned value could not be written out. ${told}`,
      })
    case 'engine':
      return L({
        ko: `스크립트를 돌리는 부분이 시작되지 않았습니다(${message}). 다시 부르지 말고 다른 도구로 계산하세요.`,
        en: `The script engine did not start (${message}). Do not call again; use another tool.`,
      })
    default:
      return L({
        ko: `스크립트가 ${at}멈췄습니다. ${told}`,
        en: `The script stopped${at}. ${told}`,
      })
  }
}

/** What most often lies behind such a message, by the kind of the error alone. */
function howToGoOn(
  { kind, name, message, source, hides }: ScriptError,
  code: string,
): string {
  if (kind !== 'syntax' && kind !== 'runtime') return ''
  const bare = (source ?? '').replace(STRING, '""')
  const early = /^'?(.+?)'? is not initialized$/.exec(message)?.[1]
  const unknown =
    /^'(.+)' is not defined$/.exec(message)?.[1] ??
    (early && bare.includes(`${early}(`) ? early : undefined)
  const noFunction = name === 'TypeError' && message.includes('not a function')
  if (hides)
    return L({
      ko: `스크립트가 만든 변수 ${hides}에 이 도구의 ${hides} 기능이 가려집니다. 변수에 다른 이름을 쓰세요(예: total).`,
      en: `The script has a variable ${hides}, which hides the ${hides} of this tool. Give the variable another name, such as total.`,
    })
  if (unknown ? HANGUL.test(unknown) : kind === 'syntax' && HANGUL.test(bare))
    return L({
      ko: '괄호·빈칸·기호가 들어 있거나 숫자로 시작하는 이름은 따옴표로 씁니다: r["금액(원)"], { "1월": 3 }',
      en: 'Names with brackets, blanks or signs, or with a digit in front, go in quotes: r["Amount (USD)"], { "1st": 3 }',
    })
  if (unknown || /\b(?:import|require)\b/.test(bare))
    return L({
      ko: `JavaScript 자체 말고는 이것만 있습니다: ${SCRIPT_NAMES.join(', ')}`,
      en: `Beside JavaScript itself there is only: ${SCRIPT_NAMES.join(', ')}`,
    })
  if (noFunction && OF_TEXT.test(bare) && !OF_DECIMAL.test(bare))
    return L({
      ko: 'trim·split 같은 메서드는 글자에만 있습니다. parseCsv가 주는 수 칸은 수, 빈칸은 null입니다. 수로 견주거나 String(칸).trim()처럼 쓰세요.',
      en: 'Only text has methods such as trim and split. From parseCsv, number cells are numbers and blank cells are null. Compare them as numbers, or write String(cell).trim().',
    })
  if (noFunction && (DECIMAL.test(code) || OF_DECIMAL.test(bare)))
    return L({
      ko: 'plus·times 같은 메서드는 Decimal 값에만 있습니다. 더할 때는 sum(목록)을 쓰거나 new Decimal(0)에서 시작하세요. Decimal의 메서드: plus, minus, times, div, mod, pow, abs, neg, cmp, eq, gt, gte, lt, lte, isZero, toNumber, toFixed. 버리거나 반올림할 때는 cutBelow(값, 1), roundTo(값, 0.01)',
      en: 'Methods such as plus and times exist only on Decimal values: use sum(list), or start from new Decimal(0). Methods of Decimal: plus, minus, times, div, mod, pow, abs, neg, cmp, eq, gt, gte, lt, lte, isZero, toNumber, toFixed. To cut or round: cutBelow(x, 1), roundTo(x, 0.01)',
    })
  return ''
}

export function errorText(
  error: ScriptError,
  reply: ScriptReply,
  call: ScriptSource,
): string {
  const { line, source } = error
  // The engine cuts the message of an error; a list of tables has to stay whole.
  const whole = error.message
    ? reply.unread.find(({ reason }) => reason.startsWith(error.message))
    : undefined
  return [
    whatStopped(whole ? { ...error, message: whole.reason } : error),
    ...(line && source
      ? [`${L({ ko: `${line}행`, en: `Line ${line}` })}: ${source}`]
      : []),
    ...logLines(reply),
    ...inBrackets(
      [
        howToGoOn(error, call.code),
        ...facts(reply, call, error.kind === 'runtime', error),
      ].filter(Boolean),
    ),
  ].join('\n')
}

export const noReturnText = (
  reply: ScriptReply,
  source: ScriptSource,
): string =>
  [
    L({
      ko: '스크립트가 끝났지만 돌려준 값이 없습니다. 구한 값을 return으로 돌려주며 끝내세요.',
      en: 'The script ended without a value. End it with return and the values that were found.',
    }),
    ...inBrackets(facts(reply, source, false)),
  ].join('\n')

export const scriptOffText = (): string =>
  L({
    ko: "스크립트 계산은 Verbex 설정의 '도구 관리' 탭에서 꺼져 있습니다. 다른 도구로 계산하세요.",
    en: 'Script calculations are switched off in the Tool management tab of the Verbex settings. Use another tool.',
  })
