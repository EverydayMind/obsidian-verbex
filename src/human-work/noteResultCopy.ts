import type { OutlineRow } from '../core/tools/articleOutline'
import type { TaskGroup } from '../core/vault-facts/taskGrouping'
import { t } from '../i18n'

import type { CompareJob, JobResult, TasksJob } from './noteResultJobs'

const MAX_TASK_COPY_ROWS = 20_000
type Cell = string | number | undefined

function cell(value: Cell): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\r\n?|\n/g, '<br>')
}

export function markdownResultTable(columns: string[], rows: Cell[][]): string {
  const line = (cells: Cell[]) => `| ${cells.map(cell).join(' | ')} |`
  return [
    line(columns),
    line(columns.map(() => '---')),
    ...rows.map(line),
  ].join('\n')
}

export function copyTasks(
  job: TasksJob,
  groups: TaskGroup[],
  query: string,
  note: (path: string) => string,
) {
  const count = groups.reduce((sum, group) => sum + group.items.length, 0)
  const rows: Cell[][] = []
  for (const group of groups) {
    for (const task of group.items) {
      if (rows.length >= MAX_TASK_COPY_ROWS) break
      rows.push([
        note(task.path),
        task.line + 1,
        task.text,
        task.owner,
        task.due === 'invalid'
          ? t('ui.noteResult.dueGroups.invalid')
          : task.due,
      ])
    }
    if (rows.length >= MAX_TASK_COPY_ROWS) break
  }
  const scope = [
    cell(job.folder || t('ui.noteResult.root')),
    t(job.recursive ? 'ui.noteResult.recursive' : 'ui.noteResult.direct'),
    t(`ui.noteResult.statuses.${job.status}`),
    ...(query ? [`${t('ui.noteResult.search')}: ${cell(query)}`] : []),
  ].join(' · ')
  return {
    text:
      scope +
      '\n\n' +
      markdownResultTable(
        [
          t('ui.noteResult.columns.note'),
          t('ui.noteResult.columns.line'),
          t('ui.noteResult.columns.task'),
          t('ui.noteResult.columns.owner'),
          t('ui.noteResult.columns.due'),
        ],
        rows,
      ),
    limited: count > MAX_TASK_COPY_ROWS,
  }
}

export function copyComparison(
  job: CompareJob,
  result: Extract<JobResult<'compare'>, { status: 'ok' }>,
) {
  const columns = [
    t('ui.noteResult.columns.kind'),
    t('ui.noteResult.columns.aLine'),
    t('ui.noteResult.columns.bLine'),
    t('ui.noteResult.columns.text'),
  ]
  const blockKind = (
    kind: keyof typeof import('../i18n/locales/ui-en-16').ui16.noteResult.blockKinds,
  ) => t(`ui.noteResult.blockKinds.${kind}`)
  return [
    cell(t('ui.noteResult.pair', { a: job.a, b: job.b })),
    `### ${t('ui.noteResult.sameBlocks', { count: result.same.length })}\n` +
      markdownResultTable(
        columns,
        result.same.map(({ a, b, bCount, anchor }) => [
          blockKind(a.kind),
          a.location.line,
          b.location.line,
          [
            a.text,
            bCount > 1
              ? t('ui.noteResult.bOccurrences', { count: bCount })
              : '',
            anchor ? t('ui.noteResult.protected', { anchor }) : '',
          ]
            .filter(Boolean)
            .join('\n'),
        ]),
      ),
    `### ${t('ui.noteResult.onlyA', { count: result.onlyA.length })}\n` +
      markdownResultTable(
        columns,
        result.onlyA.map((a) => [
          blockKind(a.kind),
          a.location.line,
          undefined,
          a.text,
        ]),
      ),
    `### ${t('ui.noteResult.onlyB', { count: result.onlyB.length })}\n` +
      markdownResultTable(
        columns,
        result.onlyB.map((b) => [
          blockKind(b.kind),
          undefined,
          b.location.line,
          b.text,
        ]),
      ),
    `### ${t('ui.noteResult.properties', { count: result.properties.length })}\n` +
      markdownResultTable(
        [
          t('ui.noteResult.columns.key'),
          t('ui.noteResult.columns.aValue'),
          t('ui.noteResult.columns.bValue'),
        ],
        result.properties.map((row) => [row.key, row.a, row.b]),
      ),
  ].join('\n\n')
}

export function copyOutline(rows: OutlineRow[]) {
  return markdownResultTable(
    [
      t('ui.noteResult.columns.line'),
      t('ui.noteResult.columns.article'),
      t('ui.noteResult.columns.length'),
    ],
    rows.map((row) => [
      row.location.line,
      '　'.repeat(row.indent) +
        (row.type ? row.title : t('ui.noteResult.preamble')),
      row.end - row.location.line + 1,
    ]),
  )
}
