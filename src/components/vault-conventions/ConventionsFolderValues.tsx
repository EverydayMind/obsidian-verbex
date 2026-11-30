import type {
  ObservedFolder,
  ObservedProperty,
} from '../../core/vault-conventions/conventionsObservations'
import {
  type ConventionFolder,
  type ConventionProperty,
  compareConventionNames,
  propertyKey,
} from '../../core/vault-conventions/conventionsSchema'
import {
  type FolderDraft,
  own,
} from '../../core/vault-conventions/conventionsUiDraft'
import { t } from '../../i18n'

type Props = {
  path: string
  fKey: string
  observed?: ObservedFolder
  registered?: ConventionFolder
  folderDraft: FolderDraft
  readOnly: boolean
  fieldErrors: Record<string, string>
  onUpdateFolder: (
    path: string,
    updater: (prev: FolderDraft) => FolderDraft,
  ) => void
}

type FolderPropGroup = {
  key: string
  values: {
    value: string
    count?: number
    wasRegistered: boolean
    registeredMeaning?: string
    hasRegisteredAliases: boolean
  }[]
}

export function collectFolderProperties(
  observed: ObservedFolder | undefined,
  registered: ConventionFolder | undefined,
): FolderPropGroup[] {
  const byKey = new Map<
    string,
    { obs?: ObservedProperty; reg?: ConventionProperty }
  >()
  for (const prop of observed?.properties ?? []) {
    if (!prop.enumeration || prop.values.length === 0) continue
    byKey.set(propertyKey(prop.key), { obs: prop })
  }
  for (const prop of registered?.properties ?? []) {
    const pKey = propertyKey(prop.key)
    const entry = byKey.get(pKey)
    if (entry) entry.reg = prop
    else byKey.set(pKey, { reg: prop })
  }
  return [...byKey.entries()]
    .sort(([a], [b]) => compareConventionNames(a, b))
    .map(([, { obs, reg }]) => {
      const key = reg?.key ?? obs?.key ?? ''
      const valueMap = new Map<string, FolderPropGroup['values'][number]>()
      for (const item of obs?.values ?? []) {
        valueMap.set(item.name, {
          value: item.name,
          count: item.count,
          wasRegistered: false,
          hasRegisteredAliases: false,
        })
      }
      for (const item of reg?.values ?? []) {
        const existing = valueMap.get(item.value)
        if (existing) {
          existing.wasRegistered = true
          existing.registeredMeaning = item.meaning
          existing.hasRegisteredAliases = Boolean(item.aliases?.length)
        } else {
          valueMap.set(item.value, {
            value: item.value,
            wasRegistered: true,
            registeredMeaning: item.meaning,
            hasRegisteredAliases: Boolean(item.aliases?.length),
          })
        }
      }
      return { key, values: [...valueMap.values()] }
    })
}

export function ConventionsFolderValues({
  path,
  fKey,
  observed,
  registered,
  folderDraft,
  readOnly,
  fieldErrors,
  onUpdateFolder,
}: Props) {
  const groups = collectFolderProperties(observed, registered)
  return (
    <div className="verbex-conventions-children">
      <div className="verbex-conventions-children-heading">
        {t('ui.vaultConventions.folderValuesHeading')}
      </div>
      {groups.length === 0 ? (
        <div className="verbex-conventions-empty">
          {t('ui.vaultConventions.noFolderEnumProperties')}
        </div>
      ) : (
        groups.map((prop) => {
          const pKey = propertyKey(prop.key)
          const propDraft = own(folderDraft.properties, pKey)
          const propError = fieldErrors[`folder-prop:${fKey}:${pKey}`]
          return (
            <div key={pKey} className="verbex-conventions-subblock">
              <div className="verbex-conventions-subblock-title">
                {prop.key}
              </div>
              {propError && (
                <div className="verbex-conventions-field-error">
                  {propError}
                </div>
              )}
              {prop.values.map((val) => {
                const currentMeaning =
                  (propDraft ? own(propDraft.values, val.value) : undefined) ??
                  val.registeredMeaning ??
                  ''
                const valWillDelete =
                  val.wasRegistered &&
                  currentMeaning.trim().length === 0 &&
                  !val.hasRegisteredAliases
                const valError =
                  fieldErrors[`folder-prop:${fKey}:${pKey}:${val.value}`]
                return (
                  <div key={val.value} className="verbex-conventions-value-row">
                    <div className="verbex-conventions-value-label">
                      <span>{val.value}</span>
                      {val.count !== undefined ? (
                        <span className="verbex-conventions-count">
                          {val.count}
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
                    <input
                      type="text"
                      disabled={readOnly}
                      aria-label={`${path} ${prop.key} ${val.value}`}
                      placeholder={t('ui.vaultConventions.meaningPlaceholder')}
                      value={currentMeaning}
                      onChange={(event) => {
                        const nextVal = event.currentTarget.value
                        onUpdateFolder(path, (prev) => {
                          const existingProp = own(prev.properties, pKey) ?? {
                            key: prop.key,
                            values: {},
                          }
                          return {
                            ...prev,
                            properties: {
                              ...prev.properties,
                              [pKey]: {
                                ...existingProp,
                                values: {
                                  ...existingProp.values,
                                  [val.value]: nextVal,
                                },
                              },
                            },
                          }
                        })
                      }}
                    />
                    {valError && (
                      <div className="verbex-conventions-field-error">
                        {valError}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )
        })
      )}
    </div>
  )
}
