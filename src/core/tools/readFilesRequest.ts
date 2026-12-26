export function requestedReadPaths(paths: unknown): string[] {
  return Array.isArray(paths)
    ? paths
        .filter((path): path is string => typeof path === 'string')
        .map((path) => path.trim())
        .filter(Boolean)
    : []
}
