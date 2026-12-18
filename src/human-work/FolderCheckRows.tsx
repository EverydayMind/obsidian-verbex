import type { App } from 'obsidian'
import React, { useState } from 'react'

import { t } from '../i18n'
import { openMarkdownFile } from '../utils/obsidian'

export type NoteRow = { path: string; line?: number; label?: string }
export function noteName(path: string): string {
  return (path.split('/').pop() ?? path).replace(/\.md$/i, '')
}
export function NoteButton({ app, row }: { app: App; row: NoteRow }) {
  return (
    <button
      className="verbex-folder-check-note"
      title={row.path}
      onClick={(event) => {
        openMarkdownFile(
          app,
          row.path,
          row.line === undefined ? undefined : row.line + 1,
          { newTab: event.ctrlKey || event.metaKey },
        )
      }}
    >
      {row.label ?? noteName(row.path)}
    </button>
  )
}
export function PagedRows({ app, rows }: { app: App; rows: NoteRow[] }) {
  const [limit, setLimit] = useState(100)
  return (
    <>
      {rows.slice(0, limit).map((row, index) => (
        <div className="verbex-folder-check-row" key={index}>
          <NoteButton app={app} row={row} />
        </div>
      ))}
      {rows.length > limit && (
        <button onClick={() => setLimit(limit + 100)}>
          {t('ui.folderCheck.more', { count: rows.length - limit })}
        </button>
      )}
    </>
  )
}
