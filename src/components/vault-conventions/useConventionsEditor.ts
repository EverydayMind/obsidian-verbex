import { type App, Notice } from 'obsidian'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { ConventionsAnalysis } from '../../core/vault-conventions/conventionsObservations'
import type { VaultConventions } from '../../core/vault-conventions/conventionsSchema'
import {
  type ConventionsDraft,
  createConventionsDraft,
} from '../../core/vault-conventions/conventionsUiDraft'
import {
  buildConventionEdits,
  mapEditErrorsToTargets,
} from '../../core/vault-conventions/conventionsUiEdits'
import { inspectOversizedConventions } from '../../core/vault-conventions/conventionsUiLoad'
import {
  backupAndResetConventionsFromUi,
  saveConventionsFromUi,
} from '../../core/vault-conventions/conventionsUiSave'
import type {
  RegisteredConventionsRead,
  VaultConventionsService,
} from '../../core/vault-conventions/VaultConventionsService'
import { t } from '../../i18n'
import type { VerbexSettings } from '../../settings/schema/setting.types'

import { formatEditIssue } from './conventionsUiErrors'

export type ConventionsLoaded = {
  mode: 'edit' | 'invalid' | 'unknown_version' | 'read_error'
  doc: VaultConventions | null
  sha: string | null
  status?: 'invalid' | 'too_large' | 'read_error'
  reason: string
}

export type UseConventionsEditorInput = {
  app: App
  service: VaultConventionsService
  getSettings: () => VerbexSettings
  isMutationInProgress: () => boolean
}

export function classifyRegistered(
  registered: RegisteredConventionsRead,
): ConventionsLoaded {
  switch (registered.status) {
    case 'ok':
      return {
        mode: 'edit',
        doc: registered.doc,
        sha: registered.sha256,
        reason: '',
      }
    case 'missing':
      return { mode: 'edit', doc: null, sha: null, reason: '' }
    case 'unknown_version':
      return {
        mode: 'unknown_version',
        doc: null,
        sha: registered.sha256,
        reason: registered.reason,
      }
    case 'read_error':
      return {
        mode: 'read_error',
        doc: null,
        sha: registered.sha256,
        status: 'read_error',
        reason: registered.reason,
      }
    default:
      return {
        mode: 'invalid',
        doc: null,
        sha: registered.sha256,
        status: registered.status === 'too_large' ? 'too_large' : 'invalid',
        reason: registered.reason,
      }
  }
}

/**
 * The service skips reading oversized files, so read one here to keep its
 * SHA-256 as the base and to spot a future-version file hiding behind the size.
 */
async function loadClassified(
  app: App,
  service: VaultConventionsService,
): Promise<ConventionsLoaded> {
  const registered = await service.readRegistered()
  if (registered.status !== 'too_large') return classifyRegistered(registered)
  const info = await inspectOversizedConventions(app)
  if (!info) return classifyRegistered(registered)
  return info.futureVersion
    ? {
        mode: 'unknown_version',
        doc: null,
        sha: info.sha256,
        reason: registered.reason,
      }
    : {
        mode: 'invalid',
        doc: null,
        sha: info.sha256,
        status: 'too_large',
        reason: registered.reason,
      }
}

const emptyDraft: ConventionsDraft = {
  folders: {},
  properties: {},
  tags: {},
  rules: [],
}

