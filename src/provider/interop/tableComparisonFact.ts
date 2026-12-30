import type { Context } from '../../agentToolExecution'
import { compactedDisclosure } from '../../context/compaction'
import type { AgentLoopDeps } from '../../core/llm/agentLoop'
import { mutationCallTarget } from '../../core/llm/mutationFailureFacts'
import type { AgentToolOutcome } from '../../core/llm/toolOutcome'
import { type ChartRowScope, chartRows } from '../../core/tables/chartRows'
import {
  type TableComparison,
  compareTables,
} from '../../core/tables/compareTables'
import {
  type UnreadRows,
  comparisonText,
} from '../../core/tables/comparisonText'
import {
  type SourceTable,
  cellTable,
  delimitedTable,
  markdownTables,
} from '../../core/tables/readTables'
import { type SheetRead, addSheetRead } from '../../core/tables/sheetReads'
import { factsStart } from '../../core/tools/readFilesFactsText'
import { canonicalToolName } from '../../core/tools/toolDefinitions'
import { isAiPrivatePath } from '../../security/aiPrivatePaths'
import { normalizeVaultPathKey } from '../../security/vaultPathPolicy'
import type { ToolCallRequest } from '../../types/tool-call.types'
import { sha256Hex } from '../../utils/hash'

type StoredTable = {
  path: string
  table: SourceTable
  unread?: UnreadRows
  sheet?: SheetRead
  digest: string
  disclosure: AgentToolOutcome['disclosure']
  scope?: ChartRowScope
  fromContext?: true
}

type ReadSource = {
  path: string
  text: string
  delimited?: boolean
  cells?: unknown[][]
  unread?: UnreadRows
  sheet?: SheetRead
  chart?: NonNullable<ReturnType<typeof chartRows>>
}

const MARKER = /^<!-- verbex-read-file:(.+) -->\r?\n## File: .*\n\n/gm

const isDelimited = (path: string): boolean => /\.(csv|tsv)$/i.test(path)

type Exists = (path: string) => boolean

/** A read can name a note by its last part only, and without .md. */
function sameFile(a: string, b: string, exists: Exists): boolean {
  const [x, y] = [a, b].map(
    (path) => `/${normalizeVaultPathKey(path).replace(/\.md$/, '')}`,
  )
  if (x === y) return true
  return (x.endsWith(y) || y.endsWith(x)) && !(exists(a) && exists(b))
}

function batchFiles(outcome: AgentToolOutcome) {
  const evidence = outcome.evidence
  if (evidence?.role !== 'reading') return []
  const paths = new Set(evidence.paths)
  const end = factsStart(outcome.displayText)
  const batchText =
    end < 0 ? outcome.displayText : outcome.displayText.slice(0, end)
  const sections = [...batchText.matchAll(MARKER)]
  return sections.flatMap((section, i) =>
    paths.has(section[1])
      ? [
          {
            path: section[1],
            text: batchText.slice(
              section.index + section[0].length,
              sections[i + 1]?.index,
            ),
            delimited: isDelimited(section[1]),
          },
        ]
      : [],
  )
}

