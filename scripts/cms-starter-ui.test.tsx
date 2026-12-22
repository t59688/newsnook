import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { parseHTML } from 'linkedom'
import React, { act } from 'react'
import { CMS_STARTER_PRESETS } from '../src/sources/registry/cmsStarters'
import { buildCmsShelf, CMS_STARTER_SELECTION_KEY } from '../src/features/siteCatalog/starterSelection'
import { useCmsStarterSelection } from '../src/features/siteCatalog/useCmsStarterSelection'
import type { NewsSource } from '../src/sources/registry/model'

registerHooks({
  load(url, context, next) {
    if (url.endsWith('.css')) return { format: 'module', source: 'export default ""', shortCircuit: true }
    return next(url, context)
  },
})

const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
const cache = new Map<string, string>()
let writeFails = false
const requests: unknown[] = []
Object.assign(globalThis, {
  window, document: window.document, Node: window.Node, Element: window.Element,
  HTMLElement: window.HTMLElement, React, IS_REACT_ACT_ENVIRONMENT: true,
  localStorage: {
    getItem: (key: string) => cache.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (writeFails) throw Error('Disk full')
      cache.set(key, value)
    },
  },
  fetch: (...args: unknown[]) => { requests.push(args); throw Error('Unexpected request') },
})
Object.defineProperties(window, { innerWidth: { value: 393 }, innerHeight: { value: 873 } })
const { createRoot } = await import('react-dom/client')
const { PresetSwitcher } = await import('../src/components/PresetSwitcher')
const { DrawerScenes } = await import('../src/components/DrawerScenes')
const root = createRoot(document.getElementById('root')!)
const articleSite = CMS_STARTER_PRESETS[0].source
const custom = { ...articleSite, id: 'custom-film-archive', name: '自定义片库' }
const selected: string[] = []
let adds = 0, drawerCloses = 0, newsSelections = 0
const backRef = { current: null }

function Fixture({ mode, customSources = [] }: { mode: 'drawer' | 'tabbar'; customSources?: NewsSource[] }) {
  const [ids, update] = useCmsStarterSelection()
  const { sources, starters } = buildCmsShelf(customSources, ids)
  const props = {
    activeName: '原来的新闻场景',
    items: [],
    onSelect: () => { newsSelections++ },
    onManage: () => undefined,
    cmsSites: sources.map(s => ({ id: s.id, name: s.name, url: s.url, managed: !s.workspaceOnly })),
    cmsStarters: starters, onToggleCmsStarter: update,
    onSelectCms: (id: string) => { selected.push(id) },
    onAddCms: () => { adds++ },
  }
  return mode === 'tabbar' ? <PresetSwitcher {...props} variant="tabbar" /> :
    <DrawerScenes model={props} back={() => undefined} close={() => { drawerCloses++ }} backRef={backRef} />
}
const el = (selector: string) => {
  const target = document.querySelector<HTMLButtonElement>(selector)
  assert.ok(target, selector)
  return target
}
const click = async (node: HTMLButtonElement) => { await act(async () => node.click()) }
const showTabbarCms = async () => {
  await click(el('button[aria-haspopup="dialog"]'))
  await click(el('[role="tab"]:last-child'))
}
const cmsGuide = () => el('.cms-starter-overview')
const cmsSwitch = () => el('[role="switch"][aria-label="开启 ' + articleSite.name + '"]')

try {
  await act(async () => root.render(<Fixture mode="tabbar" />))
  await showTabbarCms()
  assert.equal(cmsGuide().getAttribute('aria-expanded'), 'true', 'first-time guide should be visible automatically')
  assert.equal(document.querySelectorAll('[role="switch"][aria-checked="false"]').length, CMS_STARTER_PRESETS.length)
  assert.equal(document.querySelector('.cms-starter [aria-label^="打开 "]'), null)
  assert.equal(cache.get(CMS_STARTER_SELECTION_KEY), undefined)

  writeFails = true
  await click(cmsSwitch())
  assert.equal(cmsSwitch().getAttribute('aria-checked'), 'false')
  assert.equal(document.querySelector('.cms-starter [role="alert"]')?.textContent, '设置没有保存，请重试。')
  writeFails = false
  await click(cmsSwitch())
  assert.equal(cmsSwitch().getAttribute('aria-checked'), 'true')
  assert.equal(cmsGuide().getAttribute('aria-expanded'), 'true', 'enable should not collapse the current guide')
  assert.deepEqual(selected, [], 'enable alone never opens a site')
  assert.equal(document.querySelector('.cms-starter [role="alert"]'), null)
  assert.deepEqual(JSON.parse(cache.get(CMS_STARTER_SELECTION_KEY)!), [articleSite.id])
  await click(el('[aria-label="打开 ' + articleSite.name + '"]'))
  assert.equal(document.querySelector('[role="dialog"]'), null)
  assert.deepEqual(selected, [articleSite.id])
  await showTabbarCms()
  assert.equal(cmsGuide().getAttribute('aria-expanded'), 'false', 'existing shelves keep the guide compact on reopen')
  await click(cmsGuide())
  await click(cmsSwitch())
  assert.equal(cmsSwitch().getAttribute('aria-checked'), 'false')
  assert.equal(document.querySelector('.cms-starter [aria-haspopup="menu"]'), null, 'management belongs in the CMS menu, not in the starter card')
  await click(el('button[aria-label="CMS 站点菜单"]'))
  assert.equal(document.querySelector('button[aria-label="CMS 站点菜单"]')?.getAttribute('aria-expanded'), 'true')
  const add = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(node => node.textContent?.includes('添加影视站点'))
  assert.ok(add)
  await click(add)
  assert.equal(adds, 1)
  assert.equal(document.querySelector('[role="dialog"]'), null)

  await act(async () => root.render(<Fixture key="drawer" mode="drawer" />))
  assert.equal(document.querySelectorAll('[role="switch"][aria-checked="false"]').length, CMS_STARTER_PRESETS.length)
  await click(cmsSwitch())
  assert.equal(drawerCloses, 0)
  assert.deepEqual(selected, [articleSite.id])
  await click(el('[aria-label="打开 ' + articleSite.name + '"]'))
  assert.equal(drawerCloses, 1)
  assert.deepEqual(selected, [articleSite.id, articleSite.id])

  await act(async () => root.render(<Fixture key="drawer-custom" mode="drawer" customSources={[custom]} />))
  assert.equal(cmsGuide().getAttribute('aria-expanded'), 'false')
  await click(cmsGuide())
  assert.equal(document.querySelectorAll('[role="switch"]').length, CMS_STARTER_PRESETS.length - 1)
  assert.match(document.querySelector('.cms-starter [data-state="custom"]')?.textContent ?? '', /已自定义/)
  assert.match(document.querySelector('.scene-choice')?.textContent ?? '', /自定义片库/)
  await click(el('button[aria-label="CMS 站点菜单"]'))
  const sidebarAdd = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(node => node.textContent?.includes('添加影视站点'))
  assert.ok(sidebarAdd, 'the sidebar shares the same CMS menu')
  await click(sidebarAdd)
  assert.equal(adds, 2)
  assert.equal(drawerCloses, 2)
  assert.deepEqual(requests, [], 'opening the guide and changing preferences must not reach sites')
  assert.equal(newsSelections, 0)
  console.log('CMS starter UI: tabbar and sidebar opt-in, persistence, explicit navigation, custom duplication, failed writes, add and no network passed')
} finally {
  await act(async () => root.unmount())
}
