/**
 * The GigaChat model list: one row per catalog model this build ships, with a
 * checkbox that decides whether the model appears in the picker and a max
 * output cap per enabled model.
 *
 * The list is a projection of the profile's `models` array, not a free-form
 * editor: the catalog comes from the adapter, and only its entries can be
 * enabled, so a deployment cannot end up offering a model this build cannot
 * describe. The check action asks the adapter which of them the entered key
 * reaches; an unchecked model stays in the catalog and can be enabled again.
 */

import type { ReactNode } from 'react'
import type { LlmDiscoveredModel } from '@deepseek-ai/dsh-api-remotes/client'
import { Button, Checkbox } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { formatCapacity, parseCapacity } from './DeepSeekModelsEditor.tsx'
import type { ModelsKey } from './locales.ts'
import styles from './ModelsSection.module.css'

/** One configured row as the profile holds it. */
export type GigaChatModelDraft = Record<string, unknown>

/** Props of {@link GigaChatModelsEditor}. */
export interface GigaChatModelsEditorProps {
  /** The profile's `models` array as currently drafted. */
  models: readonly GigaChatModelDraft[]
  /** Catalog the adapter reports, or undefined while it is still being read. */
  catalog: readonly LlmDiscoveredModel[] | undefined
  /** Why reading the catalog failed, when it did. */
  catalogFailure?: string | undefined
  /** Ids the checked key reaches; undefined before the first check. */
  available?: ReadonlySet<string> | undefined
  /** Whether a key check is in flight. */
  checking: boolean
  /** Why the check cannot run now, when it cannot. */
  checkBlocked?: ModelsKey | undefined
  /** Whether saving is refused because no model is enabled. */
  requiredFailure?: string | undefined
  /** Disable every control (read-only deployment or a pending write). */
  disabled: boolean
  /** Section copy. */
  t: (key: ModelsKey) => string
  /** Replace the profile's model list. */
  onChange: (models: GigaChatModelDraft[]) => void
  /** Ask the adapter which models the key reaches. */
  onCheck: () => void
}

/** The stored cap of one entry, or the catalog default. */
function maxTokensOf(models: readonly GigaChatModelDraft[], id: string, fallback: number): number {
  const entry = models.find(model => model['id'] === id)
  return typeof entry?.['maxTokens'] === 'number' ? entry['maxTokens'] : fallback
}

/**
 * Render the GigaChat catalog with its check action.
 * @param props - drafted rows, catalog, availability, and copy.
 * @returns the model section.
 */
export function GigaChatModelsEditor(props: GigaChatModelsEditorProps): ReactNode {
  const { models, catalog, catalogFailure, available, checking, checkBlocked, requiredFailure, disabled, t, onChange, onCheck } = props
  const enabledIds = new Set(models.map(model => model['id']).filter((id): id is string => typeof id === 'string'))
  // A profile whose `models` array names an id the catalog lost still lists it,
  // so the row can be removed rather than silently surviving the save.
  const rows = catalog === undefined
    ? models.map(model => ({
      id: typeof model['id'] === 'string' ? model['id'] : '',
      name: typeof model['name'] === 'string' ? model['name'] : '',
      contextWindow: typeof model['contextWindow'] === 'number' ? model['contextWindow'] : undefined,
      maxTokens: typeof model['maxTokens'] === 'number' ? model['maxTokens'] : 8_192,
    }))
    : catalog.map(entry => ({
      id: entry.id,
      name: entry.name ?? entry.id,
      contextWindow: entry.contextWindow,
      maxTokens: entry.maxTokens ?? maxTokensOf(models, entry.id, 8_192),
    }))

  const toggle = (id: string, enabled: boolean): void => {
    if (!enabled) {
      onChange(models.filter(model => model['id'] !== id))
      return
    }
    const entry = rows.find(candidate => candidate.id === id)
    /* v8 ignore next -- the checkbox only renders for a catalog row */
    if (entry === undefined) return
    onChange([...models, {
      id: entry.id,
      name: entry.name,
      ...entry.contextWindow === undefined ? {} : { contextWindow: entry.contextWindow },
      maxTokens: entry.maxTokens,
    }])
  }

  const editMaxTokens = (id: string, text: string): void => {
    const trimmed = text.trim()
    if (trimmed.length === 0) {
      onChange(models.map((model) => {
        if (model['id'] !== id) return model
        const cleared = { ...model }
        Reflect.deleteProperty(cleared, 'maxTokens')
        return cleared
      }))
      return
    }
    const next = parseCapacity(trimmed)
    // Unreadable text leaves the stored cap untouched, so a half-typed number
    // never becomes a smaller one.
    if (next === undefined || Number.isNaN(next) || next <= 0) return
    onChange(models.map(model => model['id'] === id ? { ...model, maxTokens: next } : model))
  }

  return (
    <div className={styles['field']}>
      <div className={styles['gigaToolbar']}>
        <span className={styles['fieldLabel']}>{t('models')}</span>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || checking || checkBlocked !== undefined}
          title={checkBlocked === undefined ? undefined : t(checkBlocked)}
          onClick={onCheck}
        >
          {checking ? t('fetching') : t('fetchModels')}
        </Button>
      </div>
      <p className={styles['advancedHint']}>{t('gigaChatModelsHint')}</p>
      {catalogFailure === undefined ? null : <p className={styles['error']}>{catalogFailure}</p>}
      {requiredFailure === undefined ? null : <p className={styles['error']}>{requiredFailure}</p>}
      {available === undefined
        ? <p className={styles['advancedHint']}>{t('gigaChatCheckHint')}</p>
        : null}
      <ul className={styles['gigaModels']}>
        {rows.map((row) => {
          const enabled = enabledIds.has(row.id)
          const reachable = available === undefined ? undefined : available.has(row.id)
          return (
            <li key={row.id} className={styles['gigaModelRow']}>
              <Checkbox
                label={row.name}
                checked={enabled}
                disabled={disabled}
                onChange={(checked) => { toggle(row.id, checked) }}
              />
              <span className={styles['gigaModelId']}>{row.id}</span>
              {row.contextWindow === undefined
                ? null
                : (
                  <span className={styles['gigaModelMeta']}>
                    {`${t('contextWindow')} ${formatCapacity(row.contextWindow)}`}
                  </span>
                )}
              {reachable === undefined
                ? null
                : (
                  <span className={reachable ? styles['gigaAvailable'] : styles['gigaUnavailable']}>
                    {t(reachable ? 'gigaChatAvailable' : 'gigaChatUnavailable')}
                  </span>
                )}
              {enabled
                ? (
                  <input
                    className={`${styles['input']} ${styles['gigaModelLimit']}`}
                    type="text"
                    inputMode="numeric"
                    value={formatCapacity(maxTokensOf(models, row.id, row.maxTokens))}
                    aria-label={`${t('maxTokens')} — ${row.name}`}
                    disabled={disabled}
                    onChange={(event) => { editMaxTokens(row.id, event.target.value) }}
                  />
                )
                : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
