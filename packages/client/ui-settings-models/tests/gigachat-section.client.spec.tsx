// @vitest-environment jsdom
/**
 * The GigaChat-only Models page: its single always-open card, the tariff field,
 * the catalog checklist, the key check, and the advanced deployment fields.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Schema from '@deepseek-ai/schemastery'
import { Context } from '@deepseek-ai/cordis'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import type { LlmDiscoveredModel, SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { ModelsSection } from '../src/client/ModelsSection.tsx'
import type { ModelsSectionProps } from '../src/client/ModelsSection.tsx'
import { GigaChatModelsEditor } from '../src/client/GigaChatModelsEditor.tsx'
import { SettingsDescribeMirror } from '@deepseek-ai/dsh-client-ui-settings/src/client/settings-mirror.ts'
import { ModelsSettingsStore } from '../src/client/store.ts'
import { createModelsOperations } from '../src/client/operations.ts'
import { en } from '../src/client/locales.ts'
import { settingsSchema } from './settings-schema.client.ts'

afterEach(cleanup)

const t = (key: keyof typeof en): string => en[key]

const CATALOG = [
  { id: 'GigaChat-2', name: 'GigaChat 2 Lite', contextWindow: 128_000, maxTokens: 8_192 },
  { id: 'GigaChat-2-Pro', name: 'GigaChat 2 Pro', contextWindow: 128_000, maxTokens: 8_192 },
  { id: 'GigaChat-2-Max', name: 'GigaChat 2 Max', contextWindow: 128_000, maxTokens: 8_192 },
  { id: 'GigaChat-3-Ultra', name: 'GigaChat 3 Ultra', contextWindow: 128_000, maxTokens: 8_192 },
  { id: 'GigaChat-3-Pro', name: 'GigaChat 3 Pro', contextWindow: 128_000, maxTokens: 8_192 },
]

const GigaChatConfig = Schema.object({
  authKeyEnv: Schema.string().role('credential-ref').default('GIGACHAT_API_KEY'),
  clientIdEnv: Schema.string().default('GIGACHAT_CLIENT_ID'),
  clientSecretEnv: Schema.string().default('GIGACHAT_CLIENT_SECRET'),
  scope: Schema.union(['GIGACHAT_API_PERS', 'GIGACHAT_API_B2B', 'GIGACHAT_API_CORP']).default('GIGACHAT_API_PERS'),
  baseURL: Schema.string().default('https://api.giga.chat/v1'),
  oauthURL: Schema.string().default('https://ngw.devices.sberbank.ru:9443/api/v2/oauth'),
  caFile: Schema.string(),
  trustRussianRoots: Schema.boolean().default(true),
  maxConcurrentRequests: Schema.number().step(1).min(1).default(1),
  temperature: Schema.number(),
  defaultContextWindow: Schema.number().default(128_000),
  maxTokens: Schema.number().default(8_192),
  models: Schema.array(Schema.object({
    id: Schema.string().required(),
    name: Schema.string(),
    contextWindow: Schema.number(),
    maxTokens: Schema.number(),
  })).default(CATALOG),
})

function ok<T>(value: T) {
  return { ok: true as const, value }
}

function gigaNamespace(layers: {
  value?: Record<string, JsonValue>
  user?: Record<string, JsonValue>
  base?: Record<string, JsonValue>
  revision?: number
} = {}): SettingsNamespaceView {
  const value = layers.value ?? { authKeyEnv: 'GIGACHAT_API_KEY', scope: 'GIGACHAT_API_PERS', models: CATALOG }
  return {
    ns: 'llm-gigachat',
    schema: JSON.parse(JSON.stringify(GigaChatConfig.toJSON())) as JsonValue,
    value,
    base: layers.base ?? {},
    user: layers.user ?? {},
    autoGenerate: true,
    applies: 'live',
    secrets: [],
    revision: layers.revision ?? 0,
  }
}

function scriptedFace(options: {
  namespace?: SettingsNamespaceView
  discover?: ReturnType<typeof vi.fn>
  mutate?: ReturnType<typeof vi.fn>
  set?: ReturnType<typeof vi.fn>
  credentials?: Record<string, { configured: boolean; writable: boolean }>
  describeFailure?: string
  credentialsDescribeFailure?: string
  namespaces?: SettingsNamespaceView[]
  entry?: {
    defaultBaseURL?: string | undefined
    baseURLEnv?: readonly string[] | undefined
    nativeAuth?: { env: readonly string[]; oauth: boolean } | undefined
  }
} = {}) {
  const namespace = options.namespace ?? gigaNamespace()
  const discover = options.discover ?? vi.fn(() => Promise.resolve(ok(CATALOG)))
  const mutate = options.mutate ?? vi.fn(() => Promise.resolve(ok(namespace)))
  const set = options.set ?? vi.fn(() => Promise.resolve(ok(undefined)))
  const entry = {
    provider: 'gigachat',
    displayName: 'GigaChat',
    settingsNs: 'llm-gigachat',
    settingsPath: [],
    defaultBaseURL: 'https://api.giga.chat/v1',
    nativeAuth: { env: ['GIGACHAT_API_KEY'], oauth: false },
    ...options.entry ?? {},
  }
  const face = {
    llm: {
      listProviders: vi.fn(() => Promise.resolve(ok([{ id: 'gigachat', name: 'GigaChat' }]))),
      listConfigurableProviders: vi.fn(() => Promise.resolve(ok([entry]))),
      discoverModels: discover,
    },
    settings: {
      describe: vi.fn(() => options.describeFailure === undefined
        ? Promise.resolve(ok({ writable: true, namespaces: options.namespaces ?? [namespace] }))
        : Promise.resolve({ ok: false as const, error: new Error(options.describeFailure) })),
      mutate,
    },
    credentials: {
      describe: vi.fn((refs: string[]) => options.credentialsDescribeFailure === undefined
        ? Promise.resolve(ok(Object.fromEntries(
          refs.map(ref => [ref, options.credentials?.[ref] ?? { configured: false, writable: true }]),
        )))
        : Promise.resolve({ ok: false as const, error: new Error(options.credentialsDescribeFailure) })),
      set,
      unset: vi.fn(() => Promise.resolve(ok(undefined))),
    },
  }
  return { face, discover, mutate, set, namespace, entry }
}

const contexts = new WeakMap<object, Context>()
function ctxWith(face: object): Context {
  const existing = contexts.get(face)
  if (existing !== undefined) return existing
  const ctx = Object.assign(new Context(), {
    remote: { ...face, session: { initializeDefaultModel: async () => ({ ok: true, value: undefined }) } },
  })
  contexts.set(face, ctx)
  return ctx
}

const operationCache = new WeakMap<object, ReturnType<typeof createModelsOperations>>()
function operationsWith(face: object) {
  const existing = operationCache.get(face)
  if (existing !== undefined) return existing
  const bound = createModelsOperations(ctxWith(face))
  operationCache.set(face, bound)
  return bound
}

async function mountSection(options: Parameters<typeof scriptedFace>[0] = {}) {
  const scripted = scriptedFace(options)
  const controller = new ModelsSettingsStore(
    ctxWith(scripted.face), settingsSchema, new SettingsDescribeMirror(ctxWith(scripted.face)))
  await controller.load()
  const injected: ModelsSectionProps = {
    controller,
    useSnapshot: bindSnapshotSelector(controller.store),
    operations: operationsWith(scripted.face),
    schema: settingsSchema,
    t,
    providerDirectory: false,
    renderSlot: () => null,
  }
  const rendered = render(<ModelsSection {...injected} />)
  return { ...scripted, controller, unmount: rendered.unmount }
}

function firstMutate(mutate: ReturnType<typeof vi.fn>): { ns: string; ops: { op: string; path: string[]; value?: unknown }[] } {
  const call = mutate.mock.calls[0] as [string, { op: string; path: string[]; value?: unknown }[]] | undefined
  if (call === undefined) throw new Error('no settings write was recorded')
  return { ns: call[0], ops: call[1] }
}

describe('GigaChat single card', () => {
  it('is the page: title, key, scope, catalog, and no provider-directory controls', async () => {
    const { discover } = await mountSection()
    expect(await screen.findByRole('heading', { name: 'GigaChat' })).toBeTruthy()
    expect(screen.getByText(en.gigaChatIntro)).toBeTruthy()
    expect(screen.getByLabelText(en.gigaChatKeyInput)).toBeTruthy()
    expect(screen.getByLabelText(en.gigaChatScope)).toBeTruthy()
    expect(screen.getByRole('button', { name: en.fetchModels })).toBeTruthy()
    expect(screen.queryByRole('button', { name: en.add })).toBeNull()
    expect(screen.queryByRole('button', { name: new RegExp(en.editProvider.replace('{provider}', '.*')) })).toBeNull()
    expect(screen.queryByRole('button', { name: en.cancel })).toBeNull()
    expect(await screen.findByText('GigaChat 3 Ultra')).toBeTruthy()
    expect(discover).toHaveBeenCalledWith('llm-gigachat', { provider: 'gigachat' })
  })

  it('checks the key and marks each catalog model with the answer', async () => {
    const discover = vi.fn((_ns: string, request: { apiKey?: string }) => Promise.resolve(
      request.apiKey === undefined ? ok(CATALOG) : ok(CATALOG.filter(model => model.id !== 'GigaChat-3-Pro')),
    ))
    await mountSection({ discover })
    const key = screen.getByLabelText<HTMLInputElement>(en.gigaChatKeyInput)
    fireEvent.change(key, { target: { value: 'auth-key' } })
    fireEvent.click(screen.getByRole('button', { name: en.fetchModels }))
    await waitFor(() => {
      expect(discover).toHaveBeenLastCalledWith('llm-gigachat', { provider: 'gigachat', baseURL: 'https://api.giga.chat/v1', apiKey: 'auth-key' })
    })
    expect(await screen.findAllByText(en.gigaChatAvailable)).toHaveLength(4)
    expect(screen.getByText(en.gigaChatUnavailable)).toBeTruthy()
  })

  it('holds the key check until a key is entered and the scope is applied', async () => {
    await mountSection()
    const check = screen.getByRole<HTMLButtonElement>('button', { name: en.fetchModels })
    expect(check.disabled).toBe(true)
    expect(check.title).toBe(en.keyRequired)

    fireEvent.change(screen.getByLabelText(en.gigaChatKeyInput), { target: { value: 'auth-key' } })
    fireEvent.change(screen.getByLabelText(en.gigaChatScope), { target: { value: 'GIGACHAT_API_B2B' } })
    const scoped = screen.getByRole<HTMLButtonElement>('button', { name: en.fetchModels })
    expect(scoped.disabled).toBe(true)
    expect(scoped.title).toBe(en.gigaChatScopePending)
  })

  it('reports a refused key check under the model list', async () => {
    const discover = vi.fn((_ns: string, request: { apiKey?: string }) => Promise.resolve(
      request.apiKey === undefined
        ? ok(CATALOG)
        : { ok: false as const, error: { message: 'invalid authorization key' } },
    ))
    await mountSection({ discover })
    fireEvent.change(screen.getByLabelText(en.gigaChatKeyInput), { target: { value: 'auth-key' } })
    fireEvent.click(screen.getByRole('button', { name: en.fetchModels }))
    expect(await screen.findByText('invalid authorization key')).toBeTruthy()
  })

  it('reports a refused catalog read and still lists the configured models', async () => {
    const discover = vi.fn(() => Promise.resolve({ ok: false as const, error: { message: 'catalog unavailable' } }))
    await mountSection({ discover })
    expect(await screen.findByText('catalog unavailable')).toBeTruthy()
    expect(screen.getByText('GigaChat 2 Max')).toBeTruthy()
  })

  it('writes the chosen models, caps, scope, and deployment fields on Apply', async () => {
    const { mutate } = await mountSection()
    await screen.findByText('GigaChat 3 Pro')
    // Unchecking removes the row from the saved catalog.
    fireEvent.click(screen.getByLabelText('GigaChat 3 Pro'))
    // A catalog row re-added from its checkbox keeps the catalog capacities.
    fireEvent.click(screen.getByLabelText('GigaChat 3 Pro'))
    const limit = screen.getByLabelText<HTMLInputElement>(`${en.maxTokens} — GigaChat 2 Max`)
    fireEvent.change(limit, { target: { value: '16K' } })
    fireEvent.change(screen.getByLabelText(en.gigaChatScope), { target: { value: 'GIGACHAT_API_B2B' } })

    fireEvent.click(screen.getByRole('button', { name: en.customized }))
    fireEvent.change(screen.getByLabelText(en.baseUrl), { target: { value: 'https://gateway.example/v1' } })
    fireEvent.change(screen.getByLabelText(en.gigaChatOauthUrl), { target: { value: 'https://oauth.example/token' } })
    fireEvent.change(screen.getByLabelText(en.gigaChatCaFile), { target: { value: 'C:\\certs\\chain.pem' } })
    fireEvent.click(screen.getByLabelText(en.gigaChatTrustRoots))
    fireEvent.change(screen.getByLabelText(en.gigaChatConcurrency), { target: { value: '4' } })
    fireEvent.change(screen.getByLabelText(en.gigaChatTemperature), { target: { value: '0.3' } })
    fireEvent.click(screen.getByRole('button', { name: en.apply }))

    await waitFor(() => { expect(mutate).toHaveBeenCalledTimes(1) })
    const { ns, ops } = firstMutate(mutate)
    expect(ns).toBe('llm-gigachat')
    expect(ops).toContainEqual({ op: 'set', path: ['scope'], value: 'GIGACHAT_API_B2B' })
    expect(ops).toContainEqual({ op: 'set', path: ['baseURL'], value: 'https://gateway.example/v1' })
    expect(ops).toContainEqual({ op: 'set', path: ['oauthURL'], value: 'https://oauth.example/token' })
    expect(ops).toContainEqual({ op: 'set', path: ['caFile'], value: 'C:\\certs\\chain.pem' })
    expect(ops).toContainEqual({ op: 'set', path: ['trustRussianRoots'], value: false })
    expect(ops).toContainEqual({ op: 'set', path: ['maxConcurrentRequests'], value: 4 })
    expect(ops).toContainEqual({ op: 'set', path: ['temperature'], value: 0.3 })
    const models = ops.find(op => op.path[0] === 'models' && op.path.length === 1)
    expect(models?.value).toEqual([
      CATALOG[0], CATALOG[1], { ...CATALOG[2], maxTokens: 16_000 }, CATALOG[3], CATALOG[4],
    ])
  })

  it('stores a typed key write-only and announces the save', async () => {
    const { set, controller } = await mountSection()
    await screen.findByText('GigaChat 3 Pro')
    fireEvent.change(screen.getByLabelText(en.gigaChatKeyInput), { target: { value: 'auth-key' } })
    fireEvent.click(screen.getByRole('button', { name: en.apply }))
    await waitFor(() => { expect(set).toHaveBeenCalledWith('GIGACHAT_API_KEY', 'auth-key') })
    expect(await screen.findByText(en.savedProvider.replace('{provider}', 'GigaChat'))).toBeTruthy()
    expect(controller.store.getSnapshot().status).toBe('ready')
  })

  it('refuses to save without a model', async () => {
    await mountSection()
    await screen.findByText('GigaChat 3 Pro')
    for (const model of CATALOG) fireEvent.click(screen.getByLabelText(model.name))
    expect(screen.getByText(en.gigaChatModelsRequired)).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: en.apply }).disabled).toBe(true)
  })

  it('keeps an unreadable cap on its model instead of writing it', async () => {
    const { mutate } = await mountSection()
    await screen.findByText('GigaChat 3 Pro')
    const limit = screen.getByLabelText<HTMLInputElement>(`${en.maxTokens} — GigaChat 2 Max`)
    fireEvent.change(limit, { target: { value: 'abc' } })
    fireEvent.click(screen.getByRole('button', { name: en.apply }))
    expect(await screen.findByText(en.savedProvider.replace('{provider}', 'GigaChat'))).toBeTruthy()
    // Nothing changed, so the model list was not rewritten at all.
    expect(mutate).not.toHaveBeenCalled()
  })

  it('falls back to the effective numbers while the catalog is still loading', async () => {
    const never = vi.fn(() => new Promise<never>(() => {}))
    await mountSection({ discover: never })
    // Without a catalog the configured rows still render, from the profile.
    expect(await screen.findByLabelText('GigaChat 2 Lite')).toBeTruthy()
    expect(screen.getByLabelText('GigaChat 2 Lite')).toBeTruthy()
  })

  it('renders a read-only page without writes', async () => {
    const scripted = scriptedFace()
    scripted.face.settings.describe = vi.fn(() => Promise.resolve(ok({ writable: false, namespaces: [scripted.namespace] })))
    const controller = new ModelsSettingsStore(
      ctxWith(scripted.face), settingsSchema, new SettingsDescribeMirror(ctxWith(scripted.face)))
    await controller.load()
    render(<ModelsSection
      controller={controller}
      useSnapshot={bindSnapshotSelector(controller.store)}
      operations={operationsWith(scripted.face)}
      schema={settingsSchema}
      t={t}
      providerDirectory={false}
      renderSlot={() => null}
    />)
    expect(await screen.findByText(en.readOnly)).toBeTruthy()
  })
})

describe('GigaChatModelsEditor', () => {
  it('edits caps from the keyboard and ignores unreadable text', () => {
    const onChange = vi.fn()
    render(<GigaChatModelsEditor
      models={[CATALOG[0]!]}
      catalog={CATALOG}
      available={undefined}
      checking={false}
      disabled={false}
      t={t}
      onChange={onChange}
      onCheck={() => {}}
    />)
    const limit = screen.getByLabelText<HTMLInputElement>(`${en.maxTokens} — GigaChat 2 Lite`)
    fireEvent.change(limit, { target: { value: 'bad' } })
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.change(limit, { target: { value: '12K' } })
    expect(onChange).toHaveBeenLastCalledWith([{ ...CATALOG[0], maxTokens: 12_000 }])
    fireEvent.change(limit, { target: { value: '' } })
    expect(onChange).toHaveBeenLastCalledWith([{ id: 'GigaChat-2', name: 'GigaChat 2 Lite', contextWindow: 128_000 }])
  })

  it('adds a catalog model from its checkbox and removes it again', () => {
    const onChange = vi.fn()
    render(<GigaChatModelsEditor
      models={[]}
      catalog={CATALOG}
      checking={false}
      disabled={false}
      t={t}
      onChange={onChange}
      onCheck={() => {}}
      requiredFailure={en.gigaChatModelsRequired}
    />)
    expect(screen.getByText(en.gigaChatModelsRequired)).toBeTruthy()
    fireEvent.click(screen.getByLabelText('GigaChat 3 Ultra'))
    expect(onChange).toHaveBeenLastCalledWith([CATALOG[3]])
  })

  it('spells catalog rows without a name, a context, or a cap', () => {
    const sparse: readonly LlmDiscoveredModel[] = [
      { id: 'GigaChat-2' },
      { id: 'GigaChat-2-Max', name: 'Max', contextWindow: 128_000 },
    ]
    render(<GigaChatModelsEditor
      models={[{ id: 'GigaChat-2-Max', maxTokens: 4_000 }]}
      catalog={sparse}
      checking={false}
      disabled={false}
      t={t}
      onChange={() => {}}
      onCheck={() => {}}
    />)
    // The unnamed entry is labelled by its id, and only the row with a context spells one.
    expect(screen.getByLabelText('GigaChat-2')).toBeTruthy()
    expect(screen.getByLabelText('Max')).toBeTruthy()
    expect(screen.getAllByText(new RegExp(`^${en.contextWindow} `))).toHaveLength(1)
    expect(screen.getByLabelText<HTMLInputElement>(`${en.maxTokens} — Max`).value).toBe('4K')
  })

  it('adds a sparse catalog row', () => {
    const sparse: readonly LlmDiscoveredModel[] = [
      { id: 'GigaChat-2' },
      { id: 'GigaChat-2-Max', name: 'Max', contextWindow: 128_000 },
    ]
    const onChange = vi.fn()
    render(<GigaChatModelsEditor
      models={[{ id: 'GigaChat-2-Max', maxTokens: 4_000 }]}
      catalog={sparse}
      checking={false}
      disabled={false}
      t={t}
      onChange={onChange}
      onCheck={() => {}}
    />)
    fireEvent.click(screen.getByLabelText('GigaChat-2'))
    expect(onChange).toHaveBeenLastCalledWith([
      { id: 'GigaChat-2-Max', maxTokens: 4_000 },
      { id: 'GigaChat-2', name: 'GigaChat-2', maxTokens: 8_192 },
    ])
  })

  it('clears one cap among several', () => {
    const onChange = vi.fn()
    render(<GigaChatModelsEditor
      models={[
        { id: 'GigaChat-2-Max', maxTokens: 4_000 },
        { id: 'GigaChat-2', name: 'GigaChat-2', maxTokens: 8_192 },
      ]}
      catalog={CATALOG}
      checking={false}
      disabled={false}
      t={t}
      onChange={onChange}
      onCheck={() => {}}
    />)
    fireEvent.change(screen.getByLabelText<HTMLInputElement>(`${en.maxTokens} — GigaChat 2 Max`), { target: { value: '' } })
    expect(onChange).toHaveBeenLastCalledWith([
      { id: 'GigaChat-2-Max' },
      { id: 'GigaChat-2', name: 'GigaChat-2', maxTokens: 8_192 },
    ])
  })

  it('spells configured rows while the catalog is still being read', () => {
    const view = render(<GigaChatModelsEditor
      models={[
        { id: 'GigaChat-2', name: 'Lite', contextWindow: 128_000, maxTokens: 8_192 },
        { id: 'GigaChat-3-Pro' },
        { id: 42, name: 'Unnamed row' },
      ]}
      catalog={undefined}
      checking={false}
      disabled={false}
      t={t}
      onChange={() => {}}
      onCheck={() => {}}
    />)
    expect(screen.getByLabelText('Lite')).toBeTruthy()
    expect(view.container.querySelectorAll('li')).toHaveLength(3)
  })
})

describe('GigaChat card deployment details', () => {
  it('checks the already stored key when the field is left empty', async () => {
    const discover = vi.fn((_ns: string, request: { apiKey?: string }) => Promise.resolve(
      request.apiKey === undefined ? ok(CATALOG) : ok([]),
    ))
    await mountSection({ discover, credentials: { GIGACHAT_API_KEY: { configured: true, writable: true } } })
    fireEvent.click(await screen.findByRole('button', { name: en.fetchModels }))
    await waitFor(() => { expect(discover).toHaveBeenCalledTimes(2) })
    expect(discover).toHaveBeenLastCalledWith('llm-gigachat', { provider: 'gigachat', baseURL: 'https://api.giga.chat/v1' })
  })

  it('defaults the scope and tolerates a route without an endpoint', async () => {
    const namespace = gigaNamespace({ value: { authKeyEnv: 'GIGACHAT_API_KEY', models: CATALOG } })
    await mountSection({ namespace, entry: { defaultBaseURL: undefined, nativeAuth: undefined } })
    expect(screen.getByLabelText<HTMLSelectElement>(en.gigaChatScope).value).toBe('GIGACHAT_API_PERS')
    fireEvent.click(screen.getByRole('button', { name: en.customized }))
    expect(screen.getByLabelText<HTMLInputElement>(en.baseUrl).placeholder).toBe('')
  })

  it('clears deployment fields back to their defaults', async () => {
    const stored = {
      baseURL: 'https://api.giga.chat/v1',
      oauthURL: 'https://oauth.example/token',
      caFile: 'C:\\certs\\chain.pem',
      maxConcurrentRequests: 2,
      temperature: 0.5,
    }
    const namespace = gigaNamespace({
      value: { authKeyEnv: 'GIGACHAT_API_KEY', scope: 'GIGACHAT_API_PERS', models: CATALOG, ...stored },
      user: stored,
    })
    const { mutate } = await mountSection({ namespace })
    await screen.findByText('GigaChat 3 Pro')
    fireEvent.click(screen.getByRole('button', { name: en.customized }))
    fireEvent.change(screen.getByLabelText(en.baseUrl), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText(en.gigaChatOauthUrl), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText(en.gigaChatCaFile), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText(en.gigaChatConcurrency), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: en.apply }))
    await waitFor(() => { expect(mutate).toHaveBeenCalledTimes(1) })
    const { ops } = firstMutate(mutate)
    for (const path of [['baseURL'], ['oauthURL'], ['caFile'], ['maxConcurrentRequests']]) {
      expect(ops).toContainEqual({ op: 'unset', path })
    }
  })

  it('falls back to the generic page when the single row has no settings namespace', async () => {
    await mountSection({ namespaces: [] })
    expect(await screen.findByRole('heading', { name: en.title })).toBeTruthy()
  })

  it('checks a route that names no endpoint without inventing one', async () => {
    const discover = vi.fn(() => Promise.resolve(ok(CATALOG)))
    await mountSection({
      discover,
      entry: { defaultBaseURL: undefined, nativeAuth: undefined },
      credentials: { GIGACHAT_API_KEY: { configured: true, writable: true } },
    })
    fireEvent.click(await screen.findByRole('button', { name: en.fetchModels }))
    await waitFor(() => { expect(discover).toHaveBeenCalledTimes(2) })
    expect(discover).toHaveBeenLastCalledWith('llm-gigachat', { provider: 'gigachat' })
  })

  it('renders a route that declares endpoint environment variables', async () => {
    await mountSection({ entry: { baseURLEnv: ['GIGACHAT_REGION'] } })
    expect(await screen.findByRole('heading', { name: 'GigaChat' })).toBeTruthy()
  })

  it('shows the card when credentials cannot be described', async () => {
    await mountSection({ credentialsDescribeFailure: 'credential store unavailable' })
    expect(await screen.findByRole('heading', { name: 'GigaChat' })).toBeTruthy()
  })

  it('ignores a catalog answer that arrives after the card closed', async () => {
    let resolveAnswer: (value: unknown) => void = () => {}
    const discover = vi.fn(() => new Promise<unknown>((resolve) => { resolveAnswer = resolve }))
    const view = await mountSection({ discover })
    view.unmount()
    resolveAnswer(ok(CATALOG))
    await Promise.resolve()
    expect(discover).toHaveBeenCalled()
  })
})
