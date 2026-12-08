import assert from 'node:assert/strict'
import { LinuxDoNotificationService } from '../src/features/linuxdo/notification/service'
import { advanceLinuxDoNotificationPagination, emptyLinuxDoNotificationPagination } from '../src/features/linuxdo/notification/pagination'
import { linuxDoNotificationMatchesFilter } from '../src/features/linuxdo/notification/model'

// Discourse 分页分支已改为游标分页：offset 被服务端拒绝，续页位置在
// load_more_notifications 的 before_created_at + before_id 里。
const calls: string[] = []
const CURSOR = { beforeCreatedAt: '2026-10-01T00:00:00Z', beforeId: '941' }
const LOAD_MORE = `/notifications?before_created_at=${encodeURIComponent(CURSOR.beforeCreatedAt)}&before_id=${CURSOR.beforeId}&limit=60`

const service = new LinuxDoNotificationService({
  getJson: async (url: string) => {
    const parsed = new URL(url)
    const beforeId = parsed.searchParams.get('before_id')
    calls.push(beforeId ?? 'first')
    const rows = beforeId === null
      ? Array.from({ length: 60 }, (_, i) => ({ id: 1000 - i, notification_type: 5, created_at: '2026-10-01T00:00:00Z', read: true }))
      : [{ id: 100, notification_type: 1, created_at: '2026-09-01T00:00:00Z', read: true }]
    return {
      notifications: rows,
      total_rows_notifications: 61,
      load_more_notifications: LOAD_MORE,
    }
  },
} as any)

const first = await service.list()
assert.equal(first.scannedRows, 60)
assert.equal(first.totalRows, 61)
assert.deepEqual(first.nextCursor, CURSOR)
assert.equal(first.items.filter(x => linuxDoNotificationMatchesFilter(x, 'mentions')).length, 0)

const second = await service.list({ cursor: first.nextCursor, scannedSoFar: 60 })
assert.equal(second.nextCursor, undefined, 'last page must terminate despite a load-more URL')
assert.equal(second.scannedRows, 61)
assert.equal(second.items.filter(x => linuxDoNotificationMatchesFilter(x, 'mentions')).length, 1)
assert.deepEqual(calls, ['first', CURSOR.beforeId])

const page1 = advanceLinuxDoNotificationPagination(emptyLinuxDoNotificationPagination(), first, true)
const page2 = advanceLinuxDoNotificationPagination(page1, second)
assert.deepEqual(page2, { scanned: 61, totalRows: 61, nextCursor: undefined })
const staleRefresh = advanceLinuxDoNotificationPagination(page2, first)
assert.deepEqual(staleRefresh, page2, 'background refresh must not rewind the scanned cursor')
const refreshed = advanceLinuxDoNotificationPagination(page2, first, true)
assert.deepEqual(refreshed.nextCursor, CURSOR, 'explicit refresh restarts pagination')

const noTotal = new LinuxDoNotificationService({ getJson: async () => ({
  notifications: [], load_more_notifications: LOAD_MORE,
}) } as any)
assert.equal((await noTotal.list()).nextCursor, undefined, 'an empty page cannot loop forever when total is missing')
console.log('linuxdo-notification-pagination: ok')