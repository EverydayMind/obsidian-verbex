import { type ModelLocale, getModelLocale } from '../../i18n/modelLocale'
import { L } from '../../i18n/modelText'
import type { RequestTool } from '../../types/llm/request'
import type { ToolRegistryEntry } from '../tools/toolRegistryEntry'

import { SCRIPT_LIMITS } from './protocol'
import { RUN_SCRIPT } from './scriptSwitch'

/** One text for both languages, like that of calculate; only the examples differ. */
export function getScriptToolDefinitions(
  locale: ModelLocale = getModelLocale(),
): RequestTool[] {
  const { file, sheet, amount, rate, key, grade, below, up } = L(
    {
      ko: {
        file: '40 통계/a.csv',
        sheet: '40 통계/a.xlsx',
        amount: '금액',
        rate: '환율',
        key: '코드',
        grade: '등급',
        below: ' (10원 미만 버림)',
        up: ' (올림)',
      },
      en: {
        file: '40 Statistics/a.csv',
        sheet: '40 Statistics/a.xlsx',
        amount: 'Amount',
        rate: 'Rate',
        key: 'Code',
        grade: 'Grade',
        below: '',
        up: '',
      },
    },
    locale,
  )
  const description = [
    'For a calculation that no other tool does in one call: runs a short JavaScript program in a sandbox and gives back the value it returns.',
    'What eda_analyze does with one table (sums, groups, ratios, trends) and calculate with one expression belongs to them.',
    'Good for a rule applied to every row, running balances, moving averages, comparing or joining two files, patterns over many lines.',
    'The script reads the files itself; do not copy their numbers into it.\n',
    'Amounts that must be right to the last digit (money, tax, interest, exchange, allocation, balances): use Decimal (decimal.js), because plain numbers are binary: 19.99 * 100 is 1998.9999999999998, and Math.floor makes it 1998.',
    `const won = cutBelow(new Decimal(row["${amount}"]).times(rate), 1); cutBelow(x, 10) drops what is below 10${below}, cutUp(x, 10) raises to it${up}, roundTo(x, 1) and roundTo(x, 0.01) round half up to a unit; sum(list) adds, avg(list) averages; a.eq(b) compares. All of them give Decimal values.\n`,
    `Also there: readText(path) of a .csv, .tsv, .txt, .md or .json file; tables of Excel, Hangul, PDF and Word files too, as CSV text: parseCsv(readText("${sheet}")), and name one of several as a.xlsx#Sheet2 or a.hwpx#2; parseCsv(text) → array of row objects keyed by the header (number cells are numbers: row["${grade}"] === 1; blank cells are null); listFiles(folder); join(rowsA, rowsB, "${key}") → array of [a, b]; num("1,234"); stats.mean, median, stdev, corr, line(xs, ys); log(…).`,
    `No network, no writing, ${SCRIPT_LIMITS.milliseconds / 1000} seconds. End with return, and return the counts and the rows used as well, so that the result can be checked.`,
  ]
  return [
    {
      type: 'function',
      function: {
        name: RUN_SCRIPT,
        description: description.join(' ').replace(/\n /g, '\n'),
        parameters: {
          type: 'object',
          properties: {
            files: {
              type: 'array',
              items: { type: 'string' },
              description: `Vault paths of the files or folders that the script reads, e.g. ["${file}"].`,
            },
            code: {
              type: 'string',
              maxLength: SCRIPT_LIMITS.code,
              description: `Body of a function. Example: const rows = parseCsv(readText("${file}")); return { n: rows.length, total: sum(rows.map(r => cutBelow(new Decimal(r["${amount}"]).times(r["${rate}"]), 1))) };`,
            },
          },
          required: ['code'],
        },
      },
    },
  ]
}

export const SCRIPT_TOOL_REGISTRY: Record<
  string,
  Omit<ToolRegistryEntry, 'definition'>
> = {
  [RUN_SCRIPT]: {
    category: 'read',
    pathArgs: [],
    agentCallable: true,
    workflowCallable: false,
    evidenceRole: 'reading',
    evictable: true,
  },
}
