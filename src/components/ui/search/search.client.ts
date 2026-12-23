import { mount } from '@cloudflare/nimbus-docs/client';
import type {
  SearchProvider,
  SearchResult
} from '@cloudflare/nimbus-docs/types';
import { provider } from './providers/pagefind';

export interface SearchConfig {
  input: HTMLInputElement;
  resultsContainer: HTMLElement;
  emptyState: HTMLElement;
  provider: SearchProvider;
  onNavigate?: () => void;
}

export interface SearchInstance {
  reset(): Promise<void>;
  cancel(): void;
  destroy(): void;
}

export function initSearch(config: SearchConfig): SearchInstance {
  const { input, resultsContainer, emptyState, provider, onNavigate } = config;

  let composing = false;
  let activeIndex = -1;
  let resultIdCounter = 0;
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  let activeController: AbortController | undefined;

  function getOptions() {
    return resultsContainer.querySelectorAll<HTMLAnchorElement>(
      "[role='option']"
    );
  }

  function updateActive(newIndex: number): void {
    const options = getOptions();
    const next = Math.max(-1, Math.min(newIndex, options.length - 1));
    if (next === activeIndex) return;

    const previous = options[activeIndex];
    previous?.removeAttribute('data-highlighted');
    previous?.setAttribute('aria-selected', 'false');
    activeIndex = next;

    const active = options[activeIndex];
    if (active) {
      active.setAttribute('data-highlighted', '');
      active.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', active.id);
      active.scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function clearResults(): void {
    resultsContainer.replaceChildren();
    resultsContainer.hidden = true;
    activeIndex = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function setStatus(text: string, announcementOnly = false): void {
    emptyState.classList.toggle('sr-only', announcementOnly);
    emptyState.textContent = text;
  }

  function cancel(): void {
    clearTimeout(debounceTimer);
    debounceTimer = undefined;
    activeController?.abort();
    activeController = undefined;
  }

  function startOperation(): AbortSignal {
    activeController = new AbortController();
    return activeController.signal;
  }

  function resultOption(href: string, className: string): HTMLAnchorElement {
    const option = document.createElement('a');
    option.id = `search-result-${resultIdCounter++}`;
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', 'false');
    option.tabIndex = -1;
    option.href = href;
    option.className = `block no-underline transition-colors hover:bg-accent data-[highlighted]:bg-accent data-[highlighted]:outline-2 data-[highlighted]:-outline-offset-2 data-[highlighted]:outline-ring ${className}`;
    option.addEventListener('click', () => onNavigate?.());
    return option;
  }

  function buildResult(result: SearchResult): HTMLElement[] {
    const page = resultOption(result.url, 'rounded-lg px-2 py-2');
    const title = document.createElement('span');
    title.className = 'block truncate text-base font-semibold text-foreground';
    title.textContent = result.title;
    page.appendChild(title);

    if (result.snippet) {
      const snippet = document.createElement('span');
      snippet.className =
        'mt-1 block line-clamp-2 text-sm text-muted-foreground';
      snippet.innerHTML = result.snippet;
      page.appendChild(snippet);
    }

    const sections = (result.subResults ?? []).slice(0, 3).map(sub => {
      const section = resultOption(
        sub.url,
        'ms-5 truncate border-s border-border py-1 ps-3 text-sm text-muted-foreground hover:text-foreground'
      );
      section.textContent = sub.title;
      section.setAttribute('aria-label', `${sub.title}, in ${result.title}`);
      return section;
    });

    return [page, ...sections];
  }

  async function ensureInitialized(signal: AbortSignal): Promise<boolean> {
    try {
      await provider.init?.();
      return !signal.aborted;
    } catch {
      if (!signal.aborted) {
        setStatus(
          import.meta.env.DEV
            ? 'Search is available after a production build.'
            : 'Search could not load. Check your connection and try again. If it persists, ask the site owner to rebuild and deploy the search index.'
        );
      }
      return false;
    }
  }

  async function runSearch(query: string): Promise<void> {
    const signal = startOperation();
    if (!(await ensureInitialized(signal)) || signal.aborted) return;

    try {
      const results = await provider.search(query, { signal });
      if (signal.aborted) return;

      if (results.length === 0) {
        setStatus('No results found.');
        return;
      }

      setStatus(
        results.length === 1 ? '1 result' : `${results.length} results`,
        true
      );
      for (const result of results)
        resultsContainer.append(...buildResult(result));
      resultsContainer.hidden = false;
      input.setAttribute('aria-expanded', 'true');
    } catch {
      if (signal.aborted) return;
      clearResults();
      setStatus('Search is temporarily unavailable.');
    }
  }

  function handleInput(event?: Event): void {
    cancel();
    clearResults();

    const query = input.value.trim();
    if (
      !query ||
      composing ||
      (event instanceof InputEvent && event.isComposing)
    ) {
      setStatus('Type to search…');
      return;
    }

    setStatus('Searching…');
    debounceTimer = setTimeout(() => {
      debounceTimer = undefined;
      void runSearch(query);
    }, 150);
  }

  function handleCompositionStart(): void {
    composing = true;
    handleInput();
  }

  function handleCompositionEnd(): void {
    composing = false;
    handleInput();
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (composing || event.isComposing) return;

    const { key } = event;
    if (
      key === 'Home' ||
      key === 'End' ||
      key === 'ArrowLeft' ||
      key === 'ArrowRight'
    ) {
      if (activeIndex >= 0) updateActive(-1);
      return;
    }

    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    if (resultsContainer.hidden) return;

    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      updateActive(activeIndex + (key === 'ArrowDown' ? 1 : -1));
    } else if (key === 'Enter' && activeIndex >= 0) {
      event.preventDefault();
      getOptions()[activeIndex]?.click();
    }
  }

  input.addEventListener('input', handleInput);
  input.addEventListener('compositionstart', handleCompositionStart);
  input.addEventListener('compositionend', handleCompositionEnd);
  input.addEventListener('keydown', handleKeydown);

  return {
    async reset() {
      cancel();
      composing = false;
      input.value = '';
      clearResults();
      setStatus('Type to search…');
      input.focus();
      await ensureInitialized(startOperation());
    },
    cancel,
    destroy() {
      cancel();
      input.removeEventListener('input', handleInput);
      input.removeEventListener('compositionstart', handleCompositionStart);
      input.removeEventListener('compositionend', handleCompositionEnd);
      input.removeEventListener('keydown', handleKeydown);
    }
  };
}

// ---------------------------------------------------------------------------
// Bootstrap — imported for its side effects by SearchDialog.astro
// (`import "./search.client"`). Wires each dialog through mount() and binds the
// global open shortcut once.
// ---------------------------------------------------------------------------

type SearchDialogElement = HTMLDialogElement & {
  __openSearchDialog?: () => void;
};

function primaryDialog(): SearchDialogElement | null {
  return document.querySelector<SearchDialogElement>(
    '[data-search-dialog][data-search-ready]'
  );
}

let globalsBound = false;

function bindGlobals() {
  if (globalsBound) return;
  globalsBound = true;

  document.addEventListener('click', event => {
    const trigger = (event.target as Element | null)?.closest<HTMLElement>(
      '[data-search-trigger]'
    );
    if (!trigger) return;
    trigger.focus();
    primaryDialog()?.__openSearchDialog?.();
  });

  document.addEventListener('keydown', event => {
    if (
      event.isComposing ||
      !(event.metaKey || event.ctrlKey) ||
      event.key.toLowerCase() !== 'k'
    )
      return;
    const dialog = primaryDialog();
    if (!dialog) return;
    event.preventDefault();
    if (dialog.open) dialog.close();
    else dialog.__openSearchDialog?.();
  });
}

// Per-element wiring: idempotent discovery now and on astro:page-load, teardown
// on astro:before-swap. Replaces the hand-rolled data-search-ready init loop;
// data-search-ready is now just the "wired" marker primaryDialog() selects on.
mount('[data-search-dialog]', root => {
  const dialog = root as SearchDialogElement;
  dialog.setAttribute('data-search-ready', 'true');

  const input = dialog.querySelector<HTMLInputElement>('[data-search-input]');
  const resultsContainer = dialog.querySelector<HTMLElement>(
    '[data-search-results]'
  );
  const emptyState = dialog.querySelector<HTMLElement>('[data-search-empty]');
  if (!input || !resultsContainer || !emptyState) return () => {};

  const search = initSearch({
    input,
    resultsContainer,
    emptyState,
    provider,
    onNavigate: () => dialog.close()
  });

  dialog.__openSearchDialog = () => {
    if (!dialog.open) dialog.showModal();
    void search.reset();
  };

  // Native Escape, close buttons, and the backdrop all change `open`; the
  // `close` event itself is queued for a later rendering step.
  const observer = new MutationObserver(() => {
    if (!dialog.open) search.cancel();
  });
  observer.observe(dialog, { attributes: true, attributeFilter: ['open'] });

  return () => {
    observer.disconnect();
    search.destroy();
  };
});

bindGlobals();
