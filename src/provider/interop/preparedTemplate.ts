import type { CommitPreparation } from './commitProtocol'

/** A new file names its template; a replacement has no field for it and names it among its inputs. */
export function preparedWith(
  { mode, saveOptions, template }: CommitPreparation,
  { path, sha256 }: { path: string; sha256: string },
): boolean {
  const inputs = saveOptions.inputDependencies
  const named =
    mode === 'overwrite' && Array.isArray(inputs) ? inputs : [template]
  return named.some((item) => {
    const input = item as { path?: unknown; sha256?: unknown } | null
    return input?.path === path && input.sha256 === sha256
  })
}
