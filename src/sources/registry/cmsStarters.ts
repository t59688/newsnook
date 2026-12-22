import type { NewsSource } from './model'

export type CmsStarterTopic = 'movies-and-tv' | 'classics'
export type CmsVideoCatalog = 'plex' | 'mosfilm'

interface CmsStarterDefinition {
  source: NewsSource
  topic: CmsStarterTopic
  description: string
  category: string
}

function starter(id: string, name: string, label: string, url: string,
  topic: CmsStarterTopic, description: string, category: string): CmsStarterDefinition {
  return {
    source: { id: 'cms-starter-' + id, name, label, url, group: 'special', kind: 'web-catalog', workspaceOnly: true, enabled: false },
    topic, description, category,
  }
}

/** User-selectable video sites use the normal CMS directory and in-app player. */
export const CMS_STARTER_PRESETS: readonly CmsStarterDefinition[] = [
  starter('qiyunzl', '看看影院', '看看影院', 'https://qiyunzl.cn/',
    'movies-and-tv', '浏览电影、剧集等影视栏目。', '电影 · 剧集'),
  starter('nnyy', '努努影院', '努努影院', 'https://nnyy.in/',
    'movies-and-tv', '浏览电影、剧集和动漫栏目。', '电影 · 剧集 · 动漫'),
]

/** Legacy official-playback identities, kept for existing links but not offered as presets. */
export const CMS_STARTERS: readonly (CmsStarterDefinition & { provider: CmsVideoCatalog })[] = [
  { ...starter('plex', 'Plex 影视', 'Plex', 'https://watch.plex.tv/zh/on-demand',
    'movies-and-tv', '电影和完整剧集，支持按类型浏览。', '电影 · 剧集'), provider: 'plex' },
  { ...starter('mosfilm', '莫斯科电影制片厂', 'Mosfilm', 'https://www.mosfilm.ru/cinema/films/?tags=online',
    'classics', '制片厂官方点播片库，收录经典剧情片与修复版。', '经典电影'), provider: 'mosfilm' },
]

export function getCmsVideoCatalog(source: NewsSource) {
  return CMS_STARTERS.find(item => item.source.id === source.id && item.source.url === source.url)?.provider
}
