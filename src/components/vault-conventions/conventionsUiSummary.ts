import type {
  ConventionsAnalysis,
  NameFormat,
  ObservedFolder,
  ObservedProperty,
  ValueShape,
} from '../../core/vault-conventions/conventionsObservations'
import type { RegisteredConventionsRead } from '../../core/vault-conventions/VaultConventionsService'
import { t } from '../../i18n'

function shapeLabel(shape: ValueShape): string {
  switch (shape) {
    case 'link':
      return t('ui.vaultConventions.shapeLink')
    case 'date':
      return t('ui.vaultConventions.shapeDate')
    case 'time':
      return t('ui.vaultConventions.shapeTime')
    case 'number':
      return t('ui.vaultConventions.shapeNumber')
    case 'boolean':
      return t('ui.vaultConventions.shapeBoolean')
    case 'list':
      return t('ui.vaultConventions.shapeList')
  }
}

function nameFormatLabel(format: NameFormat): string {
  switch (format) {
    case 'YYYY-MM-DD':
      return format
    case 'YYYY-MM-DD title':
      return t('ui.vaultConventions.nameFormatDateTitle')
    case 'YYYY title':
      return t('ui.vaultConventions.nameFormatYearTitle')
    case 'numeric prefix':
      return t('ui.vaultConventions.nameFormatNumericPrefix')
  }
}

function propertySummaryToken(prop: ObservedProperty): string {
  if (prop.dominantValue !== undefined) {
    return `${prop.key}=${prop.dominantValue}`
  }
  if (prop.enumeration && prop.values.length > 0) {
    const vals = prop.values.map((v) => `${v.name} ${v.count}`).join(', ')
    return `${prop.key}(${vals})`
  }
  if (prop.shape) {
    const targets = prop.linkFolders.map((f) => f.name).join(', ')
    return `${prop.key}(${shapeLabel(prop.shape)}${targets ? ` → ${targets}` : ''})`
  }
  return prop.key
}

export function formatFolderObservationSummary(folder: ObservedFolder): string {
  const parts: string[] = [
    t('ui.vaultConventions.summaryNotes', { count: folder.noteCount }),
  ]
  if (folder.nameFormat) {
    parts.push(
      t('ui.vaultConventions.summaryNameFormat', {
        format: nameFormatLabel(folder.nameFormat),
      }),
    )
  }
  const dominantSet = new Set(folder.dominantKeys)
  const dominantProps = folder.properties.filter((p) => dominantSet.has(p.key))
  if (dominantProps.length > 0) {
    parts.push(
      t('ui.vaultConventions.summaryProperties', {
        keys: dominantProps.map(propertySummaryToken).join(', '),
      }),
    )
  }
  if (folder.tags.length > 0) {
    parts.push(
      t('ui.vaultConventions.summaryTags', {
        tags: folder.tags.map((tag) => `#${tag.name}`).join(' '),
      }),
    )
  }
  if (folder.templates.length > 0) {
    parts.push(
      t('ui.vaultConventions.summaryTemplates', {
        templates: folder.templates.join(', '),
      }),
    )
  }
  return parts.join(' · ')
}

export function formatPropertyObservationSummary(
  prop: ObservedProperty,
): string {
  const parts: string[] = [
    t('ui.vaultConventions.summaryNotes', { count: prop.noteCount }),
  ]
  if (prop.shape) {
    const targets = prop.linkFolders
      .map((f) => `${f.name} ${f.percent}%`)
      .join(', ')
    parts.push(`${shapeLabel(prop.shape)}${targets ? ` (${targets})` : ''}`)
  }
  if (prop.dominantValue !== undefined) {
    parts.push(`${prop.key}=${prop.dominantValue}`)
  } else if (prop.enumeration && prop.values.length > 0) {
    const vals = prop.values
      .slice(0, 6)
      .map((v) => `${v.name} ${v.count}`)
      .join(', ')
    parts.push(vals)
    if (prop.otherValues > 0) {
      parts.push(
        t('ui.vaultConventions.summaryOtherValues', {
          values: prop.otherValues,
        }),
      )
    }
  }
  if (prop.variants.length > 0) {
    parts.push(
      t('ui.vaultConventions.summaryVariants', {
        groups: prop.variants.map((group) => group.join(' / ')).join(', '),
      }),
    )
  }
  return parts.join(' · ')
}

export function formatTagObservationSummary(
  tag: ConventionsAnalysis['tags'][number],
): string {
  const parts: string[] = [
    t('ui.vaultConventions.summaryNotes', { count: tag.count }),
  ]
  if (tag.folders.length > 0) {
    parts.push(
      t('ui.vaultConventions.summaryFolders', {
        folders: tag.folders.map((f) => `${f.name} ${f.count}`).join(', '),
      }),
    )
  }
  if (tag.cooccurring.length > 0) {
    parts.push(
      t('ui.vaultConventions.summaryCooccurring', {
        tags: tag.cooccurring.map((item) => `#${item.name}`).join(' '),
      }),
    )
  }
  return parts.join(' · ')
}

export function formatRegisteredStatus(
  registered: RegisteredConventionsRead | null,
): string {
  if (!registered || registered.status === 'missing') {
    return t('ui.vaultConventions.statusRegisteredEmpty')
  }
  if (registered.status === 'ok') {
    return t('ui.vaultConventions.statusRegisteredCounts', {
      folders: registered.doc.folders.length,
      properties: registered.doc.properties.length,
      tags: registered.doc.tags.length,
      rules: registered.doc.rules.length,
    })
  }
  return t('ui.vaultConventions.statusFileError', {
    status: fileStatusLabel(registered.status),
  })
}

export function fileStatusLabel(
  status: 'invalid' | 'unknown_version' | 'too_large' | 'read_error',
): string {
  switch (status) {
    case 'invalid':
      return t('ui.vaultConventions.fileStatusInvalid')
    case 'unknown_version':
      return t('ui.vaultConventions.fileStatusUnknownVersion')
    case 'too_large':
      return t('ui.vaultConventions.fileStatusTooLarge')
    case 'read_error':
      return t('ui.vaultConventions.fileStatusReadError')
  }
}

export function formatObservedStatus(
  analysis: ConventionsAnalysis | null,
): string {
  if (!analysis) return t('ui.vaultConventions.statusObservedPending')
  if (analysis.skipped) {
    return t('ui.vaultConventions.statusObservedSkipped', {
      notes: analysis.scannedCount,
    })
  }
  return t('ui.vaultConventions.statusObservedSummary', {
    folders: analysis.folders.length,
    notes: analysis.noteCount,
    ms: Math.round(analysis.elapsedMs),
  })
}