function readSources(
  call: ToolCallRequest,
  outcome: AgentToolOutcome,
  sheets: SheetRead[],
): ReadSource[] {
  const name = canonicalToolName(call.name)
  if (name === 'read_files') return batchFiles(outcome)
  if (
    name !== 'read_file' &&
    name !== 'plg__kordoc-transform__read_tables' &&
    name !== 'plg__kordoc-transform__read_document' &&
    name !== 'plg__excel-hands__read_range' &&
    name !== 'plg__chart-hands__eda_analyze'
  )
    return []
  const args = JSON.parse(call.arguments ?? '{}') as {
    path?: unknown
    pages?: unknown
  }
  const evidence = outcome.evidence
  const path =
    evidence?.role === 'reading' && evidence.paths.length === 1
      ? evidence.paths[0]
      : args.path
  if (typeof path !== 'string' || !path.trim()) return []
  if (name === 'plg__chart-hands__eda_analyze') {
    if (
      outcome.invalidatedReadTarget ||
      (evidence && evidence.role !== 'reading')
    )
      return []
    const chart = chartRows(
      args,
      outcome.readPage?.continuation,
      outcome.readPage?.text ?? outcome.displayText,
    )
    return chart ? [{ path, text: '', chart }] : []
  }
  if (name === 'read_file') {
    if (outcome.readFacts && outcome.readFacts.completeness !== 'complete')
      return []
    return [
      {
        path,
        text: outcome.displayText,
        delimited: isDelimited(path),
      },
    ]
  }
  const page = outcome.readPage
  if (!page?.continuation) return []
  const end = JSON.parse(page.continuation) as {
    complete?: unknown
  } & Parameters<typeof addSheetRead>[2]
  if (name === 'plg__excel-hands__read_range') {
    if (!end.dataExtent || typeof end.dataExtent !== 'object') return []
    // The same values for every format of the text, which can be JSON as well.
    const sheet = addSheetRead(sheets, path, end)
    if (!sheet) {
      const { above, below } = end.dataExtent.outside ?? {}
      return above || below ? [] : [{ path, text: page.text }]
    }
    const { letters, lines, unread } = sheet
    // A range can miss the last rows of a sheet; a first page is not compared.
    const known =
      !unread ||
      (unread[1] - unread[0] + 1) * 10 <= lines.length - (letters ? 0 : 1)
    const cells = known ? [...(letters ? [letters] : []), ...lines] : []
    return [{ path, text: '', cells, unread, sheet }]
  } else if (end.complete !== true || Object.hasOwn(args, 'pages')) return []
  return [{ path, text: page.text }]
}

function tablesOf({
  path,
  text,
  delimited,
  cells,
  chart,
}: ReadSource): SourceTable[] {
  if (chart) return [chart.table]
  if (!cells && !delimited) return markdownTables(text)
  const table = cells ? cellTable(cells) : delimitedTable(text, path)
  return table ? [table] : []
}

function discardChanged<T extends { path: string }>(
  tables: T[],
  call: ToolCallRequest,
  outcome: AgentToolOutcome,
  exists: Exists,
): T[] {
  const invalidated =
    outcome.invalidatedReadTarget ??
    (outcome.documentRead?.state === 'invalidated'
      ? outcome.documentRead.path
      : undefined)
  if (
    outcome.mutation === 'none' ||
    outcome.mutationScope === 'browser' ||
    outcome.mutationScope === 'none'
  )
    return invalidated
      ? tables.filter(({ path }) => !sameFile(path, invalidated, exists))
      : tables
  const name = canonicalToolName(call.name)
  const target =
    outcome.commit?.destination ??
    outcome.sessionEdit?.path ??
    outcome.changedPath ??
    mutationCallTarget(call, outcome)
  if (!target) return []
  const moved =
    name === 'move_file' || name === 'rename_file'
      ? mutationCallTarget(call, outcome)
      : undefined
  const paths = [
    target,
    moved,
    invalidated,
    ...(outcome.commit?.entries ?? []).map(({ path }) => path),
  ].flatMap((path) => path ?? [])
  return tables.filter(
    ({ path }) => !paths.some((changed) => sameFile(path, changed, exists)),
  )
}

/** The tables that still hold after a range of a workbook was read: of the same state, and not a part of this read. */
function withoutParts(tables: StoredTable[], read: SheetRead): StoredTable[] {
  return tables.filter(
    ({ path, sheet }) =>
      !sheet ||
      path !== read.path ||
      (sheet.state === read.state &&
        !(
          sheet.unread &&
          read.place &&
          read.lines.length &&
          sheet.place === read.place
        )),
  )
}

type Match = {
  a: StoredTable
  b: StoredTable
  comparison: TableComparison
  pair: string
}
type ModelToolExecution = Required<
  Pick<AgentLoopDeps, 'executeTool' | 'executeToolBatch'>
>

