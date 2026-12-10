import type { Plugin } from 'obsidian'
import { type Root, createRoot } from 'react-dom/client'

/**
 * React 18 attaches one `selectionchange` listener to a document the first
 * time a root (or portal) lands there, and keeps no handle to remove it. A
 * reloaded plugin bundle has a new random listening marker, so it attaches a
 * second listener, and the old bundle stays reachable through it. This module
 * records those listeners while React registers them and removes them when the
 * plugin unloads. See docs/plans/plugin-reload-leak-2026-12-09.md section 3.2.
 */

type RecordedListener = {
  type: string
  listener: EventListenerOrEventListenerObject
  options: boolean | AddEventListenerOptions | undefined
}

type AddEventListenerFn = Document['addEventListener']

const recorded = new Map<Document, RecordedListener[]>()
let prepared = new WeakSet<Document>()
let released = false
let warnedUnpatchable = false

function documentOf(
  container: Element | DocumentFragment | Document,
): Document {
  const node = container as Node
  if (node.nodeType === 9) return node as Document
  return node.ownerDocument ?? activeDocument
}

function removeRecorded(doc: Document, entry: RecordedListener): void {
  try {
    doc.removeEventListener(entry.type, entry.listener, entry.options)
  } catch {
    // Keep removing the rest.
  }
}

/** Runs `create` while recording the `selectionchange` listeners React adds. */
function withCapture<T>(doc: Document, create: () => T): T {
  const descriptor = Object.getOwnPropertyDescriptor(doc, 'addEventListener')
  // eslint-disable-next-line @typescript-eslint/unbound-method -- called back with `this` below, so the unbound reference is intended
  const previous: AddEventListenerFn = doc.addEventListener
  const wrapper = function (
    this: Document,
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ): void {
    previous.call(this, type, listener, options)
    if (type !== 'selectionchange' || !listener) return
    if (released) {
      removeRecorded(doc, { type, listener, options })
      return
    }
    let list = recorded.get(doc)
    if (!list) {
      list = []
      recorded.set(doc, list)
    }
    list.push({ type, listener, options })
  } as AddEventListenerFn

  try {
    Object.defineProperty(doc, 'addEventListener', {
      value: wrapper,
      configurable: true,
      writable: true,
      enumerable: false,
    })
  } catch {
    if (!warnedUnpatchable) {
      warnedUnpatchable = true
      console.warn(
        '[Verbex] Could not track React selectionchange listeners on this document.',
      )
    }
    return create()
  }

  try {
    return create()
  } finally {
    if (doc.addEventListener === wrapper) {
      try {
        if (descriptor) {
          Object.defineProperty(doc, 'addEventListener', descriptor)
        } else {
          delete (doc as unknown as Record<string, unknown>).addEventListener
        }
      } catch {
        // Leave the wrapper in place; it only records.
      }
    }
  }
}

export function createPluginRoot(container: Element | DocumentFragment): Root {
  return withCapture(documentOf(container), () => createRoot(container))
}

export function preparePluginReactDocument(doc: Document): void {
  if (prepared.has(doc)) return
  prepared.add(doc)
  withCapture(doc, () => createRoot(doc.createElement('div')))
}

export function releasePluginReactDocument(doc: Document): void {
  const list = recorded.get(doc)
  recorded.delete(doc)
  prepared.delete(doc)
  if (!list) return
  for (const entry of list) removeRecorded(doc, entry)
}

export function releaseAllPluginReactDocuments(): void {
  released = true
  const entries = Array.from(recorded.entries())
  recorded.clear()
  prepared = new WeakSet<Document>()
  for (const [doc, list] of entries) {
    for (const entry of list) removeRecorded(doc, entry)
  }
}

export function installPluginReactDocuments(plugin: Plugin): void {
  const workspace = plugin.app.workspace
  // The main window's document: Radix portals without a container land here
  // even when the view itself lives in a popout.
  preparePluginReactDocument(workspace.containerEl.ownerDocument)
  workspace.onLayoutReady(() => {
    const docs = new Set<Document>()
    workspace.iterateAllLeaves((leaf) => {
      const doc = leaf.view?.containerEl?.ownerDocument
      if (doc) docs.add(doc)
    })
    docs.forEach((doc) => preparePluginReactDocument(doc))
  })
  plugin.registerEvent(
    workspace.on('window-open', (_workspaceWindow, win) =>
      preparePluginReactDocument(win.document),
    ),
  )
  plugin.registerEvent(
    workspace.on('window-close', (_workspaceWindow, win) =>
      releasePluginReactDocument(win.document),
    ),
  )
}

/** Test helper: forget all module state. */
export function __resetForTests(): void {
  recorded.clear()
  prepared = new WeakSet<Document>()
  released = false
  warnedUnpatchable = false
}
