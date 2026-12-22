import { Capacitor } from '@capacitor/core'
import { useId, useMemo, useState } from 'react'
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Globe,
  LoaderCircle,
  Route,
  Shield,
  XCircle,
} from 'lucide-react'

import { SettingsSection, SettingsShell } from '../../components/SettingsShell'
import type { ArticleImageMode } from '../../lib/articleImagePolicy'
import { ToggleSwitch } from '../../components/ToggleSwitch'
import { proxyModeLabel, proxyProtocolLabel } from '../../features/proxy/config'
import { currentProxyRuntime } from '../../features/proxy/runtime'
import { parseProxyAddress } from '../../features/proxy/service'
import { testProxyConnection } from '../../features/proxy/testConnection'
import { browserTunnelUnsupportedReason } from '../../features/proxy/transport'
import type { ProxyMode, ProxyPrefs, ProxyTestResult } from '../../features/proxy/types'

interface Props {
  prefs: ProxyPrefs
  wifiOnlyAutoLoadMedia: boolean
  articleImageMode: ArticleImageMode
  onArticleImageModeChange: (mode: ArticleImageMode) => void
  onChange: (prefs: ProxyPrefs) => void
  onWifiOnlyAutoLoadMediaChange: (enabled: boolean) => void
  onBack: () => void
}

const ARTICLE_IMAGE_OPTIONS: readonly { mode: ArticleImageMode; label: string; description: string }[] = [
  { mode: 'always', label: '始终加载', description: '打开文章时自动显示图片' },
  { mode: 'wifi', label: '仅 Wi-Fi 自动加载', description: '未连 Wi-Fi 或网络类型未知时，点按图片后加载' },
  { mode: 'never', label: '不加载', description: '在线阅读、稍后读和预存均不下载文章图片' },
]

const MODES: {
  id: ProxyMode
  label: string
  caption: string
  icon: typeof Route
}[] = [
  {
    id: 'auto',
    label: '智能分流',
    caption: '国际源代理，国内直连',
    icon: Route,
  },
  {
    id: 'always',
    label: '全局代理',
    caption: '信源与正文均经代理',
    icon: Globe,
  },
  {
    id: 'off',
    label: '直连关闭',
    caption: '适合系统 VPN',
    icon: Shield,
  },
]

