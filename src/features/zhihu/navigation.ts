import type { RouteAction, RouteFrame, ZhihuRoute, ZhihuSearchState } from './types'

export function zhihuRouteKey(route: ZhihuRoute): string {
  switch (route.screen) {
    case 'feed':
      return `feed:${route.mode}`
    case 'entity':
      return `entity:${route.ref.kind}:${route.ref.id}`
    case 'search':
      return `search:${route.restrictedMemberHashId ?? 'all'}:${route.query}`
    case 'editor':
      return `editor:${route.localDraftId}`
    case 'collections':
      return `collections:${route.urlToken}`
    case 'conversation':
      return `conversation:${route.peerId}`
    default:
      return route.screen
  }
}

/**
 * Feature-local navigation reducer. No browser history/router dependency.
 *
 * `push` 同目标采用 replace 语义，避免双击/重复站内链接制造无限重复栈；不同目标才真正 push。
 * `replace` 显式替换当前页，`back` 在空栈/单根栈上保持不变，由宿主决定是否退出工作区。
 */
export function reduceRoutes(frames: RouteFrame[], action: RouteAction): RouteFrame[] {
  switch (action.type) {
    case 'finishEditor': {
      // A published or submitted draft is no longer an interactive destination.
      let end = frames.length
      while (end && frames[end - 1].route.screen === 'editor') end--
      const origin = frames.slice(0, end)
      if (!origin.length) origin.push(createZhihuRootFrame())
      const route: ZhihuRoute = { screen: 'entity', ref: action.result }
      if (zhihuRouteKey(origin[origin.length - 1].route) === zhihuRouteKey(route)) return origin
      return [...origin, { route, scrollTop: 0 }]
    }
    case 'openDraft': {
      const current = frames.at(-1)?.route
      return reduceRoutes(frames, {
        type: current?.screen === 'editor' && current.localDraftId !== 'new' ? 'replace' : 'push',
        frame: { route: { screen: 'editor', localDraftId: action.id }, scrollTop: 0 },
      })
    }
    case 'deleteDraft':
      return frames.at(-1)?.route.screen === 'editor'
        ? (frames.length > 1 ? frames.slice(0, -1) : [createZhihuRootFrame()])
        : frames
    case 'reset':
      return [action.frame]
    case 'replace':
      return frames.length ? [...frames.slice(0, -1), action.frame] : [action.frame]
    case 'push': {
      const current = frames.at(-1)
      if (current && zhihuRouteKey(current.route) === zhihuRouteKey(action.frame.route)) {
        return [...frames.slice(0, -1), action.frame]
      }
      // Opening the containing question from an answer restores its existing list position.
      const parent = frames.at(-2)
      if (!action.frame.anchor && current?.route.screen === 'entity' && current.route.ref.kind === 'answer'
        && parent?.route.screen === 'entity' && parent.route.ref.kind === 'question'
        && zhihuRouteKey(parent.route) === zhihuRouteKey(action.frame.route)) return frames.slice(0, -1)
      return [...frames, action.frame]
    }
    case 'back':
      return frames.length > 1 ? frames.slice(0, -1) : frames
  }
}

/** Ignore an async create/copy/delete/publish result after the user navigates elsewhere. */
export function applyEditorResult(frames: RouteFrame[], sourceKey: string,
  action: Extract<RouteAction, { type: 'finishEditor' | 'openDraft' | 'deleteDraft' }>): RouteFrame[] {
  const current = frames.at(-1)
  if (current?.route.screen !== 'editor' || zhihuRouteKey(current.route) !== sourceKey) return frames
  return reduceRoutes(frames, action)
}

export function createZhihuRootFrame(mode: 'recommended' | 'hot' | 'following' = 'recommended'): RouteFrame {
  return { route: { screen: 'feed', mode }, scrollTop: 0 }
}

export function updateCurrentSearchState(frames: RouteFrame[], searchState: ZhihuSearchState): RouteFrame[] {
  const current = frames.at(-1)
  if (!current || current.route.screen !== 'search') return frames
  return [...frames.slice(0, -1), { ...current, searchState }]
}
