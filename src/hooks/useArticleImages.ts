import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState, type ReactNode, type RefObject } from 'react'
import { nativeArticleImageMatcher, revokeBlobUrl } from '../features/proxy/hydrateImages'
import { resolveArticleImageLoading, type ArticleImageLoading, type ArticleImageMode } from '../lib/articleImagePolicy'
import { stageYoutubeEmbedsInHtml } from '../lib/youtubeEmbeds'
import { prepareArticleMediaHtml, type DeferredHostPhase } from '../lib/deferReaderMedia'
import { useNetworkStatus } from './useNetworkStatus'
import { useProgressiveImages } from './useProgressiveImages'

const ArticleImageLoadingContext = createContext<ArticleImageLoading>('auto')
export const useArticleImageLoading = () => useContext(ArticleImageLoadingContext)

export function ArticleImagePolicyProvider({mode, children}: {mode: ArticleImageMode; children: ReactNode}) {
  const {connectionType} = useNetworkStatus()
  return createElement(ArticleImageLoadingContext.Provider, {
    value: resolveArticleImageLoading(mode, connectionType),
    children,
  })
}

const NO_URLS = new Set<string>()
const NO_PHASES = new Map<string, DeferredHostPhase>()
const NO_PLAYABLES = new Map<string, string>()

type ImageEntry = { phase: DeferredHostPhase | 'loaded'; playable?: string }
type ViewState = { owner: object | null; entries: ReadonlyMap<string, ImageEntry> }

/** Reader variants which do not already own a deferred audio/video session. */
export function useArticleImages(
  rootRef: RefObject<HTMLElement | null>,
  html: string,
  options?: { forceNativeFallback?: boolean; imageReferer?: string; stageYoutube?: boolean },
): { html: string; imageLoading: ReturnType<typeof resolveArticleImageLoading> } {
  const imageLoading = useContext(ArticleImageLoadingContext)
  const blocked = imageLoading === 'none'
  const owner = useMemo(() => ({}), [html, blocked])
  const [view, setView] = useState<ViewState>(() => ({ owner: null, entries: new Map() }))
  const blobUrls = useMemo(() => new Set<string>(), [owner])

  useEffect(() => () => {
    blobUrls.forEach(revokeBlobUrl)
  }, [blobUrls])

  const onDeferredPhase = useCallback((url: string, phase: ImageEntry['phase'], playable?: string) => {
    if (playable?.startsWith('blob:')) blobUrls.add(playable)
    setView(previous => {
      const entries = previous.owner === owner ? new Map(previous.entries) : new Map<string, ImageEntry>()
      entries.set(url, {phase, playable})
      return {owner, entries}
    })
  }, [blobUrls, owner])

  const presentation = useMemo(() => {
    if (view.owner !== owner || !view.entries.size) return {unlockedUrls: NO_URLS, phases: NO_PHASES, playableSrcByUrl: NO_PLAYABLES}
    const unlockedUrls = new Set<string>()
    const phases = new Map<string, DeferredHostPhase>()
    const playableSrcByUrl = new Map<string, string>()
    for (const [url, {phase, playable}] of view.entries) {
      if (phase === 'loaded') {
        unlockedUrls.add(url)
        if (playable) playableSrcByUrl.set(url, playable)
      } else phases.set(url, phase)
    }
    return {unlockedUrls, phases, playableSrcByUrl}
  }, [owner, view])

  const stagedHtml = useMemo(() => options?.stageYoutube ? stageYoutubeEmbedsInHtml(html) : html, [html, options?.stageYoutube])
  const safeHtml = useMemo(() => prepareArticleMediaHtml(stagedHtml, {
    images: imageLoading,
    autoLoadAv: true,
    requiresNativeImage: nativeArticleImageMatcher(),
    ...presentation,
  }), [stagedHtml, imageLoading, presentation])

  useProgressiveImages(rootRef, safeHtml, imageLoading !== 'none' && Boolean(html), {
    autoLoad: imageLoading === 'auto', onDeferredPhase,
    forceNativeFallback: options?.forceNativeFallback, imageReferer: options?.imageReferer,
  })
  return {html: safeHtml, imageLoading}
}
