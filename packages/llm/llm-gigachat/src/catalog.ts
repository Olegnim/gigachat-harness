/**
 * The GigaChat generation models this fork advertises, with the identifiers the
 * API accepts for each.
 *
 * The catalog is code rather than a settings value because it carries the
 * context capacities and alias sets that the provider's `GET /models` listing
 * does not disclose. A deployment still narrows it through `models`; the Models
 * page offers exactly these entries.
 */

/** One advertised model and the identifiers the API accepts for it. */
export interface CatalogModel {
  /** Canonical id sent on the wire and stored in `models[].id`. */
  id: string
  /** Display name for the model picker and the Models page. */
  name: string
  /** Older ids the API still accepts for this model; a listing matches through them. */
  aliases: readonly string[]
  /** Combined context capacity in tokens. */
  contextWindow: number
  /** Output cap used when a request or the model entry sets none. */
  maxTokens: number
}

/**
 * Models available to individual (Freemium) accounts, plus the GigaChat 3 Pro
 * route the fork has always shipped.
 *
 * Capacities are the documented 128K for every entry. `GigaChat-3-Pro` is not
 * listed in the GigaChat API documentation, so it keeps the conservative 128K;
 * a deployment that knows its real window raises it through `models`.
 */
export const GIGACHAT_CATALOG: readonly CatalogModel[] = [
  {
    id: 'GigaChat-2', name: 'GigaChat 2 Lite', aliases: ['GigaChat'], contextWindow: 128_000, maxTokens: 8_192,
  },
  {
    id: 'GigaChat-2-Pro', name: 'GigaChat 2 Pro', aliases: ['GigaChat-Pro'], contextWindow: 128_000, maxTokens: 8_192,
  },
  {
    id: 'GigaChat-2-Max', name: 'GigaChat 2 Max', aliases: ['GigaChat-Max'], contextWindow: 128_000, maxTokens: 8_192,
  },
  {
    id: 'GigaChat-3-Ultra', name: 'GigaChat 3 Ultra', aliases: [], contextWindow: 128_000, maxTokens: 8_192,
  },
  {
    id: 'GigaChat-3-Pro', name: 'GigaChat 3 Pro', aliases: [], contextWindow: 128_000, maxTokens: 8_192,
  },
]

/**
 * Resolve one identifier a listing reported to its catalog entry.
 * @param id - model id as the endpoint named it.
 * @returns the matching entry, or undefined when the catalog does not know the id.
 */
export function catalogModelOf(id: string): CatalogModel | undefined {
  const wanted = id.trim().toLowerCase()
  return GIGACHAT_CATALOG.find(entry =>
    entry.id.toLowerCase() === wanted || entry.aliases.some(alias => alias.toLowerCase() === wanted))
}
