import { stringifyUnknown } from '../../utils/stringifyUnknown'

import { type ToolArgs, str } from './localToolCommon'

export function fileListingFilters(tool: string, args: ToolArgs) {
  let name = str(args, 'name')?.trim()
  let folder = str(args, 'folder')
  if (tool === 'list_files' && name && /[/\\]/.test(name)) {
    const parts = name.split(/[/\\]+/).filter(Boolean)
    name = parts.pop()?.trim()
    if (!name) return 'list_files name lacks a filename.'
    const parent = parts.join('/')
    if (
      parent &&
      folder &&
      folder
        .split(/[/\\]+/)
        .filter(Boolean)
        .join('/') !== parent
    )
      return (
        'list_files folder=' +
        JSON.stringify(folder) +
        ' conflicts with folder in name=' +
        JSON.stringify(parent) +
        '.'
      )
    if (parent) folder = parent
  }
  if (
    (args.name !== undefined && typeof args.name !== 'string') ||
    (name &&
      args.name_match !== undefined &&
      !['exact', 'contains'].includes(stringifyUnknown(args.name_match))) ||
    (name && /[/\\]/.test(name))
  )
    return 'list_files name must be a filename or path; name_match must be exact or contains when name is provided.'
  return { name, folder }
}
