import type { ObservedProperty } from '../../core/vault-conventions/conventionsObservations'
import type { ConventionProperty } from '../../core/vault-conventions/conventionsSchema'
import {
  type PropertyDraft,
  formatAliasesInput,
  own,
  parseAliasesInput,
} from '../../core/vault-conventions/conventionsUiDraft'
import { t } from '../../i18n'

type Props = {
  propKey: string
  pKey: string
  observed?: ObservedProperty
  registered?: ConventionProperty
  propDraft: PropertyDraft
  readOnly: boolean
  fieldErrors: Record<string, string>
  onUpdateProperty: (
    key: string,
    updater: (prev: PropertyDraft) => PropertyDraft,
  ) => void
}

type PropertyValueEntry = {
  value: string
  count?: number
  foldersText?: string
  wasRegistered: boolean
  registeredMeaning?: string
  registeredAliasesText?: string
}

export function collectPropertyValues(
  observed: ObservedProperty | undefined,
  registered: ConventionProperty | undefined,
): PropertyValueEntry[] {
  const byValue = new Map<string, PropertyValueEntry>()
  for (const item of observed?.values ?? []) {
    byValue.set(item.name, {
      value: item.name,
      count: item.count,
      foldersText: item.folders
        .map((folder) => `${folder.name} ${folder.count}`)
        .join(', '),
      wasRegistered: false,
    })
  }
  for (const item of registered?.values ?? []) {
    const existing = byValue.get(item.value)
    if (existing) {
      existing.wasRegistered = true
      existing.registeredMeaning = item.meaning
      existing.registeredAliasesText = formatAliasesInput(item.aliases)
    } else {
      byValue.set(item.value, {
        value: item.value,
        wasRegistered: true,
        registeredMeaning: item.meaning,
        registeredAliasesText: formatAliasesInput(item.aliases),
      })
    }
  }
  return [...byValue.values()]
}

export function ConventionsPropertyValues({
  propKey,
  pKey,
  observed,
  registered,
  propDraft,
  readOnly,
  fieldErrors,
  onUpdateProperty,
}: Props) {
  const values = collectPropertyValues(observed, registered)
  return (
    <div className="verbex-conventions-children">
      <div className="verbex-conventions-children-heading">
        {t('ui.vaultConventions.propertyValuesHeading')}
      </div>
      {values.length === 0 ? (
        <div className="verbex-conventions-empty">
          {t('ui.vaultConventions.noPropertyValues')}
        </div>
      ) : (
        values.map((val) => {
          const valDraft = own(propDraft.values, val.value) ?? {
            meaning: val.registeredMeaning ?? '',
            aliasesText: val.registeredAliasesText ?? '',
          }
          const valWillDelete =
            val.wasRegistered &&
            valDraft.meaning.trim().length === 0 &&
            parseAliasesInput(valDraft.aliasesText).length === 0
          const valError = fieldErrors[`property:${pKey}:${val.value}`]
          const update = (patch: Partial<typeof valDraft>) =>
            onUpdateProperty(propKey, (prev) => ({
              ...prev,
              values: {
                ...prev.values,
                [val.value]: { ...valDraft, ...patch },
              },
            }))
          return (
            <div key={val.value} className="verbex-conventions-value-row">
              <div className="verbex-conventions-value-label">
                <span>{val.value}</span>
                {val.count !== undefined ? (
                  <span className="verbex-conventions-count">
                    {val.foldersText
                      ? `${val.count} (${val.foldersText})`
                      : String(val.count)}
                  </span>
                ) : (
                  <span className="verbex-conventions-badge">
                    {t('ui.vaultConventions.notInVault')}
                  </span>
                )}
                {valWillDelete && (
                  <span className="verbex-conventions-badge verbex-conventions-badge--delete">
                    {t('ui.vaultConventions.willDelete')}
                  </span>
                )}
              </div>
              <div className="verbex-conventions-inputs">
                <input
                  type="text"
                  disabled={readOnly}
                  aria-label={`${propKey} ${val.value} ${t('ui.vaultConventions.meaningLabel')}`}
                  placeholder={t('ui.vaultConventions.meaningPlaceholder')}
                  value={valDraft.meaning}
                  onChange={(event) =>
                    update({ meaning: event.currentTarget.value })
                  }
                />
                <input
                  type="text"
                  disabled={readOnly}
                  aria-label={`${propKey} ${val.value} ${t('ui.vaultConventions.aliasesLabel')}`}
                  placeholder={t('ui.vaultConventions.aliasesPlaceholder')}
                  value={valDraft.aliasesText}
                  onChange={(event) =>
                    update({ aliasesText: event.currentTarget.value })
                  }
                />
              </div>
              {valError && (
                <div className="verbex-conventions-field-error">{valError}</div>
              )}
            </div>
          )
        })
      )}
    </div>
  )
}
