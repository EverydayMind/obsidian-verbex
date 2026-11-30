import { useMemo, useState } from 'react'

import type {
  ConventionsAnalysis,
  ObservedProperty,
} from '../../core/vault-conventions/conventionsObservations'
import {
  type ConventionProperty,
  type VaultConventions,
  compareConventionNames,
  propertyKey,
} from '../../core/vault-conventions/conventionsSchema'
import {
  type ConventionsDraft,
  type PropertyDraft,
  isPropertyWillDelete,
  own,
} from '../../core/vault-conventions/conventionsUiDraft'
import { t } from '../../i18n'

import { ConventionsPropertyValues } from './ConventionsPropertyValues'
import { formatPropertyObservationSummary } from './conventionsUiSummary'

type Props = {
  initialDoc: VaultConventions | null
  analysis: ConventionsAnalysis | null
  draft: ConventionsDraft
  readOnly: boolean
  fieldErrors: Record<string, string>
  onUpdateProperty: (
    key: string,
    updater: (prev: PropertyDraft) => PropertyDraft,
  ) => void
}

type PropertyRow = {
  pKey: string
  key: string
  observed?: ObservedProperty
  registered?: ConventionProperty
}

function emptyPropertyDraft(key: string): PropertyDraft {
  return { key, meaning: '', aliasesText: '', values: {} }
}

export function ConventionsPropertiesTab({
  initialDoc,
  analysis,
  draft,
  readOnly,
  fieldErrors,
  onUpdateProperty,
}: Props) {
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())

  const rows = useMemo<PropertyRow[]>(() => {
    const byKey = new Map<string, PropertyRow>()
    for (const observed of analysis?.properties ?? []) {
      const pKey = propertyKey(observed.key)
      byKey.set(pKey, { pKey, key: observed.key, observed })
    }
    for (const registered of initialDoc?.properties ?? []) {
      const pKey = propertyKey(registered.key)
      const existing = byKey.get(pKey)
      if (existing) existing.registered = registered
      else byKey.set(pKey, { pKey, key: registered.key, registered })
    }
    return [...byKey.values()].sort((a, b) =>
      compareConventionNames(a.key, b.key),
    )
  }, [analysis, initialDoc])

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return rows
    return rows.filter((row) => {
      const d = own(draft.properties, row.pKey)
      return (
        row.key.toLowerCase().includes(query) ||
        (d?.meaning ?? '').toLowerCase().includes(query) ||
        (d?.aliasesText ?? '').toLowerCase().includes(query) ||
        (row.observed?.values ?? []).some((v) =>
          v.name.toLowerCase().includes(query),
        )
      )
    })
  }, [draft.properties, rows, search])

  const toggleExpand = (pKey: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(pKey)) next.delete(pKey)
      else next.add(pKey)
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
          {t('ui.vaultConventions.noProperties')}
        </div>
      ) : (
        <div className="verbex-conventions-list">
          {filtered.map((row) => {
            const propDraft =
              own(draft.properties, row.pKey) ?? emptyPropertyDraft(row.key)
            const willDelete = isPropertyWillDelete(row.registered, propDraft)
            const isOpen = expanded.has(row.pKey)
            const rowError = fieldErrors[`property:${row.pKey}`]
            return (
              <div
                key={row.pKey}
                className="verbex-conventions-row"
                data-property-key={row.key}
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
                    onClick={() => toggleExpand(row.pKey)}
                  >
                    {isOpen ? '▾' : '▸'}
                  </button>
                  <span className="verbex-conventions-item-name">
                    {row.key}
                  </span>
                  {!row.observed && (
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
                    ? formatPropertyObservationSummary(row.observed)
                    : t('ui.vaultConventions.notInVault')}
                </div>
                <div className="verbex-conventions-inputs">
                  <label className="verbex-conventions-field">
                    <span>{t('ui.vaultConventions.meaningLabel')}</span>
                    <input
                      type="text"
                      disabled={readOnly}
                      placeholder={t('ui.vaultConventions.meaningPlaceholder')}
                      value={propDraft.meaning}
                      onChange={(event) => {
                        const value = event.currentTarget.value
                        onUpdateProperty(row.key, (prev) => ({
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
                      value={propDraft.aliasesText}
                      onChange={(event) => {
                        const value = event.currentTarget.value
                        onUpdateProperty(row.key, (prev) => ({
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
                  <ConventionsPropertyValues
                    propKey={row.key}
                    pKey={row.pKey}
                    observed={row.observed}
                    registered={row.registered}
                    propDraft={propDraft}
                    readOnly={readOnly}
                    fieldErrors={fieldErrors}
                    onUpdateProperty={onUpdateProperty}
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
