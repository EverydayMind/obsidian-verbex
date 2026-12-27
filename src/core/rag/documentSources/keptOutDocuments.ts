import { isAiPrivatePath } from '../../../security/aiPrivatePaths'
import { VerbexSettings } from '../../../settings/schema/setting.types'

import {
  documentSettings,
  isInternalPath,
  matchesSourcePattern,
} from './indexableSources'

/**
 * True for a document in a place that the user or the plugin keeps out of the search, whatever its
 * format. A document that is only not indexed (its format, or the folders chosen for documents) is not.
 */
export function isDocumentKeptOut(
  path: string,
  settings?: VerbexSettings,
): boolean {
  const included = settings?.ragOptions.includePatterns ?? []
  return (
    isAiPrivatePath(path) ||
    isInternalPath(path) ||
    [
      ...(settings?.verbex.search.excludePaths ?? []),
      ...(settings?.ragOptions.excludePatterns ?? []),
      ...documentSettings(settings).excludePaths,
    ].some((pattern) => matchesSourcePattern(path, pattern)) ||
    (included.length > 0 &&
      !included.some((pattern) => matchesSourcePattern(path, pattern)))
  )
}
