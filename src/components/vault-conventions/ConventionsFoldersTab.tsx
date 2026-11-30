import { type App, TFolder } from 'obsidian'
import { useMemo, useState } from 'react'

import type {
  ConventionsAnalysis,
  ObservedFolder,
} from '../../core/vault-conventions/conventionsObservations'
import {
  type ConventionFolder,
  type VaultConventions,
  compareConventionNames,
  folderKey,
} from '../../core/vault-conventions/conventionsSchema'
import {
  type ConventionsDraft,
  type FolderDraft,
  isFolderWillDelete,
  own,
} from '../../core/vault-conventions/conventionsUiDraft'
import { t } from '../../i18n'

import { ConventionsFolderValues } from './ConventionsFolderValues'
import { formatFolderObservationSummary } from './conventionsUiSummary'

type Props = {
  app: App
  initialDoc: VaultConventions | null
  analysis: ConventionsAnalysis | null
  draft: ConventionsDraft
  readOnly: boolean
  initialFolder?: string
  fieldErrors: Record<string, string>
  onUpdateFolder: (
    path: string,
    updater: (prev: FolderDraft) => FolderDraft,
  ) => void
}

type FolderRow = {
  fKey: string
  path: string
  observed?: ObservedFolder
  registered?: ConventionFolder
  existsInVault: boolean
}

function isVaultFolder(app: App, path: string): boolean {
  const file = app.vault.getAbstractFileByPath(path)
  return Boolean(file && file instanceof TFolder)
}

function emptyFolderDraft(path: string): FolderDraft {
  return { path, meaning: '', aliasesText: '', properties: {} }
}

function buildRows(
  app: App,
  analysis: ConventionsAnalysis | null,
  initialDoc: VaultConventions | null,
  initialFolder?: string,
): FolderRow[] {
  const byKey = new Map<string, FolderRow>()
  for (const observed of analysis?.folders ?? []) {
    const fKey = folderKey(observed.path)
    byKey.set(fKey, {
      fKey,
      path: observed.path,
      observed,
      existsInVault: true,
    })
  }
  for (const registered of initialDoc?.folders ?? []) {
    const fKey = folderKey(registered.path)
    const existing = byKey.get(fKey)
    if (existing) {
      existing.registered = registered
    } else {
      byKey.set(fKey, {
        fKey,
        path: registered.path,
        registered,
        existsInVault: isVaultFolder(app, registered.path),
      })
    }
  }
  if (initialFolder) {
    const fKey = folderKey(initialFolder)
    if (fKey && !byKey.has(fKey)) {
      byKey.set(fKey, {
        fKey,
        path: fKey,
        existsInVault: isVaultFolder(app, fKey),
      })
    }
  }
  return [...byKey.values()].sort((a, b) =>
    compareConventionNames(a.path, b.path),
  )
}

export function ConventionsFoldersTab({
  app,
  initialDoc,
  analysis,
  draft,
  readOnly,
  initialFolder,
  fieldErrors,
  onUpdateFolder,
}: Props) {
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    const normalized = initialFolder ? folderKey(initialFolder) : ''
    return normalized ? new Set([normalized]) : new Set()
  })

  const rows = useMemo(
    () => buildRows(app, analysis, initialDoc, initialFolder),
    [analysis, app, initialDoc, initialFolder],
  )

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return rows
    return rows.filter((row) => {
      const d = own(draft.folders, row.fKey)
      return (
        row.path.toLowerCase().includes(query) ||
        (d?.meaning ?? '').toLowerCase().includes(query) ||
        (d?.aliasesText ?? '').toLowerCase().includes(query)
      )
    })
  }, [draft.folders, rows, search])

  const toggleExpand = (fKey: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(fKey)) next.delete(fKey)
      else next.add(fKey)
      return next
    })
  }

  return (
    <div className="verbex-conventions-tab">
      <input
        type="search"
        className="verbex-conventions-search"
        placeholder={t('ui.vaultConventions.searchPlaceholder')}
        value={search}
        onChange={(event) => setSearch(event.currentTarget.value)}
      />
      {filtered.length === 0 ? (
        <div className="verbex-conventions-empty">
          {t('ui.vaultConventions.noFolders')}
        </div>
      ) : (
        <div className="verbex-conventions-list">
          {filtered.map((row) => {
            const folderDraft =
              own(draft.folders, row.fKey) ?? emptyFolderDraft(row.path)
            const willDelete = isFolderWillDelete(row.registered, folderDraft)
            const isOpen = expanded.has(row.fKey)
            const rowError = fieldErrors[`folder:${row.fKey}`]
            return (
              <div
                key={row.fKey}
                className="verbex-conventions-row"
                data-folder-path={row.path}
              >
                <div className="verbex-conventions-row-header">
                  <button
                    type="button"
                    className="verbex-conventions-expand"
                    aria-expanded={isOpen}
                    aria-label={
                      isOpen
                        ? t('ui.vaultConventions.collapse')
                        : t('ui.vaultConventions.expand')
                    }
                    onClick={() => toggleExpand(row.fKey)}
                  >
                    {isOpen ? '▾' : '▸'}
                  </button>
                  <span className="verbex-conventions-item-name">
                    {`${row.path}/`}
                  </span>
                  {!row.observed && !row.existsInVault && (
                    <span className="verbex-conventions-badge">
                      {t('ui.vaultConventions.notInVault')}
                    </span>
                  )}
                  {willDelete && (
                    <span className="verbex-conventions-badge verbex-conventions-badge--delete">
                      {t('ui.vaultConventions.willDelete')}
                    </span>
                  )}
                </div>
                <div className="verbex-conventions-summary">
                  {row.observed
                    ? formatFolderObservationSummary(row.observed)
                    : row.existsInVault
                      ? t('ui.vaultConventions.noObservedPattern')
                      : t('ui.vaultConventions.notInVault')}
                </div>
                <div className="verbex-conventions-inputs">
                  <label className="verbex-conventions-field">
                    <span>{t('ui.vaultConventions.meaningLabel')}</span>
                    <input
                      type="text"
                      disabled={readOnly}
                      placeholder={t('ui.vaultConventions.meaningPlaceholder')}
                      value={folderDraft.meaning}
                      onChange={(event) => {
                        const value = event.currentTarget.value
                        onUpdateFolder(row.path, (prev) => ({
                          ...prev,
                          meaning: value,
                        }))
                      }}
                    />
                  </label>
                  <label className="verbex-conventions-field">
                    <span>{t('ui.vaultConventions.aliasesLabel')}</span>
                    <input
                      type="text"
                      disabled={readOnly}
                      placeholder={t('ui.vaultConventions.aliasesPlaceholder')}
                      value={folderDraft.aliasesText}
                      onChange={(event) => {
                        const value = event.currentTarget.value
                        onUpdateFolder(row.path, (prev) => ({
                          ...prev,
                          aliasesText: value,
                        }))
                      }}
                    />
                  </label>
                </div>
                {rowError && (
                  <div className="verbex-conventions-field-error">
                    {rowError}
                  </div>
                )}
                {isOpen && (
                  <ConventionsFolderValues
                    path={row.path}
                    fKey={row.fKey}
                    observed={row.observed}
                    registered={row.registered}
                    folderDraft={folderDraft}
                    readOnly={readOnly}
                    fieldErrors={fieldErrors}
                    onUpdateFolder={onUpdateFolder}
                  />
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
