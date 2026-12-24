import { htmlToMarkdown, markdownFileName } from '../../../lib/articleMarkdown'
import type { LinuxDoPost, LinuxDoTopic } from '../types'
import type { LinuxDoTopicService } from './service'

export interface TopicExportProgress { done: number; total: number }
const BATCH_SIZE = 20
const safeLine = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/[\\`*_\[\]<>|]/g, c => '\\' + c)
const author = (u: { username: string; name?: string }) => u.name && u.name !== u.username
  ? `${safeLine(u.name)} (@${safeLine(u.username)})` : `@${safeLine(u.username)}`
const origin = 'https://linux.do'

function renderPost(p: LinuxDoPost, url: string) {
  const lines = [`## [#${p.postNumber} ${p.postNumber === 1 ? '主帖' : '回复'}](${url}/${p.postNumber})`, '',
    `**${author(p)}** · ${safeLine(p.createdAt)}`]
  if (p.replyToPostNumber) lines.push('', `回复 [#${p.replyToPostNumber}](${url}/${p.replyToPostNumber})${p.replyToUser ? ' · ' + author(p.replyToUser) : ''}`)
  lines.push('', htmlToMarkdown(p.cooked, origin) || p.raw?.trim() || '（此楼层没有可导出的正文）')
  const countLike = p.actions.find(a => a.id === 2)?.count
  const reactions = (p.reactions ?? []).filter(r => r.count > 0)
  const heart = reactions.filter(r => r.id === 'heart' || r.id === 'like').map(r => r.count)
  const likes = countLike == null && !heart.length ? undefined : Math.max(countLike ?? 0, ...heart)
  const stats = [...(likes == null ? [] : [`点赞：${likes}`]),
    ...reactions.filter(r => r.id !== 'heart' && r.id !== 'like').map(r => `:${safeLine(r.id)}: × ${r.count}`)]
  if (stats.length) lines.push('', stats.join(' · '))
  if (p.boosts?.length) {
    lines.push('', `**Boost 短评 · ${p.boosts.length}**`, '')
    for (const b of p.boosts) lines.push(`- **${author(b.user)}**：${htmlToMarkdown(b.cooked, origin).replace(/\n/g, '\n  ')}`)
  }
  return lines.join('\n')
}

/** Snapshot the account-visible id stream, not the currently rendered window or highest floor. */
export async function prepareLinuxDoMarkdown(
  service: Pick<LinuxDoTopicService, 'get' | 'loadPosts'>, topicRef: Pick<LinuxDoTopic, 'id' | 'slug'>,
  signal: AbortSignal, onProgress: (p: TopicExportProgress) => void,
) {
  const check = () => { if (signal.aborted) throw new DOMException('已取消导出', 'AbortError') }
  check()
  const topic = await service.get(topicRef.slug, topicRef.id, undefined, signal)
  check()
  if (topic.id !== topicRef.id) throw new Error('主题不匹配，请重新打开帖子后重试。')
  const ids = [...new Set(topic.postStream.stream)]
  if (!ids.length || ids.some(id => !Number.isSafeInteger(id) || id <= 0)) throw new Error('无法读取完整楼层索引。')
  const url = `${origin}/t/${encodeURIComponent(topic.slug || 'topic')}/${topic.id}`
  const allowed = new Set(ids)
  const collected = new Map<number, { floor: number; md: string }>()
  const floors = new Set<number>()
  let firstAuthor = ''
  function collect(posts: LinuxDoPost[]) {
    for (const p of posts) {
      if (!allowed.has(p.id) || collected.has(p.id) || (p.topicId && p.topicId !== topic.id)) continue
      if (!Number.isSafeInteger(p.postNumber) || p.postNumber <= 0 || floors.has(p.postNumber)) throw new Error('楼层索引发生变化，请重新导出。')
      floors.add(p.postNumber)
      if (p.postNumber === 1) firstAuthor = author(p)
      collected.set(p.id, { floor: p.postNumber, md: renderPost(p, url) })
    }
    onProgress({ done: collected.size, total: ids.length })
  }
  collect(topic.postStream.posts)
  const missing = ids.filter(id => !collected.has(id))
  for (let pos = 0; pos < missing.length; pos += BATCH_SIZE) {
    check()
    const batch = missing.slice(pos, pos + BATCH_SIZE)
    const posts = await service.loadPosts(topic.id, batch, signal)
    check()
    collect(posts)
    if (batch.some(id => !collected.has(id))) throw new Error('部分楼层未返回，可能已删除或不可见。本次未生成文件。')
  }
  check()
  if (!floors.has(1)) throw new Error('未能读取主帖，本次未生成文件。')
  const parts = [...collected.values()].sort((a, b) => a.floor - b.floor).map(p => p.md)
  const markdown = [`# ${safeLine(topic.title)}`, '', `[原帖](${url}) · 楼主：${firstAuthor}`,
    '', `发布：${safeLine(topic.createdAt)} · 本次可见楼层：${parts.length} · 浏览：${topic.views} · 主题获赞：${topic.likeCount}`,
    ...(topic.tags.length ? ['', '标签：' + topic.tags.map(safeLine).join('、')] : []), '',
    parts.join('\n\n---\n\n'), ''].join('\n')
  return { markdown, fileName: markdownFileName(`LinuxDO-${topic.id}-${topic.title}`), count: parts.length }
}
