import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import {
  ChevronDown,
  Eye,
  EyeOff,
  Languages,
  ListRestart,
  LoaderCircle,
  Plus,
  ScrollText,
  ServerCog,
  Trash2,
} from 'lucide-react'

import { ConfirmDialog, OptionPickerDialog } from '../../components/ConfirmDialog'
import { SettingsSection } from '../../components/SettingsShell'
import {
  aiProviderById,
  createAiProviderId,
  resolveAiFeatureConfig,
  withLegacyOpenAiMirror,
  type AiFeatureId,
} from '../../features/translation/aiConfig'
import { listOpenAiModels } from '../../features/translation/openai'
import { createTranslationProvider } from '../../features/translation/providers'
import type { AiPrefs, AiProviderConfig, TranslationPrefs } from '../../features/translation/types'

interface Props {
  prefs: TranslationPrefs
  onChange: (prefs: TranslationPrefs) => void
}

type AsyncState = 'idle' | 'working' | 'success' | 'error'

function Field({
  label,
  value,
  placeholder,
  type = 'text',
  min,
  max,
  onChange,
  onBlur,
  suffix,
}: {
  label: string
  value: string
  placeholder?: string
  type?: 'text' | 'password' | 'number'
  min?: number
  max?: number
  onChange: (value: string) => void
  onBlur?: () => void
  suffix?: ReactNode
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block font-mono text-[10px] tracking-[0.12em] text-paper-faint">
        {label}
      </span>
      <span className="flex min-h-11 items-center rounded-xl border border-haze bg-ink px-3.5 focus-within:border-cinnabar/55">
        <input
          type={type}
          value={value}
          placeholder={placeholder}
          min={min}
          max={max}
          inputMode={type === 'number' ? 'numeric' : undefined}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)}
          onBlur={onBlur}
          className="min-w-0 flex-1 bg-transparent py-2.5 text-[13px] text-paper outline-none placeholder:text-paper-faint/65"
        />
        {suffix}
      </span>
    </label>
  )
}