export function ProxyScreen({
  prefs,
  wifiOnlyAutoLoadMedia,
  articleImageMode,
  onArticleImageModeChange,
  onChange,
  onWifiOnlyAutoLoadMediaChange,
  onBack,
}: Props) {
  const [testing, setTesting] = useState(false)
  const [testResults, setTestResults] = useState<ProxyTestResult[] | null>(null)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const proxyInputId = useId()
  const articleImageGroup = useId()

  const parsedAddress = useMemo(() => parseProxyAddress(prefs.proxyUrl), [prefs.proxyUrl])
  const runtime = useMemo(() => currentProxyRuntime(), [])
  const tunnelUnsupportedHint = useMemo(
    () => browserTunnelUnsupportedReason(prefs, runtime),
    [prefs, runtime],
  )

  const caption = useMemo(() => {
    const mode = proxyModeLabel(prefs.mode)
    if (prefs.mode === 'off') return `${mode} · 不经应用代理`
    if (!prefs.proxyUrl.trim()) return `${mode} · 尚未填写地址`
    if (!parsedAddress.isValid) return `${mode} · 地址格式需检查`
    if (tunnelUnsupportedHint) return `${mode} · 网页不支持此协议`
    return `${mode} · ${proxyProtocolLabel(parsedAddress.protocol)}`
  }, [parsedAddress, prefs.mode, prefs.proxyUrl, tunnelUnsupportedHint])

  const handleModeSelect = (mode: ProxyMode) => {
    onChange({ ...prefs, mode })
  }

  const handleUrlChange = (url: string) => {
    onChange({ ...prefs, proxyUrl: url })
    setTestResults(null)
  }

  const splitDomains = (text: string) =>
    [
      ...new Set(
        text
          .split(/[\n,，;\s]+/)
          .map((d) => d.trim().toLowerCase())
          .filter(Boolean),
      ),
    ]

  const runTest = async () => {
    setTesting(true)
    setTestResults(null)
    try {
      setTestResults(await testProxyConnection(prefs))
    } finally {
      setTesting(false)
    }
  }

  return (
    <SettingsShell title="网络与代理" caption={caption} onBack={onBack}>
      <SettingsSection title="阅读媒体">
        <div className="page-x space-y-3">
          <fieldset className="min-w-0 rounded-2xl border border-haze bg-ink-raised px-3 pb-1 shadow-[var(--shadow-lift)]">
            <legend className="ml-1 px-1.5 text-[13px] font-semibold text-paper">文章图片</legend>
            <div className="divide-y divide-haze/75">
              {ARTICLE_IMAGE_OPTIONS.map(({ mode, label, description }) => (
                <label key={mode} className="relative block cursor-pointer">
                  <input type="radio" name={articleImageGroup} value={mode} checked={articleImageMode === mode}
                    aria-label={label} className="peer sr-only" onChange={() => onArticleImageModeChange(mode)} />
                  <span className="flex min-h-[52px] items-center gap-3 rounded-xl px-2 py-2 transition-colors peer-checked:bg-haze/50 peer-focus-visible:outline-2 peer-focus-visible:outline-cinnabar-fg">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-medium leading-snug text-paper">{label}</span>
                      <span className="mt-0.5 block text-[12px] leading-snug text-paper-muted">{description}</span>
                    </span>
                    <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-full border ${articleImageMode === mode ? 'border-cinnabar-fg bg-cinnabar/15 text-cinnabar-fg' : 'border-paper-faint/60 text-transparent'}`}>
                      <Check size={13} strokeWidth={2.4} />
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {Capacitor.isNativePlatform() && (
            <div className="flex min-h-14 items-center justify-between gap-4 rounded-2xl border border-haze bg-ink-raised px-4 py-2.5 shadow-[var(--shadow-lift)]">
              <div className="min-w-0 flex-1">
                <span className="block text-[14px] font-medium text-paper">仅 Wi-Fi 自动加载视频和音频</span>
                <p className="mt-0.5 text-[12px] leading-snug text-paper-muted">移动网络下点按后加载。</p>
              </div>
              <ToggleSwitch
                checked={wifiOnlyAutoLoadMedia}
                label="仅 Wi-Fi 自动加载视频和音频"
                onChange={() => onWifiOnlyAutoLoadMediaChange(!wifiOnlyAutoLoadMedia)}
              />
            </div>
          )}
        </div>
      </SettingsSection>

      <SettingsSection title="工作模式">
        <ul className="divide-y divide-haze border-y border-haze">
          {MODES.map((item) => {
            const checked = prefs.mode === item.id
            const Icon = item.icon
            return (
              <li key={item.id} className="bg-ink">
                <button
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  onClick={() => handleModeSelect(item.id)}
                  className="page-x flex w-full items-center gap-3 py-4 text-left"
                >
                  <span
                    className={`flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full border transition-colors duration-200 ${
                      checked ? 'border-cinnabar/60 bg-cinnabar/15' : 'border-haze bg-paper/5'
                    }`}
                  >
                    <Icon
                      size={15}
                      strokeWidth={1.6}
                      className={checked ? 'text-cinnabar-fg' : 'text-paper-muted'}
                    />
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="block text-[14.5px] text-paper">{item.label}</span>
                    <span className="mt-0.5 block truncate font-mono text-[10px] text-paper-faint">
                      {item.caption}
                    </span>
                  </span>

                  {checked && (
                    <Check size={15} strokeWidth={2.2} className="shrink-0 text-cinnabar-fg" />
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      </SettingsSection>

      {prefs.mode !== 'off' && (
        <SettingsSection title="代理地址">
          <div className="page-x">
            <div className="mx-auto max-w-3xl space-y-4 rounded-2xl border border-haze bg-ink-raised p-5 shadow-[var(--shadow-lift)]">
              <label htmlFor={proxyInputId} className="block">
                <span className="mb-1.5 flex items-center justify-between gap-3 font-mono text-[10px] tracking-[0.12em] text-paper-faint">
                  <span>PROXY URL</span>
                  {prefs.proxyUrl.trim() ? (
                    <span
                      className={
                        parsedAddress.isValid ? 'text-emerald-500' : 'text-cinnabar-fg'
                      }
                    >
                      {parsedAddress.isValid
                        ? proxyProtocolLabel(parsedAddress.protocol)
                        : parsedAddress.errorMessage || '格式需检查'}
                    </span>
                  ) : (
                    <span>留空则无法启用代理</span>
                  )}
                </span>
                <span className="flex min-h-12 items-center rounded-xl border border-haze bg-ink px-3.5 focus-within:border-cinnabar/55">
                  <input
                    id={proxyInputId}
                    type="text"
                    value={prefs.proxyUrl}
                    placeholder="http://127.0.0.1:7890"
                    spellCheck={false}
                    autoCapitalize="none"
                    autoCorrect="off"
                    onChange={(e) => handleUrlChange(e.target.value)}
                    className="min-w-0 flex-1 bg-transparent py-3 font-mono text-[13px] text-paper outline-none placeholder:text-paper-faint/65"
                  />
                </span>
              </label>

              {tunnelUnsupportedHint ? (
                <p className="rounded-xl border border-cinnabar/35 bg-cinnabar/10 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-cinnabar-fg">
                  {tunnelUnsupportedHint}
                </p>
              ) : null}

              <button
                type="button"
                onClick={() => void runTest()}
                disabled={testing || !prefs.proxyUrl.trim()}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-cinnabar/50 bg-cinnabar/12 px-4 text-[12.5px] text-paper disabled:opacity-35"
              >
                {testing ? (
                  <LoaderCircle size={15} className="animate-spin" />
                ) : null}
                {testing ? '测试中…' : '测试连通性'}
              </button>

              {testResults && (
                <ul className="divide-y divide-haze border-t border-haze pt-1">
                  {testResults.map((res) => (
                    <li
                      key={`${res.target}-${res.label}`}
                      className="flex items-center justify-between gap-3 py-2.5"
                    >
                      <span className="min-w-0 truncate text-[12.5px] text-paper-muted">
                        {res.label}
                      </span>
                      {res.success ? (
                        <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] text-emerald-500">
                          <CheckCircle2 size={13} strokeWidth={1.8} />
                          {res.latencyMs}ms
                        </span>
                      ) : (
                        <span className="flex max-w-[46%] shrink-0 items-center gap-1.5 truncate font-mono text-[11px] text-cinnabar-fg">
                          <XCircle size={13} strokeWidth={1.8} className="shrink-0" />
                          <span className="truncate">{res.errorMessage || '超时'}</span>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </SettingsSection>
      )}

      {prefs.mode === 'auto' && (
        <SettingsSection title="高级分流">
          <div className="border-y border-haze bg-ink">
            <button
              type="button"
              aria-expanded={showAdvanced}
              onClick={() => setShowAdvanced((value) => !value)}
              className="page-x flex w-full items-center gap-3 py-4 text-left"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[14.5px] text-paper">自定义域名规则</span>
                <span className="mt-0.5 block font-mono text-[10px] text-paper-faint">
                  直连白名单与强制代理域名
                </span>
              </span>
              {showAdvanced ? (
                <ChevronUp size={16} strokeWidth={1.6} className="shrink-0 text-paper-faint" />
              ) : (
                <ChevronDown size={16} strokeWidth={1.6} className="shrink-0 text-paper-faint" />
              )}
            </button>

            {showAdvanced && (
              <div className="page-x space-y-4 border-t border-haze pb-5 pt-4">
                <label className="block">
                  <span className="mb-1.5 block font-mono text-[10px] tracking-[0.12em] text-paper-faint">
                    直连白名单
                  </span>
                  <textarea
                    rows={2}
                    value={prefs.customBypassDomains.join(', ')}
                    placeholder="example.com, mycdn.org"
                    onChange={(e) =>
                      onChange({ ...prefs, customBypassDomains: splitDomains(e.target.value) })
                    }
                    className="w-full rounded-xl border border-haze bg-ink-raised px-3.5 py-3 text-[12.5px] leading-relaxed text-paper outline-none focus:border-cinnabar/55 placeholder:text-paper-faint/65"
                  />
                  <span className="mt-1.5 block text-[10.5px] text-paper-faint">
                    逗号或换行分隔
                  </span>
                </label>

                <label className="block">
                  <span className="mb-1.5 block font-mono text-[10px] tracking-[0.12em] text-paper-faint">
                    强制代理
                  </span>
                  <textarea
                    rows={2}
                    value={prefs.customProxyDomains.join(', ')}
                    placeholder="blocked-site.com"
                    onChange={(e) =>
                      onChange({ ...prefs, customProxyDomains: splitDomains(e.target.value) })
                    }
                    className="w-full rounded-xl border border-haze bg-ink-raised px-3.5 py-3 text-[12.5px] leading-relaxed text-paper outline-none focus:border-cinnabar/55 placeholder:text-paper-faint/65"
                  />
                  <span className="mt-1.5 block text-[10.5px] text-paper-faint">
                    逗号或换行分隔
                  </span>
                </label>
              </div>
            )}
          </div>
        </SettingsSection>
      )}
    </SettingsShell>
  )
}
