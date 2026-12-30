import { Component } from 'obsidian'

function attempt(clean: () => unknown): void {
  try {
    clean()
  } catch (error) {
    console.error('[Verbex] a rendered block failed to clean up', error)
  }
}

/**
 * The component that owns what one rendering of a message wired up. Code blocks
 * of other plugins (plotly, dataview, ...) remove their own drawings when it is
 * released. One that fails there must neither keep the others from being
 * released nor reach React, which would take the whole chat off the screen.
 */
export function chatRenderChild(view: Component): {
  component: Component
  release: () => void
} {
  const component = new Component()
  const owned: Component[] = []
  const add = component.addChild.bind(component) as Component['addChild']
  component.addChild = (child) => {
    owned.push(child)
    return add(child)
  }
  view.addChild(component)
  return {
    component,
    release: () => {
      for (const child of owned.splice(0).reverse())
        attempt(() => component.removeChild(child))
      attempt(() => view.removeChild(component))
    },
  }
}
