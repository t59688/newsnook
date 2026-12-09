/**
 * Pagination is over Discourse's unfiltered historical notification stream.
 * Individual category tabs are client-side views of the rows we've scanned.
 * A page can contain invisible/filtered-out notifications, so items.length is
 * never a safe offset or a substitute for total_rows_notifications.
 */
/** 游标分页的续页位置：Discourse 的 before_created_at + before_id 原样透传。 */
export interface LinuxDoNotificationCursor {
  beforeCreatedAt: string
  beforeId: string
}

export interface LinuxDoNotificationPagination {
  scanned: number
  totalRows?: number
  nextCursor?: LinuxDoNotificationCursor
}

export interface LinuxDoNotificationPageProgress {
  scannedRows: number
  totalRows?: number
  nextCursor?: LinuxDoNotificationCursor
}

export const emptyLinuxDoNotificationPagination = (): LinuxDoNotificationPagination => ({ scanned: 0 })

export function advanceLinuxDoNotificationPagination(
  previous: LinuxDoNotificationPagination,
  page: LinuxDoNotificationPageProgress,
  reset = false,
): LinuxDoNotificationPagination {
  const totalRows = page.totalRows ?? (reset ? undefined : previous.totalRows)
  const scanned = Math.min(
    totalRows ?? Number.MAX_SAFE_INTEGER,
    reset ? page.scannedRows : Math.max(previous.scanned, page.scannedRows),
  )
  // 游标分页没有算术游标：唯一续页位置是服务端 load_more 携带的 before_*。
  // totalRows 触顶即终止；后台首屏刷新与已读对账不得把游标拖回去
  // （Discourse 的 load_more 在末页之后可能仍然存在）。
  const exhausted = totalRows !== undefined && scanned >= totalRows
  const nextCursor = exhausted
    ? undefined
    : reset || page.scannedRows >= previous.scanned
      ? page.nextCursor
      : previous.nextCursor
  return { scanned, totalRows, nextCursor }
}
