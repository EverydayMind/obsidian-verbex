import { useMemo, useState } from 'react'

import { t } from '../../i18n'

type Props = {
  rules: string[]
  initialRules: readonly string[]
  readOnly: boolean
  fieldErrors: Record<string, string>
  onChange: (rules: string[]) => void
}

export function ConventionsRulesTab({
  rules,
  initialRules,
  readOnly,
  fieldErrors,
  onChange,
}: Props) {
  const [search, setSearch] = useState('')
  const [newRule, setNewRule] = useState('')

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    return query
      ? rules.filter((rule) => rule.toLowerCase().includes(query))
      : rules
  }, [rules, search])

  const addRule = () => {
    const text = newRule.trim()
    if (!text) return
    if (!rules.includes(text)) onChange([...rules, text])
    setNewRule('')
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
      {!readOnly && (
        <div className="verbex-conventions-add-rule">
          <input
            type="text"
            placeholder={t('ui.vaultConventions.addRulePlaceholder')}
            value={newRule}
            onChange={(event) => setNewRule(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                addRule()
              }
            }}
          />
          <button type="button" onClick={addRule}>
            {t('ui.vaultConventions.addRuleButton')}
          </button>
        </div>
      )}
      {filtered.length === 0 ? (
        <div className="verbex-conventions-empty">
          {t('ui.vaultConventions.noRules')}
        </div>
      ) : (
        <div className="verbex-conventions-list">
          {filtered.map((rule) => {
            const isNew = !initialRules.includes(rule)
            const error = fieldErrors[`rule:${rule}`]
            return (
              <div
                key={rule}
                className="verbex-conventions-row"
                data-rule={rule}
              >
                <div className="verbex-conventions-row-header">
                  <span className="verbex-conventions-item-name">{rule}</span>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => onChange(rules.filter((r) => r !== rule))}
                    >
                      {t('ui.vaultConventions.deleteRuleButton')}
                    </button>
                  )}
                </div>
                {isNew && error && (
                  <div className="verbex-conventions-field-error">{error}</div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