export function useConventionsEditor(input: UseConventionsEditorInput) {
  const { app, service, getSettings, isMutationInProgress } = input
  const [loaded, setLoaded] = useState<ConventionsLoaded | null>(null)
  const [analysis, setAnalysis] = useState<ConventionsAnalysis | null>(null)
  const [draft, setDraft] = useState<ConventionsDraft>(emptyDraft)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [generalErrors, setGeneralErrors] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)

  const applyLoaded = useCallback((next: ConventionsLoaded) => {
    setLoaded(next)
    setDraft(createConventionsDraft(next.doc))
    setFieldErrors({})
    setGeneralErrors([])
  }, [])

  const generation = useRef(0)
  const [reloading, setReloading] = useState(false)

  const reload = useCallback(async () => {
    const mine = ++generation.current
    setReloading(true)
    try {
      service.invalidateRegistered()
      service.markAnalysisStale()
      const next = await loadClassified(app, service)
      if (mine !== generation.current) return
      applyLoaded(next)
      setAnalysis(service.getAnalysis(getSettings()))
    } finally {
      if (mine === generation.current) setReloading(false)
    }
  }, [app, applyLoaded, getSettings, service])

  useEffect(() => {
    void reload()
  }, [reload])

  const tagged = useMemo(
    () => (loaded ? buildConventionEdits(loaded.doc, draft) : []),
    [loaded, draft],
  )
  const dirty = loaded?.mode === 'edit' && tagged.length > 0
  const readOnly = !loaded || loaded.mode !== 'edit' || saving || reloading

  const save = useCallback(async () => {
    if (!loaded || loaded.mode !== 'edit' || savingRef.current) return
    if (reloading) return
    savingRef.current = true
    setSaving(true)
    setFieldErrors({})
    setGeneralErrors([])
    try {
      const result = await saveConventionsFromUi({
        app,
        service,
        isMutationInProgress,
        baseSha256: loaded.sha,
        baseDoc: loaded.doc,
        edits: tagged.map((item) => item.edit),
      })
      switch (result.status) {
        case 'saved':
          generation.current++
          applyLoaded({
            mode: 'edit',
            doc: result.doc,
            sha: result.sha256,
            reason: '',
          })
          new Notice(t('ui.vaultConventions.savedNotice'))
          break
        case 'no_changes':
          new Notice(t('ui.vaultConventions.noChangesNotice'))
          break
        case 'busy':
          new Notice(t('ui.vaultConventions.busyNotice'))
          break
        case 'external_change':
          new Notice(t('ui.vaultConventions.externalChangeNotice'))
          break
        case 'too_large':
          new Notice(t('ui.vaultConventions.tooLargeNotice'))
          break
        case 'validation_error': {
          const mapped = mapEditErrorsToTargets(
            tagged,
            result.errors,
            formatEditIssue,
          )
          setFieldErrors(mapped.fieldErrors)
          setGeneralErrors(mapped.generalErrors)
          break
        }
        case 'error':
          new Notice(
            t('ui.vaultConventions.saveFailedNotice', {
              reason: result.reason,
            }),
          )
          break
      }
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }, [
    app,
    applyLoaded,
    isMutationInProgress,
    loaded,
    reloading,
    service,
    tagged,
  ])

  const backupAndReset = useCallback(async () => {
    if (!loaded || savingRef.current || reloading) return
    savingRef.current = true
    setSaving(true)
    try {
      const result = await backupAndResetConventionsFromUi({
        app,
        service,
        isMutationInProgress,
        baseSha256: loaded.sha,
      })
      if (result.status === 'reset') {
        generation.current++
        applyLoaded({
          mode: 'edit',
          doc: result.doc,
          sha: result.sha256,
          reason: '',
        })
        new Notice(
          t('ui.vaultConventions.backupResetDone', { path: result.backupPath }),
        )
      } else if (result.status === 'busy') {
        new Notice(t('ui.vaultConventions.busyNotice'))
      } else if (result.status === 'external_change') {
        new Notice(t('ui.vaultConventions.externalChangeNotice'))
      } else {
        new Notice(
          t('ui.vaultConventions.backupResetFailed', {
            reason:
              result.status === 'error'
                ? result.reason
                : t('ui.vaultConventions.fileStatusUnknownVersion'),
          }),
        )
      }
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }, [app, applyLoaded, isMutationInProgress, loaded, reloading, service])

  return {
    loaded,
    analysis,
    draft,
    setDraft,
    fieldErrors,
    generalErrors,
    dirty,
    readOnly,
    saving,
    reloading,
    save,
    reload,
    backupAndReset,
  }
}
