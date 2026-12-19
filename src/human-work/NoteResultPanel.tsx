import React from 'react'

import { t } from '../i18n'

import { CompareResultPanel } from './CompareResultPanel'
import type { NoteResult, NoteResultJob } from './noteResultJobs'
import { ResultFooter, type ResultNavigation } from './NoteResultRows'
import { OutlineResultControls, OutlineResultPanel } from './OutlineResultPanel'
import { resultNoteName, rowNoteFile } from './rowNavigation'
import { TaskResultControls, TaskResultPanel } from './TaskResultPanel'

export type ResultActivity =
  | { state: 'ready' | 'stopped' | 'unavailable' }
  | { state: 'running'; progress?: { done: number; total: number } }
  | { state: 'done'; result: NoteResult; elapsed: number }

export function NoteResultPanel({
  job,
  activity,
  navigation,
  changed,
  update,
  execute,
  stop,
  pick,
}: {
  job?: NoteResultJob
  activity: ResultActivity
  navigation: ResultNavigation
  changed: number
  update: (job: NoteResultJob, presentationOnly?: boolean) => void
  execute: (job: NoteResultJob) => void
  stop: () => void
  pick: () => void
}) {
  if (!job)
    return (
      <div className="verbex-note-result-panel">{t('ui.noteResult.ready')}</div>
    )
  const name = (path: string) => {
    const file = rowNoteFile(navigation.app, path, navigation.getChanges())
    return file
      ? resultNoteName(navigation.app, file.path, file)
      : resultNoteName(navigation.app, path, null)
  }
  const subject =
    job.job === 'tasks'
      ? job.folder || t('ui.noteResult.root')
      : job.job === 'outline'
        ? name(job.path)
        : t('ui.noteResult.pair', { a: name(job.a), b: name(job.b) })
  const running = activity.state === 'running'
  return (
    <div className="verbex-note-result-panel">
      <header>
        <h4>{t(`ui.noteResult.${job.job}`)}</h4>
        <div
          title={
            job.job === 'compare'
              ? `${job.a} ↔ ${job.b}`
              : job.job === 'outline'
                ? job.path
                : job.folder
          }
        >
          {subject}
        </div>
      </header>
      {job.job === 'tasks' && <TaskResultControls job={job} update={update} />}
      {job.job === 'outline' && (
        <OutlineResultControls job={job} update={update} />
      )}
      <div className="verbex-note-result-controls">
        {job.job === 'compare' && (
          <>
            <button onClick={() => execute({ ...job, a: job.b, b: job.a })}>
              {t('ui.noteResult.swap')}
            </button>
            <button onClick={pick}>{t('ui.noteResult.pickB')}</button>
          </>
        )}
        <button onClick={() => execute(job)}>
          {t(
            activity.state === 'ready'
              ? 'ui.noteResult.run'
              : 'ui.noteResult.rerun',
          )}
        </button>
        {running && <button onClick={stop}>{t('ui.noteResult.stop')}</button>}
      </div>
      {running && (
        <div role="status">
          {activity.progress
            ? t('ui.noteResult.progress', activity.progress)
            : t('ui.noteResult.preparing')}
        </div>
      )}
      {changed > 0 && (
        <div role="status">
          {t('ui.noteResult.changed', { count: changed })}
        </div>
      )}
      {activity.state !== 'running' && activity.state !== 'done' && (
        <div>{t(`ui.noteResult.${activity.state}`)}</div>
      )}
      {activity.state === 'done' && (
        <CalculationResult job={job} {...activity} navigation={navigation} />
      )}
    </div>
  )
}

function CalculationResult({
  job,
  result,
  elapsed,
  navigation,
}: {
  job: NoteResultJob
  result: NoteResult
  elapsed: number
  navigation: ResultNavigation
}) {
  const { value } = result
  if (value.status === 'ok') {
    if (
      job.job === 'tasks' &&
      result.job === 'tasks' &&
      result.value.status === 'ok'
    )
      return (
        <TaskResultPanel
          job={job}
          result={result.value}
          navigation={navigation}
          elapsed={elapsed}
        />
      )
    if (
      job.job === 'compare' &&
      result.job === 'compare' &&
      result.value.status === 'ok'
    )
      return (
        <CompareResultPanel
          job={job}
          result={result.value}
          navigation={navigation}
          elapsed={elapsed}
        />
      )
    if (
      job.job === 'outline' &&
      result.job === 'outline' &&
      result.value.status === 'ok'
    )
      return (
        <OutlineResultPanel
          job={job}
          result={result.value}
          navigation={navigation}
          elapsed={elapsed}
        />
      )
    return null
  }
  let message: string
  switch (value.status) {
    case 'too_many':
      message = t('ui.noteResult.too_many', { count: value.count })
      break
    case 'tooLarge':
      message = t(
        job.job === 'compare'
          ? 'ui.noteResult.compareLarge'
          : 'ui.noteResult.outlineLarge',
      )
      break
    case 'same':
      message = t('ui.noteResult.same')
      break
    case 'unavailable':
      message = t('ui.noteResult.unavailable')
      break
    case 'aborted':
      message = t('ui.noteResult.stopped')
      break
  }
  return (
    <>
      <p>{message}</p>
      <ResultFooter elapsed={elapsed} />
    </>
  )
}
