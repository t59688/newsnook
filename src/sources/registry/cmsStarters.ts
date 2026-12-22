import type { NewsSource } from './model'

export type CmsStarterTopic = 'movies-and-tv' | 'classics'
export type CmsVideoCatalog = 'plex' | 'mosfilm'

interface CmsStarterDefinition {
  source: NewsSource
  topic: CmsStarterTopic
  provider: CmsVideoCatalog
  description: string
  category: string
}

function starter(id: CmsVideoCatalog, name: string, label: string, url: string,
  topic: CmsStarterTopic, description: string, category: string): CmsStarterDefinition {
  return {
    source: { id: 'cms-starter-' + id, name, label, url, group: 'special', kind: 'web-catalog', workspaceOnly: true, enabled: false },
    topic, provider: id, description, category,
  }
}

/** First-party movie catalogs handled by their own playback pages. */
export const CMS_STARTERS: readonly CmsStarterDefinition[] = [
  starter('plex', 'Plex 影视', 'Plex', 'https://watch.plex.tv/zh/on-demand',
    'movies-and-tv', '电影和完整剧集，支持按类型浏览。', '电影 · 剧集'),
  starter('mosfilm', '莫斯科电影制片厂', 'Mosfilm', 'https://www.mosfilm.ru/cinema/films/?tags=online',
    'classics', '制片厂官方点播片库，收录经典剧情片与修复版。', '经典电影'),
]

export function getCmsVideoCatalog(source: NewsSource) {
  return CMS_STARTERS.find(item => item.source.id === source.id && item.source.url === source.url)?.provider
}
