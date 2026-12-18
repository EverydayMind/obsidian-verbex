import { FOLDER_CHECK_VIEW_TYPE } from '../constants'
import type VerbexPlugin from '../main'

export async function openFolderCheck(
  plugin: VerbexPlugin,
  folder: string,
): Promise<void> {
  const workspace = plugin.app.workspace
  const leaf =
    workspace.getLeavesOfType(FOLDER_CHECK_VIEW_TYPE)[0] ??
    workspace.getRightLeaf(false)
  if (!leaf) return
  await leaf.setViewState({
    type: FOLDER_CHECK_VIEW_TYPE,
    active: true,
    state: { folder, recursive: true },
  })
  await workspace.revealLeaf(leaf)
}
