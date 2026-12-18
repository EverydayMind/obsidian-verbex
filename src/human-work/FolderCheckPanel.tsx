import type { App } from 'obsidian'
import React from 'react'

import { openVaultConventionsModal } from '../components/vault-conventions/ConventionsModal'
import type { FolderCheckResult } from '../core/vault-conventions/folderCheck'
import { t } from '../i18n'
import type VerbexPlugin from '../main'

import { PagedRows, noteName } from './FolderCheckRows'

type Props = {
  app: App
  plugin: VerbexPlugin
  folder?: string
  recursive: boolean
  result?: FolderCheckResult
  checking: boolean
  onRecursive: (value: boolean) => void
  onRecheck: () => void
}
export function FolderCheckPanel({
  app,
  plugin,
  folder,
  recursive,
  result,
  checking,
  onRecursive,
  onRecheck,
}: Props) {
  if (folder === undefined)
    return (
      <div className="verbex-folder-check-panel">
        {t('ui.folderCheck.empty')}
      </div>
    )
  const ok = result?.status === 'ok' ? result : undefined
  const missing = ok && Array.isArray(ok.missing) ? ok.missing : []
  const variantCount =
    ok?.variants.reduce((count, item) => count + item.groups.length, 0) ?? 0
  return (
    <div className="verbex-folder-check-panel">
      <div className="verbex-folder-check-heading">
        {folder ||
          t(recursive ? 'ui.folderCheck.scopeAll' : 'ui.folderCheck.scopeRoot')}
      </div>
      {ok && (
        <div>{t('ui.folderCheck.noteCount', { count: ok.noteCount })}</div>
      )}
      <div className="verbex-folder-check-controls">
        <label>
          <input
            type="checkbox"
            checked={recursive}
            onChange={(event) => onRecursive(event.target.checked)}
          />
          {t('ui.folderCheck.recursive')}
        </label>
        <button onClick={onRecheck}>{t('ui.folderCheck.recheck')}</button>
      </div>
      {checking && <div role="status">{t('ui.folderCheck.checking')}</div>}
      {result?.status === 'too_many' && (
        <p>{t('ui.folderCheck.tooMany', { count: result.count })}</p>
      )}
      {ok && (
        <>
          {ok.aiPrivateCount > 0 && (
            <p>{t('ui.folderCheck.aiPrivate', { count: ok.aiPrivateCount })}</p>
          )}
          {ok.unread.length > 0 && (
            <details>
              <summary>
                {t('ui.folderCheck.unread', { count: ok.unread.length })}
              </summary>
              <PagedRows app={app} rows={ok.unread.map((path) => ({ path }))} />
            </details>
          )}
          <details>
            <summary>
              {Array.isArray(ok.missing)
                ? t('ui.folderCheck.missingTitle', { count: missing.length })
                : t('ui.folderCheck.missingTitleSkipped')}
            </summary>
            <p className="verbex-folder-check-help">
              {t('ui.folderCheck.missingHelp')}
            </p>
            {!Array.isArray(ok.missing) ? (
              <p>{t('ui.folderCheck.tooFew')}</p>
            ) : missing.length === 0 ? (
              <p>{t('ui.folderCheck.none')}</p>
            ) : (
              missing.map((item) => (
                <section key={item.key}>
                  <div>
                    {t('ui.folderCheck.missingKeyLine', {
                      key: item.key,
                      total: ok.noteCount,
                      count: item.presentCount,
                    })}
                  </div>
                  <PagedRows
                    app={app}
                    rows={item.missingPaths.map((path) => ({ path }))}
                  />
                </section>
              ))
            )}
          </details>
          <details>
            <summary>
              {t('ui.folderCheck.variantsTitle', { count: variantCount })}
            </summary>
            <p className="verbex-folder-check-help">
              {t('ui.folderCheck.variantsHelp')}
            </p>
            {variantCount === 0 ? (
              <p>{t('ui.folderCheck.none')}</p>
            ) : (
              ok.variants.map((item) => (
                <section key={item.key}>
                  <div className="verbex-folder-check-key">{item.key}</div>
                  {item.groups.map((group, index) => (
                    <details key={index}>
                      <summary>
                        {group.spellings
                          .map((spelling) =>
                            t('ui.folderCheck.variantCount', {
                              value: spelling.value,
                              count: spelling.paths.length,
                            }),
                          )
                          .join(' / ')}
                      </summary>
                      {group.spellings.map((spelling) => (
                        <section key={spelling.value}>
                          <code className="verbex-folder-check-value">
                            {spelling.value}
                          </code>
                          <PagedRows
                            app={app}
                            rows={spelling.paths.map((path) => ({ path }))}
                          />
                        </section>
                      ))}
                    </details>
                  ))}
                </section>
              ))
            )}
          </details>
          <details>
            <summary>
              {t('ui.folderCheck.brokenTitle', {
                count: ok.brokenLinks.length,
              })}
            </summary>
            <p className="verbex-folder-check-help">
              {t('ui.folderCheck.brokenHelp')}
            </p>
            {ok.brokenLinks.length === 0 ? (
              <p>{t('ui.folderCheck.none')}</p>
            ) : (
              <PagedRows
                app={app}
                rows={ok.brokenLinks.map((row) => ({
                  path: row.source,
                  line: row.line,
                  label: t('ui.folderCheck.brokenRow', {
                    name: noteName(row.source),
                    target: row.target,
                    count: row.count,
                  }),
                }))}
              />
            )}
          </details>
          <p className="verbex-folder-check-help">
            {t('ui.folderCheck.elapsed', { ms: ok.elapsedMs })}
          </p>
        </>
      )}
      <button
        className="verbex-folder-check-link"
        onClick={() => openVaultConventionsModal(plugin, folder || undefined)}
      >
        {t('ui.folderCheck.openConventions')}
      </button>
    </div>
  )
}
