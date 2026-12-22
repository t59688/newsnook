export type ArticleImageMode = 'always' | 'wifi' | 'never'
export type ArticleImageLoading = 'auto' | 'tap' | 'none'

export function normalizeArticleImageMode(value: unknown, legacyWifiOnly: unknown = false): ArticleImageMode {
  if (value === 'always' || value === 'wifi' || value === 'never') return value
  return legacyWifiOnly === true ? 'wifi' : 'always'
}

export function resolveArticleImageLoading(
  mode: ArticleImageMode,
  connectionType: string | null,
): ArticleImageLoading {
  if (mode === 'never') return 'none'
  return mode === 'wifi' && connectionType !== 'wifi' ? 'tap' : 'auto'
}
