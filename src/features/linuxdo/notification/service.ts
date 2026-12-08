import { decodePrivateMessageMenu, type LinuxDoPrivateMessageFilter, type LinuxDoPrivateMessageItem } from './privateMessages'
import { linuxDoEndpoints } from '../api/endpoints'
import { decodeCurrentUser, decodeNotifications, decodeTopics } from '../api/decode'
import type { LinuxDoApiClient } from '../api/client'
import type { LinuxDoNotification, LinuxDoTopicSummary } from '../types'
import type { LinuxDoNotificationCursor } from './pagination'

export class LinuxDoNotificationService {
  private readonly api: LinuxDoApiClient

  constructor(api: LinuxDoApiClient) {
    this.api = api
  }

  async list(
    options: {
      signal?: AbortSignal
      filter?: 'read' | 'unread'
      cursor?: LinuxDoNotificationCursor
      limit?: number
      scannedSoFar?: number
    } = {},
  ): Promise<{
    items: LinuxDoNotification[]
    nextCursor?: LinuxDoNotificationCursor
    totalRows?: number
    scannedRows: number
  }> {
    const limit = options.limit ?? 60
    const payload = await this.api.getJson<any>(
      linuxDoEndpoints.notifications({ limit, filter: options.filter, cursor: options.cursor }),
      { auth: 'required', signal: options.signal },
    )
    const items = decodeNotifications(payload)
    const rawTotal = payload?.total_rows_notifications
    const totalRowsValue = rawTotal === null || rawTotal === undefined ? Number.NaN : Number(rawTotal)
    const totalRows = Number.isSafeInteger(totalRowsValue) && totalRowsValue >= 0 ? totalRowsValue : undefined
    const scannedRows = Math.min(
      totalRows ?? Number.MAX_SAFE_INTEGER,
      (options.scannedSoFar ?? 0) + limit,
    )
    // 游标分页：offset 已被服务端拒绝，续页游标在 load_more_notifications 里
    // （before_created_at + before_id）。空页即到底，直接截断游标防死循环；
    // Discourse 在末页之后仍可能发 load_more，故不信任该 URL 的存在本身。
    const loadMore = typeof payload?.load_more_notifications === 'string' ? payload.load_more_notifications : ''
    const exhausted = totalRows !== undefined && scannedRows >= totalRows
    let nextCursor: LinuxDoNotificationCursor | undefined
    if (!exhausted && items.length > 0 && loadMore) {
      try {
        const parsed = new URL(loadMore, linuxDoEndpoints.origin)
        const beforeCreatedAt = parsed.searchParams.get('before_created_at') ?? ''
        const beforeId = parsed.searchParams.get('before_id') ?? ''
        if (
          parsed.origin === linuxDoEndpoints.origin &&
          parsed.pathname === '/notifications' &&
          beforeCreatedAt &&
          beforeId
        ) nextCursor = { beforeCreatedAt, beforeId }
      } catch {
        nextCursor = undefined
      }
    }
    return { items, nextCursor, totalRows, scannedRows }
  }

  async recentPrivateMessages(username: string, signal?: AbortSignal): Promise<LinuxDoPrivateMessageItem[]> {
    const payload = await this.api.getJson<unknown>(linuxDoEndpoints.privateMessageMenu(username), { auth: 'required', signal })
    return decodePrivateMessageMenu(payload)
  }

  async privateMessages(
    username: string,
    page = 0,
    signal?: AbortSignal,
    filter: LinuxDoPrivateMessageFilter = 'inbox',
    groupName?: string,
  ): Promise<{ items: LinuxDoTopicSummary[]; nextPage?: number }> {
    const payload = await this.api.getJson<any>(
      linuxDoEndpoints.privateMessages(username, page, filter, groupName),
      { auth: 'required', signal },
    )
    if (!Array.isArray(payload?.topic_list?.topics)) throw new Error('Linux.do 返回了无法识别的私信数据')
    const items = decodeTopics(payload)
    const moreTopicsUrl = typeof payload?.topic_list?.more_topics_url === 'string'
      ? payload.topic_list.more_topics_url
      : ''
    let nextPage: number | undefined
    if (moreTopicsUrl) {
      try {
        const parsed = new URL(moreTopicsUrl, linuxDoEndpoints.origin)
        const value = Number(parsed.searchParams.get('page'))
        nextPage = Number.isInteger(value) && value > page ? value : undefined
      } catch {
        nextPage = undefined
      }
    }
    return { items, nextPage }
  }

  async unreadCount(signal?: AbortSignal): Promise<number> {
    try {
      const current = decodeCurrentUser(await this.api.getJson<any>(
        linuxDoEndpoints.sessionCurrent,
        { auth: 'required', signal },
      ))
      const count = current?.allUnreadNotificationsCount ?? current?.unreadNotifications
      if (count !== undefined) return Math.max(0, Math.trunc(count))
    } catch {
      // Some sessions can still read notifications when session/current is
      // temporarily unavailable. Fall back to the filtered notification list,
      // but never use total_rows_notifications: that is pagination metadata,
      // not the Discourse unread badge count.
    }

    const result = await this.list({ signal, filter: 'unread', limit: 60 })
    return result.items.reduce((count, item) => count + (item.read ? 0 : 1), 0)
  }

  async markRead(id: number): Promise<void> {
    await this.api.putForm(
      linuxDoEndpoints.markNotificationsRead,
      { id },
      { auth: 'required' },
    )
  }

  async markAllRead(): Promise<void> {
    await this.api.putForm(
      linuxDoEndpoints.markNotificationsRead,
      {},
      { auth: 'required' },
    )
  }
}
