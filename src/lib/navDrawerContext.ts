import { createContext, useContext } from 'react'

/**
 * 侧边栏模式下，各页面（我的 / 设置栈）借此打开导航抽屉。
 * 标准模式与桌面布局下值为 null，消费方据此不渲染触发点。
 */
export const NavDrawerOpenContext = createContext<(() => void) | null>(null)

export function useOpenNavDrawer(): (() => void) | null {
  return useContext(NavDrawerOpenContext)
}