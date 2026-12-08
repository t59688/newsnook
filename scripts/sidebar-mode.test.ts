/**
 * 侧边栏模式偏好契约：默认值、归一化、setter 幂等。
 * 设备本地字段（DEVICE_LOCAL_SETTING_FIELDS）的契约由 sync-projection.test.ts 覆盖。
 * 运行：npm run test:sidebar-mode
 */
import assert from 'node:assert/strict'

import {
  DEFAULT_PREFERENCES,
  normalizePreferences,
  setSidebarMode,
  setSourceSectionCollapsed,
} from '../src/sources/preferences'

assert.equal(DEFAULT_PREFERENCES.sidebarMode, false)
assert.equal(DEFAULT_PREFERENCES.sourceSectionCollapsed, false)
assert.equal(normalizePreferences({}).sourceSectionCollapsed, false)
assert.equal(normalizePreferences({ sourceSectionCollapsed: true }).sourceSectionCollapsed, true)
assert.equal(normalizePreferences({ sourceSectionCollapsed: 1 as unknown as boolean }).sourceSectionCollapsed, false)

const collapsed = setSourceSectionCollapsed(DEFAULT_PREFERENCES, true)
assert.equal(collapsed.sourceSectionCollapsed, true)
assert.equal(setSourceSectionCollapsed(collapsed, true), collapsed)
assert.equal(setSourceSectionCollapsed(collapsed, false).sourceSectionCollapsed, false)

assert.equal(normalizePreferences({}).sidebarMode, false)
assert.equal(normalizePreferences({ sidebarMode: true }).sidebarMode, true)
assert.equal(
  normalizePreferences({ sidebarMode: 'yes' as unknown as boolean }).sidebarMode,
  false,
)

const on = setSidebarMode(DEFAULT_PREFERENCES, true)
assert.equal(on.sidebarMode, true)
assert.equal(on.theme, DEFAULT_PREFERENCES.theme)
assert.equal(setSidebarMode(on, true), on)
assert.equal(setSidebarMode(on, false).sidebarMode, false)

console.log('sidebar-mode prefs: ok')