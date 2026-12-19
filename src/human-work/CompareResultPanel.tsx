import React from 'react'

import { t } from '../i18n'

import { copyComparison } from './noteResultCopy'
import type { CompareJob, JobResult } from './noteResultJobs'
import {
  PagedResultList,
  ResultFooter,
  ResultGroup,
  type ResultNavigation,
  ResultNoteButton,
} from './NoteResultRows'

type Comparison = Extract<JobResult<'compare'>, { status: 'ok' }>
type DisplayBlock = Comparison['onlyA'][number]

function BlockRow({
  a,
  b,
  navigation,
  bCount,
  anchor,
}: {
  a?: DisplayBlock
  b?: DisplayBlock
  navigation: ResultNavigation
  bCount?: number
  anchor?: string
}) {
  const block = a ?? b
  if (!block) return null
  const raw = block.text.split(/\r?\n/, 1)[0]
  const text = raw.length > 120 ? raw.slice(0, 119) + '…' : raw
  return (
    <div className="verbex-note-result-row">
      <div title={raw}>
        {t(`ui.noteResult.blockKinds.${block.kind}`)} · {text}
      </div>
      <div className="verbex-note-result-controls">
        {a && (
          <ResultNoteButton
            navigation={navigation}
            path={a.location.path}
            row={a.location}
            side="A"
          />
        )}
        {b && (
          <ResultNoteButton
            navigation={navigation}
            path={b.location.path}
            row={b.location}
            side="B"
          />
        )}
        {bCount !== undefined && bCount > 1 && (
          <span>{t('ui.noteResult.bOccurrences', { count: bCount })}</span>
        )}
      </div>
      {anchor && <div>{t('ui.noteResult.protected', { anchor })}</div>}
    </div>
  )
}

export function CompareResultPanel({
  job,
  result,
  navigation,
  elapsed,
}: {
  job: CompareJob
  result: Comparison
  navigation: ResultNavigation
  elapsed: number
}) {
  return (
    <>
      <div>
        {t('ui.noteResult.blockCount', { a: result.aCount, b: result.bCount })}
      </div>
      <p>{t('ui.noteResult.compareHelp')}</p>
      <div>
        {t('ui.noteResult.links', {
          a: result.aBacklinks,
          b: result.bBacklinks,
        })}
      </div>
      {result.privateCount > 0 && (
        <div>
          {t('ui.noteResult.privateNotes', { count: result.privateCount })}
        </div>
      )}
      <ResultGroup
        title={t('ui.noteResult.sameBlocks', { count: result.same.length })}
      >
        <PagedResultList
          items={result.same}
          itemKey={(row) => row.a.location.line}
          renderItem={(row) => <BlockRow {...row} navigation={navigation} />}
        />
      </ResultGroup>
      <ResultGroup
        title={t('ui.noteResult.onlyA', { count: result.onlyA.length })}
      >
        <PagedResultList
          items={result.onlyA}
          itemKey={(row) => row.location.line}
          renderItem={(a) => <BlockRow a={a} navigation={navigation} />}
        />
      </ResultGroup>
      <ResultGroup
        title={t('ui.noteResult.onlyB', { count: result.onlyB.length })}
      >
        <PagedResultList
          items={result.onlyB}
          itemKey={(row) => row.location.line}
          renderItem={(b) => <BlockRow b={b} navigation={navigation} />}
        />
      </ResultGroup>
      <ResultGroup
        title={t('ui.noteResult.properties', {
          count: result.properties.length,
        })}
      >
        <PagedResultList
          items={result.properties}
          itemKey={(row) => row.key}
          renderItem={(row) => (
            <div className="verbex-note-result-row">
              <div>
                {row.key} · {row.a} / {row.b}
              </div>
              <ResultNoteButton navigation={navigation} path={job.a} />
            </div>
          )}
        />
      </ResultGroup>
      <ResultFooter
        elapsed={elapsed}
        copy={() => ({ text: copyComparison(job, result) })}
      />
    </>
  )
}
