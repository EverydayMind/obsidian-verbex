import { type App, Notice } from 'obsidian'
import React, { type ReactNode, useState } from 'react'

import type { ResultLocation } from '../core/tools/noteResultCalculation'
import { t } from '../i18n'

import type { ResultChanges } from './noteResultChanges'
import { openResultRow, resultNoteName, rowNoteFile } from './rowNavigation'

export type ResultNavigation = {
  app: App
  getChanges: () => ResultChanges
}

export function ResultNoteButton({
  navigation: { app, getChanges },
  path,
  row,
  side,
}: {
  navigation: ResultNavigation
  path: string
  row?: ResultLocation
  side?: 'A' | 'B'
}) {
  const file = rowNoteFile(app, path, getChanges())
  const name = resultNoteName(app, file?.path ?? path, file ?? null)
  const label = row
    ? side
      ? t('ui.noteResult.sideLine', { side, line: row.line })
      : t('ui.noteResult.noteLine', { name, line: row.line })
    : name
  return (
    <button
      className="verbex-note-result-note"
      title={file?.path ?? path}
      disabled={!file}
      onClick={(event) => {
        void openResultRow(
          app,
          path,
          row,
          getChanges,
          event.ctrlKey || event.metaKey,
        )
      }}
    >
      {label}
      {side && ` · ${name}`}
      {!file && ` · ${t('ui.noteResult.deleted')}`}
    </button>
  )
}

export function PagedResultList<T>({
  items,
  itemKey,
  renderItem,
}: {
  items: T[]
  itemKey: (item: T, index: number) => string | number
  renderItem: (item: T) => ReactNode
}) {
  const [limit, setLimit] = useState(100)
  if (!items.length) return <div>{t('ui.noteResult.none')}</div>
  return (
    <>
      {items.slice(0, limit).map((item, index) => (
        <React.Fragment key={itemKey(item, index)}>
          {renderItem(item)}
        </React.Fragment>
      ))}
      {items.length > limit && (
        <button onClick={() => setLimit(limit + 100)}>
          {t('ui.noteResult.more', { count: items.length - limit })}
        </button>
      )}
    </>
  )
}

export function ResultGroup({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  const [expanded, setExpanded] = useState(false)
  return (
    <details
      className="verbex-note-result-group"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>{title}</summary>
      {expanded && children}
    </details>
  )
}

export function ResultSearch({
  value,
  setValue,
  shown,
  total,
}: {
  value: string
  setValue: (value: string) => void
  shown: number
  total: number
}) {
  return (
    <div className="verbex-note-result-controls">
      <label>
        {t('ui.noteResult.search')}{' '}
        <input
          type="search"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </label>
      <span>{t('ui.noteResult.shown', { shown, total })}</span>
    </div>
  )
}

export function ResultFooter({
  elapsed,
  copy,
}: {
  elapsed: number
  copy?: () => { text: string; limited?: boolean }
}) {
  async function writeCopy() {
    if (!copy) return
    try {
      const { text, limited } = copy()
      await navigator.clipboard.writeText(text)
      new Notice(
        t(limited ? 'ui.noteResult.copyLimit' : 'ui.noteResult.copied'),
      )
    } catch {
      new Notice(t('ui.noteResult.copyUnavailable'))
    }
  }
  return (
    <footer className="verbex-note-result-controls">
      {copy && (
        <button
          onClick={() => {
            void writeCopy()
          }}
        >
          {t('ui.noteResult.copy')}
        </button>
      )}
      {t('ui.noteResult.elapsed', { time: (elapsed / 1000).toFixed(2) })}
    </footer>
  )
}
