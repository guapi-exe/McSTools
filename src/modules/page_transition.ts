import type {RouteLocationNormalized} from 'vue-router'

const navOrder = ['home', 'tools', 'schematic', 'others', 'individuation', 'report', 'about', 'setting']
const toolbarOnly = new Set(['tools', 'schematic', 'others'])
const scrollMemories = new Map<string, number>()
const movingSurfaces = new WeakMap<Element, HTMLElement>()
let nextScrollTop = 0
let direction: 'forward' | 'backward' | undefined
let moveToolbar = false

function scrollContainer() {
  return document.querySelector<HTMLElement>('.scroll-container')
}

export function onPageChange(to: RouteLocationNormalized, from: RouteLocationNormalized) {
  if (to.name === from.name) return
  const fromName = String(from.name ?? '')
  const toName = String(to.name ?? '')
  const container = scrollContainer()
  if (fromName && container) scrollMemories.set(fromName, container.scrollTop)
  nextScrollTop = scrollMemories.get(toName) ?? 0

  const fromIndex = navOrder.indexOf(fromName)
  const toIndex = navOrder.indexOf(toName)
  direction = fromIndex < 0 || toIndex < 0 ? undefined : toIndex > fromIndex ? 'forward' : 'backward'
  moveToolbar = toolbarOnly.has(toName)
}

export function enterPage(page: Element) {
  const container = scrollContainer()
  if (container) container.scrollTo({top: nextScrollTop, behavior: 'instant'})
  if (!direction || !(page instanceof HTMLElement)) return
  // Move only the header above fixed library content and expensive editors.
  const surface = moveToolbar ? page.querySelector<HTMLElement>('.workspace-header, .v-toolbar__content') : page
  if (surface) {
    surface.dataset.pageMotion = direction
    movingSurfaces.set(page, surface)
  }
}

export function leavePage(page: Element, done: () => void) {
  const surface = movingSurfaces.get(page)
  if (surface) {
    delete surface.dataset.pageMotion
    movingSurfaces.delete(page)
  }
  // Detach the outgoing KeepAlive view before restoring the incoming scroll.
  done()
}
