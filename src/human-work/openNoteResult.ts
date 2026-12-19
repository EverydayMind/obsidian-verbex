import type { WorkspaceLeaf } from 'obsidian'

import { NOTE_RESULT_VIEW_TYPE } from '../constants'
import type VerbexPlugin from '../main'

import type { NoteResultJob } from './noteResultJobs'
import { NoteResultView } from './NoteResultView'

const latestRequests = new WeakMap<VerbexPlugin, number>()
const preparing = new WeakMap<WorkspaceLeaf, Promise<void>>()

async function prepare(leaf: WorkspaceLeaf) {
  await leaf.loadIfDeferred()
  if (leaf.view.getViewType() !== NOTE_RESULT_VIEW_TYPE)
    await leaf.setViewState({ type: NOTE_RESULT_VIEW_TYPE, active: true })
}

export async function openNoteResult(
  plugin: VerbexPlugin,
  job: NoteResultJob,
): Promise<void> {
  const requestId = (latestRequests.get(plugin) ?? 0) + 1
  latestRequests.set(plugin, requestId)
  const workspace = plugin.app.workspace
  const leaf =
    workspace.getLeavesOfType(NOTE_RESULT_VIEW_TYPE)[0] ??
    workspace.getRightLeaf(false)
  if (!leaf) return
  let pending = preparing.get(leaf)
  if (!pending) {
    pending = prepare(leaf).finally(() => preparing.delete(leaf))
    preparing.set(leaf, pending)
  }
  await pending
  if (
    latestRequests.get(plugin) !== requestId ||
    !(leaf.view instanceof NoteResultView)
  )
    return
  leaf.view.start(job, requestId)
  await workspace.revealLeaf(leaf)
}