export function AiProviderSettings({ prefs, onChange }: Props) {
  const [visibleKeys, setVisibleKeys] = useState<Set<string>>(() => new Set())
  const [pendingDeleteProviderId, setPendingDeleteProviderId] = useState<string | null>(null)
  const [expandedProviderId, setExpandedProviderId] = useState<string | null>(
    () => prefs.ai.providers[0]?.id ?? null,
  )
  const [expandedFeature, setExpandedFeature] = useState<AiFeatureId | null>('translation')
  const modelRequestRef = useRef(0)
  const [providerPicker, setProviderPicker] = useState<AiFeatureId | null>(null)
  const [modelPicker, setModelPicker] = useState<AiFeatureId | null>(null)
  const [remoteModels, setRemoteModels] = useState<string[]>([])
  const [modelListState, setModelListState] = useState<AsyncState>('idle')
  const [modelListMessage, setModelListMessage] = useState('')
  const [testState, setTestState] = useState<AsyncState>('idle')
  const [testMessage, setTestMessage] = useState('')
  const [translationConcurrencyDraft, setTranslationConcurrencyDraft] = useState(() =>
    String(prefs.ai.translation.concurrency),
  )

  useEffect(() => {
    setTranslationConcurrencyDraft(String(prefs.ai.translation.concurrency))
  }, [prefs.ai.translation.concurrency])

  const providerOptions = useMemo(
    () => prefs.ai.providers.map((provider) => ({ id: provider.id, label: provider.name })),
    [prefs.ai.providers],
  )

  const commitAi = (ai: AiPrefs) => {
    onChange(withLegacyOpenAiMirror({ ...prefs, ai }))
    setTestState('idle')
    setTestMessage('')
  }

  const updateProvider = (providerId: string, patch: Partial<AiProviderConfig>) => {
    modelRequestRef.current += 1
    commitAi({
      ...prefs.ai,
      providers: prefs.ai.providers.map((provider) =>
        provider.id === providerId ? { ...provider, ...patch } : provider,
      ),
    })
    setModelListState('idle')
    setModelListMessage('')
  }

  const addProvider = () => {
    const id = createAiProviderId(prefs.ai.providers.map((provider) => provider.id))
    commitAi({
      ...prefs.ai,
      providers: [
        ...prefs.ai.providers,
        {
          id,
          name: `AI 提供商 ${prefs.ai.providers.length + 1}`,
          endpoint: '',
          apiKey: '',
          capabilities: { tts: false },
        },
      ],
    })
    setExpandedProviderId(id)
  }

  const deleteProvider = (providerId: string) => {
    if (prefs.ai.providers.length <= 1) return
    modelRequestRef.current += 1
    const providers = prefs.ai.providers.filter((provider) => provider.id !== providerId)
    const fallbackId = providers[0].id
    commitAi({
      providers,
      translation:
        prefs.ai.translation.providerId === providerId
          ? { ...prefs.ai.translation, providerId: fallbackId, model: '' }
          : prefs.ai.translation,
      speedRead:
        prefs.ai.speedRead.providerId === providerId
          ? { ...prefs.ai.speedRead, providerId: fallbackId, model: '' }
          : prefs.ai.speedRead,
    })
    setExpandedProviderId((current) => (current === providerId ? fallbackId : current))
  }

  const updateFeature = (
    feature: AiFeatureId,
    patch: { providerId?: string; model?: string; concurrency?: number },
  ) => {
    if (feature === 'translation') {
      commitAi({
        ...prefs.ai,
        translation: { ...prefs.ai.translation, ...patch },
      })
      return
    }
    commitAi({
      ...prefs.ai,
      speedRead: {
        ...prefs.ai.speedRead,
        ...(patch.providerId !== undefined ? { providerId: patch.providerId } : {}),
        ...(patch.model !== undefined ? { model: patch.model } : {}),
      },
    })
  }

  const fetchModels = async (feature: AiFeatureId) => {
    const requestId = ++modelRequestRef.current
    setModelListState('working')
    setModelListMessage('正在拉取模型列表…')
    setRemoteModels([])
    try {
      const models = await listOpenAiModels(resolveAiFeatureConfig(prefs, feature))
      if (requestId !== modelRequestRef.current) return
      setRemoteModels(models)
      setModelPicker(feature)
      setModelListState('success')
      setModelListMessage(models.length ? `已获取 ${models.length} 个模型` : '模型列表为空，可直接填写 Model')
    } catch (error) {
      if (requestId !== modelRequestRef.current) return
      setModelListState('error')
      setModelListMessage(error instanceof Error ? error.message : '拉取模型失败')
    }
  }

  const testAiTranslation = async () => {
    setTestState('working')
    setTestMessage('正在连接…')
    try {
      const provider = createTranslationProvider('openai', resolveAiFeatureConfig(prefs, 'translation'))
      const [translated] = await provider.translate({
        texts: ['The world is full of stories.'],
        sourceLanguage: prefs.sourceLanguage,
        targetLanguage: prefs.targetLanguage,
      })
      setTestState('success')
      setTestMessage(`连接成功 · ${translated}`)
    } catch (error) {
      setTestState('error')
      setTestMessage(error instanceof Error ? error.message : '连接失败')
    }
  }

  const features = [
    {
      id: 'translation' as const,
      title: 'AI 翻译',
      caption: '正文与信息流翻译',
      icon: Languages,
    },
    {
      id: 'speedRead' as const,
      title: 'AI 速读',
      caption: '文章重点提炼',
      icon: ScrollText,
    },
  ]

  const activePickerSelection = providerPicker ? prefs.ai[providerPicker] : null
  const modelSelection = modelPicker ? prefs.ai[modelPicker] : null

  return (
    <>
      <SettingsSection variant="plain" title="AI 提供商">
        <p className="page-x pb-3 font-mono text-[10px] leading-relaxed tracking-[0.08em] text-paper-faint">
          可添加多个 OpenAI 兼容接口。名称、Base URL 与 Key 属于提供商；具体 Model 由下方每项功能单独选择。
        </p>
        <ul className="divide-y divide-haze border-y border-haze">
          {prefs.ai.providers.map((provider, index) => {
            const expanded = expandedProviderId === provider.id
            const showKey = visibleKeys.has(provider.id)
            const displayName = provider.name || `AI 提供商 ${index + 1}`
            return (
              <li key={provider.id} className="bg-ink">
                <div className="page-x flex items-center gap-2 py-3">
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() =>
                      setExpandedProviderId((current) => (current === provider.id ? null : provider.id))
                    }
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <ServerCog size={16} strokeWidth={1.6} className="shrink-0 text-paper-muted" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] text-paper">{displayName}</span>
                      <span className="mt-0.5 block truncate font-mono text-[9.5px] text-paper-faint">
                        {provider.endpoint || '尚未填写 Base URL'}
                      </span>
                    </span>
                    <ChevronDown
                      size={15}
                      strokeWidth={1.8}
                      className={`shrink-0 text-paper-faint transition-transform ${expanded ? 'rotate-180' : ''}`}
                    />
                  </button>
                  <button
                    type="button"
                    disabled={prefs.ai.providers.length <= 1}
                    aria-label={`删除 ${displayName}`}
                    onClick={() => setPendingDeleteProviderId(provider.id)}
                    className="flex size-9 shrink-0 items-center justify-center rounded-full border border-haze text-paper-faint transition-colors hover:border-cinnabar/40 hover:text-cinnabar-fg disabled:opacity-25"
                  >
                    <Trash2 size={15} strokeWidth={1.7} />
                  </button>
                </div>
                {expanded && (
                  <div className="page-x space-y-3 border-t border-haze/70 bg-ink-raised/35 px-0 pb-4 pt-3">
                    <Field
                      label="名称"
                      value={provider.name}
                      placeholder="例如 OpenAI、DeepSeek、自建网关"
                      onChange={(name) => updateProvider(provider.id, { name })}
                    />
                    <Field
                      label="BASE URL"
                      value={provider.endpoint}
                      placeholder="https://api.example.com/v1"
                      onChange={(endpoint) => updateProvider(provider.id, { endpoint })}
                    />
                    <Field
                      label="API KEY"
                      value={provider.apiKey}
                      type={showKey ? 'text' : 'password'}
                      placeholder="仅密钥使用安全存储与加密同步"
                      onChange={(apiKey) => updateProvider(provider.id, { apiKey })}
                      suffix={
                        <button
                          type="button"
                          aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
                          onClick={() => {
                            setVisibleKeys((current) => {
                              const next = new Set(current)
                              if (next.has(provider.id)) next.delete(provider.id)
                              else next.add(provider.id)
                              return next
                            })
                          }}
                          className="ml-2 p-2"
                        >
                          {showKey ? (
                            <EyeOff size={15} className="text-paper-faint" />
                          ) : (
                            <Eye size={15} className="text-paper-faint" />
                          )}
                        </button>
                      }
                    />
                    <label className="flex items-center justify-between gap-4 rounded-xl border border-haze bg-ink px-3.5 py-3">
                      <span className="min-w-0">
                        <span className="block text-[13px] text-paper">允许明文 HTTP API</span>
                        <span className="mt-0.5 block text-[11px] leading-relaxed text-paper-faint">
                          仅 Android 原生请求可用。密钥和内容未经加密，仅对可信的自建服务开启。
                        </span>
                      </span>
                      <input
                        type="checkbox"
                        aria-label="允许明文 HTTP API"
                        checked={provider.allowInsecureHttp === true}
                        onChange={(event) => updateProvider(provider.id, { allowInsecureHttp: event.target.checked })}
                        className="h-4 w-4 shrink-0 accent-[var(--color-cinnabar)]"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-4 rounded-xl border border-haze bg-ink px-3.5 py-3">
                      <span className="min-w-0">
                        <span className="block text-[13px] text-paper">支持 AI TTS</span>
                        <span className="mt-0.5 block font-mono text-[9.5px] leading-relaxed text-paper-faint">
                          仅在该接口明确兼容 /audio/speech 时开启
                        </span>
                      </span>
                      <input
                        type="checkbox"
                        checked={provider.capabilities.tts}
                        onChange={(event) =>
                          updateProvider(provider.id, {
                            capabilities: {
                              ...provider.capabilities,
                              tts: event.target.checked,
                            },
                          })
                        }
                        className="h-4 w-4 shrink-0 accent-[var(--color-cinnabar)]"
                      />
                    </label>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        <div className="page-x pt-3">
          <button
            type="button"
            onClick={addProvider}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-haze bg-ink-raised/55 px-4 text-[12px] text-paper-muted transition-colors hover:border-cinnabar/40 hover:text-paper"
          >
            <Plus size={14} strokeWidth={1.8} />
            添加 AI 提供商
          </button>
        </div>
      </SettingsSection>

      <SettingsSection variant="plain" title="功能模型">
        <ul className="divide-y divide-haze border-y border-haze">
          {features.map((feature) => {
            const Icon = feature.icon
            const selection = prefs.ai[feature.id]
            const provider = aiProviderById(prefs.ai, selection.providerId)
            const expanded = expandedFeature === feature.id
            const fetching = modelListState === 'working' && modelPicker === feature.id
            return (
              <li key={feature.id} className="bg-ink">
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() =>
                    setExpandedFeature((current) => (current === feature.id ? null : feature.id))
                  }
                  className="page-x flex w-full items-center gap-3 py-3.5 text-left"
                >
                  <Icon size={16} strokeWidth={1.6} className="shrink-0 text-paper-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] text-paper">{feature.title}</span>
                    <span className="mt-0.5 block truncate font-mono text-[9.5px] text-paper-faint">
                      {provider.name}
                      {selection.model ? ` · ${selection.model}` : ' · 未选模型'}
                    </span>
                  </span>
                  <ChevronDown
                    size={15}
                    strokeWidth={1.8}
                    className={`shrink-0 text-paper-faint transition-transform ${expanded ? 'rotate-180' : ''}`}
                  />
                </button>
                {expanded && (
                  <div className="page-x space-y-3 border-t border-haze/70 bg-ink-raised/35 px-0 pb-4 pt-3">
                    <div>
                      <span className="mb-1.5 block font-mono text-[10px] tracking-[0.12em] text-paper-faint">
                        AI 提供商
                      </span>
                      <button
                        type="button"
                        aria-haspopup="dialog"
                        aria-expanded={providerPicker === feature.id}
                        onClick={() => setProviderPicker(feature.id)}
                        className="flex h-11 w-full items-center gap-2 rounded-xl border border-haze bg-ink px-3.5 text-left transition-colors hover:border-cinnabar/40"
                      >
                        <ServerCog size={15} strokeWidth={1.6} className="shrink-0 text-paper-faint" />
                        <span className="min-w-0 flex-1 truncate text-[13px] text-paper">{provider.name}</span>
                        <ChevronDown size={15} strokeWidth={1.8} className="shrink-0 text-paper-faint" />
                      </button>
                    </div>

                    <Field
                      label="MODEL"
                      value={selection.model}
                      placeholder="例如 gpt-4.1-mini"
                      onChange={(model) => updateFeature(feature.id, { model })}
                    />

                    {feature.id === 'translation' && (
                      <Field
                        label="最大并发"
                        type="number"
                        min={1}
                        max={10}
                        value={translationConcurrencyDraft}
                        onChange={(raw) => {
                          setTranslationConcurrencyDraft(raw)
                          if (!raw.trim()) return
                          const value = Number(raw)
                          if (!Number.isInteger(value) || value < 1 || value > 10) return
                          updateFeature('translation', { concurrency: value })
                        }}
                        onBlur={() => {
                          const value = Number(translationConcurrencyDraft)
                          if (
                            !translationConcurrencyDraft.trim() ||
                            !Number.isInteger(value) ||
                            value < 1 ||
                            value > 10
                          ) {
                            setTranslationConcurrencyDraft(String(prefs.ai.translation.concurrency))
                          }
                        }}
                      />
                    )}

                    <button
                      type="button"
                      disabled={modelListState === 'working' || !provider.endpoint.trim() || !provider.apiKey.trim()}
                      onClick={() => {
                        setModelPicker(feature.id)
                        void fetchModels(feature.id)
                      }}
                      className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-haze bg-ink px-4 text-[12px] text-paper-muted disabled:opacity-35"
                    >
                      {fetching ? <LoaderCircle size={14} className="animate-spin" /> : <ListRestart size={14} />}
                      拉取模型列表
                    </button>

                    {modelListMessage && modelPicker === feature.id && (
                      <p
                        className={`text-[11px] leading-relaxed ${modelListState === 'error' ? 'text-cinnabar-fg' : 'text-paper-faint'}`}
                      >
                        {modelListMessage}
                      </p>
                    )}

                    {feature.id === 'translation' && (
                      <>
                        <button
                          type="button"
                          disabled={
                            testState === 'working' ||
                            !provider.endpoint.trim() ||
                            !provider.apiKey.trim() ||
                            !selection.model.trim()
                          }
                          onClick={() => void testAiTranslation()}
                          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-cinnabar/50 bg-cinnabar/12 px-4 text-[12px] text-paper disabled:opacity-35"
                        >
                          {testState === 'working' ? (
                            <LoaderCircle size={14} className="animate-spin" />
                          ) : (
                            <Languages size={14} />
                          )}
                          测试 AI 翻译
                        </button>
                        {testMessage && (
                          <p
                            className={`text-[11px] leading-relaxed ${testState === 'error' ? 'text-cinnabar-fg' : 'text-paper-faint'}`}
                          >
                            {testMessage}
                          </p>
                        )}
                      </>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </SettingsSection>

      <OptionPickerDialog
        open={Boolean(providerPicker && activePickerSelection)}
        title={providerPicker === 'speedRead' ? 'AI 速读提供商' : 'AI 翻译提供商'}
        value={activePickerSelection?.providerId ?? prefs.ai.providers[0].id}
        options={providerOptions}
        onCancel={() => setProviderPicker(null)}
        onChange={(providerId) => {
          if (!providerPicker) return
          modelRequestRef.current += 1
          updateFeature(providerPicker, { providerId, model: '' })
          setProviderPicker(null)
          setModelListState('idle')
          setModelListMessage('')
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteProviderId)}
        title="删除 AI 提供商？"
        message={
          pendingDeleteProviderId
            ? `将删除“${prefs.ai.providers.find((provider) => provider.id === pendingDeleteProviderId)?.name ?? 'AI 提供商'}”及其 API Key。使用它的功能会自动切换到首个剩余提供商并清空模型选择。`
            : ''
        }
        confirmLabel="删除"
        danger
        onCancel={() => setPendingDeleteProviderId(null)}
        onConfirm={() => {
          if (pendingDeleteProviderId) deleteProvider(pendingDeleteProviderId)
          setPendingDeleteProviderId(null)
        }}
      />

      <OptionPickerDialog
        open={Boolean(modelPicker && remoteModels.length)}
        title={modelPicker === 'speedRead' ? '选择 AI 速读模型' : '选择 AI 翻译模型'}
        value={
          modelSelection?.model && remoteModels.includes(modelSelection.model)
            ? modelSelection.model
            : (remoteModels[0] ?? '')
        }
        options={remoteModels.map((model) => ({ id: model, label: model }))}
        onCancel={() => {
          setModelPicker(null)
          setRemoteModels([])
        }}
        onChange={(model) => {
          if (!modelPicker) return
          updateFeature(modelPicker, { model })
          setModelPicker(null)
          setRemoteModels([])
        }}
      />
    </>
  )
}
