import React, { useMemo, useState } from 'react'

import { groupTasks, localTaskDate } from '../core/vault-facts/taskGrouping'
import { t } from '../i18n'

import { copyTasks } from './noteResultCopy'
import type { JobResult, TasksJob } from './noteResultJobs'
import {
  PagedResultList,
  ResultFooter,
  ResultGroup,
  type ResultNavigation,
  ResultNoteButton,
  ResultSearch,
} from './NoteResultRows'
import { resultNoteName, rowNoteFile } from './rowNavigation'

const statuses = ['open', 'done', 'all'] as const
const groupings = ['note', 'owner', 'due'] as const
type TaskData = Extract<JobResult<'tasks'>, { status: 'ok' }>

export function TaskResultControls({
  job,
  update,
}: {
  job: TasksJob
  update: (job: TasksJob, presentationOnly?: boolean) => void
}) {
  return (
    <div className="verbex-note-result-controls">
      <label>
        <input
          type="checkbox"
          checked={job.recursive}
          onChange={(event) =>
            update({ ...job, recursive: event.target.checked })
          }
        />
        {t('ui.noteResult.recursive')}
      </label>
      <label>
        {t('ui.noteResult.status')}{' '}
        <select
          value={job.status}
          onChange={(event) =>
            update({ ...job, status: statuses[event.target.selectedIndex] })
          }
        >
          {statuses.map((status) => (
            <option key={status} value={status}>
              {t(`ui.noteResult.statuses.${status}`)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t('ui.noteResult.grouping')}{' '}
        <select
          value={job.group}
          onChange={(event) =>
            update(
              { ...job, group: groupings[event.target.selectedIndex] },
              true,
            )
          }
        >
          {groupings.map((group) => (
            <option key={group} value={group}>
              {t(`ui.noteResult.groups.${group}`)}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

export function TaskResultPanel({
  job,
  result,
  navigation,
  elapsed,
}: {
  job: TasksJob
  result: TaskData
  navigation: ResultNavigation
  elapsed: number
}) {
  const [query, setQuery] = useState('')
  const today = localTaskDate(new Date())
  const groups = useMemo(
    () =>
      groupTasks(
        result.items,
        job.group,
        today,
        query,
        `(${t('ui.noteResult.noOwner')})`,
      ),
    [result.items, job.group, today, query],
  )
  const shown = groups.reduce((count, group) => count + group.items.length, 0)
  const marks = [...result.customMarks]
    .map(([mark, count]) => `[${mark}] ${count}`)
    .join(' · ')
  const note = (path: string) => {
    const file = rowNoteFile(navigation.app, path, navigation.getChanges())
    return resultNoteName(navigation.app, file?.path ?? path, file ?? null)
  }
  const groupName = (key: string) => {
    if (job.group === 'note') return note(key)
    if (job.group === 'owner') return key || t('ui.noteResult.noOwner')
    return t(
      `ui.noteResult.dueGroups.${key as 'overdue' | 'today' | 'week' | 'later' | 'none' | 'invalid'}`,
    )
  }
  return (
    <>
      <div>
        {t('ui.noteResult.taskCount', {
          count: result.items.length,
          notes: result.noteCount,
        })}
      </div>
      {job.status === 'all' && (
        <div>
          {t('ui.noteResult.taskStatus', {
            open: result.openCount,
            done: result.items.length - result.openCount,
          })}
        </div>
      )}
      {marks && <div>{t('ui.noteResult.marks', { marks })}</div>}
      {result.privateCount > 0 && (
        <div>
          {t('ui.noteResult.privateNotes', { count: result.privateCount })}
        </div>
      )}
      {job.group === 'due' && <div>{t('ui.noteResult.dueHelp')}</div>}
      {(['unindexed', 'mismatched'] as const).map(
        (key) =>
          result[key].length > 0 && (
            <ResultGroup
              key={key}
              title={t(`ui.noteResult.${key}`, { count: result[key].length })}
            >
              <PagedResultList
                items={result[key]}
                itemKey={(path) => path}
                renderItem={(path) => (
                  <div className="verbex-note-result-row">
                    <ResultNoteButton navigation={navigation} path={path} />
                  </div>
                )}
              />
            </ResultGroup>
          ),
      )}
      <ResultSearch
        value={query}
        setValue={setQuery}
        shown={shown}
        total={result.items.length}
      />
      <PagedResultList
        key={job.group + query}
        items={groups}
        itemKey={(group) => group.key}
        renderItem={(group) => (
          <ResultGroup
            title={t('ui.noteResult.groupCount', {
              name: groupName(group.key),
              count: group.items.length,
            })}
          >
            <PagedResultList
              items={group.items}
              itemKey={(_, index) => index}
              renderItem={(item) => (
                <div className="verbex-note-result-row">
                  <div>{item.text}</div>
                  <div className="verbex-note-result-controls">
                    {item.owner && <span>{item.owner}</span>}
                    {item.due && (
                      <span>
                        {item.due === 'invalid'
                          ? t('ui.noteResult.dueGroups.invalid')
                          : item.due}
                      </span>
                    )}
                    <ResultNoteButton
                      navigation={navigation}
                      path={item.path}
                      row={{ ...item, line: item.line + 1 }}
                    />
                  </div>
                </div>
              )}
            />
          </ResultGroup>
        )}
      />
      <ResultFooter
        elapsed={elapsed}
        copy={() => copyTasks(job, groups, query, note)}
      />
    </>
  )
}
