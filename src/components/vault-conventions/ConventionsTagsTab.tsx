import { useMemo, useState } from 'react'

import type { ConventionsAnalysis } from '../../core/vault-conventions/conventionsObservations'
import {
  type ConventionTag,
  type VaultConventions,
  tagKey,
} from '../../core/vault-conventions/conventionsSchema'
import {
  type ConventionsDraft,
  type TagDraft,
  isTagWillDelete,
  own,
} from '../../core/vault-conventions/conventionsUiDraft'
import { t } from '../../i18n'

import { formatTagObservationSummary } from './conventionsUiSummary'

const MAX_OBSERVED_TAGS = 100

type Props = {
  initialDoc: VaultConventions | null
  analysis: ConventionsAnalysis | null
  draft: ConventionsDraft
  readOnly: boolean
  fieldErrors: Record<string, string>
  onUpdateTag: (tag: string, updater: (prev: TagDraft) => TagDraft) => void
}

type TagRow = {
  tKey: string
  tag: string
  observed?: ConventionsAnalysis['tags'][number]
  registered?: ConventionTag
}

function emptyTagDraft(tag: string): TagDraft {
  return { tag, meaning: '', aliasesText: '' }
}

export function ConventionsTagsTab({
  initialDoc,
  analysis,
  draft,
  readOnly,
  fieldErrors,
  onUpdateTag,
}: Props) {
  const [search, setSearch] = useState('')
  const totalObserved = analysis?.tags.length ?? 0

  const rows = useMemo<TagRow[]>(() => {
    const allObserved = new Map(
      (analysis?.tags ?? []).map((item) => [tagKey(item.name), item]),
    )
    const byKey = new Map<string, TagRow>()
    for (const observed of (analysis?.tags ?? []).slice(0, MAX_OBSERVED_TAGS)) {
      const tKey = tagKey(observed.name)
      byKey.set(tKey, { tKey, tag: observed.name, observed })
    }
    for (const registered of initialDoc?.tags ?? []) {
      const tKey = tagKey(registered.tag)
      const existing = byKey.get(tKey)
      if (existing) {
        existing.registered = registered
      } else {
        byKey.set(tKey, {
          tKey,
          tag: registered.tag,
          observed: allObserved.get(tKey),
          registered,
        })
      }
    }
    return [...byKey.values()]
  }, [analysis, initialDoc])

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase().replace(/^#+/, '')
    if (!query) return rows
    return rows.filter((row) => {
      const d = own(draft.tags, row.tKey)
      return (
        row.tag.toLowerCase().includes(query) ||
        (d?.meaning ?? '').toLowerCase().includes(query) ||
        (d?.aliasesText ?? '').toLowerCase().includes(query)
      )
    })
  }, [draft.tags, rows, search])

  return (
    <div className="verbex-conventions-tab">
      <input
        type="search"
        className="verbex-conventions-search"
        placeholder={t('ui.vaultConventions.searchPlaceholder')}
        value={search}
        onChange={(event) => setSearch(event.currentTarget.value)}
      />
      {totalObserved > MAX_OBSERVED_TAGS && (
        <div className="verbex-conventions-limit-note">
          {t('ui.vaultConventions.tagsLimitNotice', {
            shown: MAX_OBSERVED_TAGS,
            total: totalObserved,
          })}
        </div>
      )}
      {filtered.length === 0 ? (
        <div className="verbex-conventions-empty">
          {t('ui.vaultConventions.noTags')}
        </div>
      ) : (
        <div className="verbex-conventions-list">
          {filtered.map((row) => {
            const tagDraft = own(draft.tags, row.tKey) ?? emptyTagDraft(row.tag)
            const willDelete = isTagWillDelete(row.registered, tagDraft)
            const rowError = fieldErrors[`tag:${row.tKey}`]
            return (
              <div
                key={row.tKey}
                className="verbex-conventions-row"
                data-tag-name={row.tag}
              >
                <div className="verbex-conventions-row-header">
                  <span className="verbex-conventions-item-name">
                    {`#${row.tag}`}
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
                    ? formatTagObservationSummary(row.observed)
                    : t('ui.vaultConventions.notInVault')}
                </div>
                <div className="verbex-conventions-inputs">
                  <label className="verbex-conventions-field">
                    <span>{t('ui.vaultConventions.meaningLabel')}</span>
                    <input
                      type="text"
                      disabled={readOnly}
                      placeholder={t('ui.vaultConventions.meaningPlaceholder')}
                      value={tagDraft.meaning}
                      onChange={(event) => {
                        const value = event.currentTarget.value
                        onUpdateTag(row.tag, (prev) => ({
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
                      value={tagDraft.aliasesText}
                      onChange={(event) => {
                        const value = event.currentTarget.value
                        onUpdateTag(row.tag, (prev) => ({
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
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
