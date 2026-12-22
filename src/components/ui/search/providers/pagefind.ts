import { mergeSearchIndexes } from '@cloudflare/nimbus-docs/client';
import type {
  SearchProvider,
  SearchResult
} from '@cloudflare/nimbus-docs/types';
import { config, searchIndex } from 'virtual:nimbus/config';

interface PagefindSubResult {
  title?: string;
  url?: string;
}

interface PagefindResultData {
  url: string;
  excerpt?: string;
  meta?: { title?: string };
  sub_results?: PagefindSubResult[];
}

interface PagefindSearchResponse {
  results: Array<{ data(): Promise<PagefindResultData> }>;
}

interface PagefindFilters {
  [key: string]:
    | string
    | string[]
    | { none?: string | string[]; any?: string | string[] };
}

interface PagefindApi {
  init(): Promise<void>;
  filters(): Promise<unknown>;
  destroy(): Promise<void>;
  mergeIndex(indexPath: string, options?: { baseUrl?: string }): Promise<void>;
  search(
    query: string,
    options?: { filters?: PagefindFilters }
  ): Promise<PagefindSearchResponse>;
}

interface PagefindModule {
  createInstance(options: { basePath: string; baseUrl: string }): PagefindApi;
}

let loading: Promise<PagefindApi> | undefined;
let importFailures = 0;

/**
 * Default Pagefind filters applied to every search.
 *
 * Versioning: when the site has a `versions.deprecated` list, the
 * layout emits `data-pagefind-filter="status:deprecated"` on every
 * deprecated-version page. Search defaults to current and non-deprecated
 * results.
 *
 * Versions are still searchable individually — readers on a v0 page
 * who explicitly search from there can opt the UI into a version-scoped
 * filter. The default exclusion is just for the top-level search.
 *
 * Computed at module-import time so we don't pay the config lookup on
 * every keystroke.
 */
const defaultFilters: PagefindFilters | undefined =
  config.versions &&
  config.versions.deprecated &&
  config.versions.deprecated.length > 0
    ? { status: { none: 'deprecated' } }
    : undefined;

async function loadPagefind(): Promise<PagefindApi> {
  // Nimbus provides served bundle paths, including the base and any slice
  // prefix, while Pagefind adds only the base to results from the output root.
  const pagefindUrl = new URL(
    `${searchIndex.bundle}pagefind.js`,
    window.location.origin
  );
  // Browsers cache failed module loads by URL within this document.
  if (importFailures)
    pagefindUrl.searchParams.set('retry', String(importFailures));

  let module: PagefindModule;
  try {
    module = (await import(
      /* @vite-ignore */ pagefindUrl.href
    )) as PagefindModule;
  } catch (error) {
    importFailures++;
    throw error;
  }

  const baseUrl = `${(import.meta.env.BASE_URL ?? '/').replace(/\/+$/, '')}/`;
  const candidate = module.createInstance({
    basePath: searchIndex.bundle,
    baseUrl
  });
  try {
    await candidate.init();
    // In Pagefind's main-thread fallback, init() can finish before the
    // primary index is ready. Merging a sibling needs that primary index.
    await candidate.filters();
    await mergeSearchIndexes(candidate, searchIndex.merge, { baseUrl });
    return candidate;
  } catch (error) {
    await candidate.destroy().catch(() => {});
    throw error;
  }
}

function getPagefind(): Promise<PagefindApi> {
  return (loading ??= loadPagefind().catch(error => {
    loading = undefined;
    throw error;
  }));
}

export const provider: SearchProvider = {
  async init() {
    await getPagefind();
  },

  async search(query, { signal } = {}) {
    signal?.throwIfAborted();
    const pagefind = await getPagefind();
    signal?.throwIfAborted();

    const search = await pagefind.search(
      query,
      defaultFilters ? { filters: defaultFilters } : undefined
    );
    // Pagefind cannot abort work it has already started, but do not start
    // loading per-result details if the query was discarded during search().
    signal?.throwIfAborted();
    const results = await Promise.all(
      search.results.slice(0, 10).map(result => result.data())
    );
    signal?.throwIfAborted();
    return results.map((result): SearchResult => ({
      title: result.meta?.title ?? 'Untitled',
      url: result.url,
      snippet: result.excerpt,
      subResults: result.sub_results
        ?.filter((sub): sub is Required<PagefindSubResult> =>
          Boolean(sub.title && sub.url)
        )
        .map(sub => ({ title: sub.title, url: sub.url }))
    }));
  }
};