export function withTableComparisons<T extends ModelToolExecution>(
  ctx: Pick<
    Context,
    'isPrivateTool' | 'providerSnapshot' | 'tableContextSources'
  > & {
    input: Pick<Context['input'], 'signal'>
    ports: { findFile: (path: string) => unknown }
  },
  execution: T,
): T {
  let tables: StoredTable[] = []
  let sheets: SheetRead[] = []
  let seeded = false
  const announced = new Set<string>()
  const exists: Exists = (path) => Boolean(ctx.ports.findFile(path))
  const observe = async (call: ToolCallRequest, outcome: AgentToolOutcome) => {
    try {
      if (!seeded) {
        seeded = true
        for (const { path, text } of ctx.tableContextSources ?? []) {
          if (ctx.input.signal?.aborted) return outcome
          if (isAiPrivatePath(path)) continue
          for (const table of tablesOf({
            path,
            text,
            delimited: isDelimited(path),
          })) {
            const digest = await sha256Hex(JSON.stringify(table))
            if (
              tables.some(
                (a) => a.digest === digest && sameFile(a.path, path, exists),
              )
            )
              continue
            // Initial user context is Vault text, with no connector disclosure.
            tables.push({
              path,
              table,
              digest,
              disclosure: undefined,
              fromContext: true,
            })
            if (tables.length > 40) tables.shift()
          }
        }
      }
      tables = discardChanged(tables, call, outcome, exists).filter(
        ({ path }) => !isAiPrivatePath(path),
      )
      sheets = discardChanged(sheets, call, outcome, exists)
      if (
        ctx.input.signal?.aborted ||
        outcome.status !== 'succeeded' ||
        outcome.privateTranscript ||
        ctx.isPrivateTool(call.name)
      )
        return outcome
      const files = readSources(call, outcome, sheets)
      if (!files.length) return outcome
      let next = tables.slice()
      const matches: Match[] = []
      for (const file of files) {
        if (isAiPrivatePath(file.path)) continue
        if (file.sheet) next = withoutParts(next, file.sheet)
        const source = tablesOf(file)
        // The file as it is now replaces its copy in the context, also when no table is left.
        if (source.length || !file.sheet)
          next = next.filter(
            (a) => !a.fromContext || !sameFile(a.path, file.path, exists),
          )
        for (const table of source) {
          const scope = file.chart?.scope
          const digest = await sha256Hex(
            JSON.stringify(
              scope?.filter.length ? { table, filter: scope.filter } : table,
            ),
          )
          if (ctx.input.signal?.aborted) return outcome
          const b = {
            path: file.path,
            table,
            unread: file.unread,
            sheet: file.sheet,
            scope,
            digest,
            disclosure: outcome.disclosure,
          }
          for (const a of next) {
            if (sameFile(a.path, file.path, exists)) continue
            const pair = [a.digest, digest].sort().join(':')
            if (
              announced.has(pair) ||
              matches.some((match) => match.pair === pair)
            )
              continue
            const comparison = compareTables(a.table, table)
            if (!comparison) continue
            matches.push({ a, b, comparison, pair })
            matches.sort((a, b) => b.comparison.overlap - a.comparison.overlap)
            if (matches.length > 2) matches.pop()
          }
          next.push(b)
          if (next.length > 40) next.shift()
        }
      }
      if (matches.length) {
        const suffix =
          '\n\n' +
          matches
            .map(({ a, b, comparison }) => comparisonText(a, b, comparison))
            .join('\n\n')
        const disclosures = new Set([
          outcome.disclosure,
          ...matches.map(({ a }) => a.disclosure),
        ])
        const disclosure = matches.some(({ a }) => a.disclosure !== undefined)
          ? compactedDisclosure(
              [...disclosures].map((disclosure) => ({
                role: 'tool',
                content: '',
                disclosure,
              })),
              'table-comparison',
            )
          : outcome.disclosure
        const text = outcome.displayText + suffix
        const page = outcome.readPage
        const update = {
          displayText: text,
          ...(page && {
            readPage: { ...page, continuation: page.continuation + suffix },
          }),
          ...(disclosure && { disclosure }),
          // Deduplication must see that this read carries additional information.
          ...(outcome.repeatOriginalText !== undefined && {
            repeatOriginalText: outcome.repeatOriginalText + suffix,
          }),
        }
        Object.assign(outcome, update)
        ctx.providerSnapshot?.observations?.extend(call.id, text)
        for (const { pair } of matches) announced.add(pair)
      }
      tables = next
    } catch {
      // Comparison is optional even when the read succeeded.
    }
    return outcome
  }
  return {
    ...execution,
    executeTool: async (call) =>
      observe(call, await execution.executeTool(call)),
    executeToolBatch: async (calls) => {
      const outcomes = await execution.executeToolBatch(calls)
      for (const [i, outcome] of outcomes.entries())
        await observe(calls[i], outcome)
      return outcomes
    },
  }
}
