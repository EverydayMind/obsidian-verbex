import React, { useMemo, useState } from 'react'

import type { ArticleType, OutlineKind } from '../core/tools/articleOutline'
import { t } from '../i18n'

import { copyOutline } from './noteResultCopy'
import type { JobResult, OutlineJob } from './noteResultJobs'
import {
  PagedResultList,
  ResultFooter,
  type ResultNavigation,
  ResultNoteButton,
  ResultSearch,
} from './NoteResultRows'

const kinds: OutlineKind[] = [
  'auto',
  'law',
  'articles',
  'english',
  'number',
  'letter',
]
const countOrder: ArticleType[] = [
  'preamble',
  'part',
  'chapter',
  'section',
  'subsection',
  'article',
  'addendum',
  'number',
  'letter',
]
type OutlineData = Extract<JobResult<'outline'>, { status: 'ok' }>

export function OutlineResultControls({
  job,
  update,
}: {
  job: OutlineJob
  update: (value: OutlineJob) => void
}) {
  return (
    <div className="verbex-note-result-controls">
      <label>
        {t('ui.noteResult.kind')}{' '}
        <select
          value={job.kind}
          onChange={(event) =>
            update({ ...job, kind: kinds[event.target.selectedIndex] })
          }
        >
          {kinds.map((kind) => (
            <option key={kind} value={kind}>
              {t(`ui.noteResult.kinds.${kind}`)}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

export function OutlineResultPanel({
  job,
  result,
  navigation,
  elapsed,
}: {
  job: OutlineJob
  result: OutlineData
  navigation: ResultNavigation
  elapsed: number
}) {
  const [query, setQuery] = useState('')
  const title = (row: OutlineData['rows'][number]) =>
    row.type ? row.title : t('ui.noteResult.preamble')
  const rows = useMemo(() => {
    const phrase = query.toLowerCase()
    return result.rows.filter((row) =>
      title(row).toLowerCase().includes(phrase),
    )
  }, [result.rows, query])
  const count =
    result.rows.length -
    Number(result.rows[0]?.type === undefined && result.rows.length > 0)
  const shown =
    rows.length - Number(rows[0]?.type === undefined && rows.length > 0)
  const types = [...result.counts]
    .sort(([a], [b]) => countOrder.indexOf(a) - countOrder.indexOf(b))
    .map(
      ([kind, total]) => `${t(`ui.noteResult.articleKinds.${kind}`)} ${total}`,
    )
    .join(' · ')
  const { preset } = result
  return (
    <>
      <div>
        {t('ui.noteResult.outlineCount', {
          count,
          types: types ? `(${types})` : '',
          lines: result.lines,
        })}
      </div>
      <p>{t('ui.noteResult.outlineHelp')}</p>
      {result.privateCount > 0 && (
        <div>
          {t('ui.noteResult.privateNotes', { count: result.privateCount })}
        </div>
      )}
      {job.kind === 'auto' && (
        <div>
          {preset
            ? t('ui.noteResult.outlineSelected', {
                kind: t(`ui.noteResult.kinds.${preset}`),
              })
            : t('ui.noteResult.outlineAutoNone')}
        </div>
      )}
      <ResultSearch
        value={query}
        setValue={setQuery}
        shown={shown}
        total={count}
      />
      <PagedResultList
        key={query}
        items={rows}
        itemKey={(row) => row.location.line}
        renderItem={(row) => (
          <div
            className={`verbex-note-result-row verbex-note-result-indent-${row.indent}`}
          >
            <div title={title(row)}>
              {title(row).length > 120
                ? title(row).slice(0, 119) + '…'
                : title(row)}
            </div>
            <div className="verbex-note-result-controls">
              <span>
                {t('ui.noteResult.outlineRange', {
                  start: row.location.line,
                  end: row.end,
                  count: row.end - row.location.line + 1,
                })}
              </span>
              <ResultNoteButton
                navigation={navigation}
                path={job.path}
                row={row.location}
              />
            </div>
          </div>
        )}
      />
      <ResultFooter
        elapsed={elapsed}
        copy={() => ({ text: copyOutline(rows) })}
      />
    </>
  )
}
