import { expect, type Page } from '@playwright/test';
import { smokeTest as test } from './preview';

test.use({ viewport: { width: 1280, height: 900 } });

test.beforeEach(async ({ page }) => {
  await page.goto('/faq/');
});

test('the search button opens search and focuses the box', async ({ page }) => {
  await page
    .getByRole('button', { name: /^Search/ })
    .first()
    .click();
  await expect(page.locator('[data-search-dialog]').first()).toHaveAttribute(
    'open',
    ''
  );
  await expect(page.locator('[data-search-input]').first()).toBeFocused();
});

test('Ctrl+K opens search and focuses the box', async ({ page }) => {
  await page.keyboard.press('Control+k');
  await expect(page.locator('[data-search-dialog]').first()).toHaveAttribute(
    'open',
    ''
  );
  await expect(page.locator('[data-search-input]').first()).toBeFocused();
});

test('Escape closes search and returns focus to the search button', async ({
  page
}) => {
  const button = page.getByRole('button', { name: /^Search/ }).first();
  await button.click();
  await expect(page.locator('[data-search-input]').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-search-input]').first()).toBeHidden();
  await expect(button).toBeFocused();
});

test('Escape returns focus to the search button when a click did not focus it', async ({
  page
}) => {
  const button = page.getByRole('button', { name: /^Search/ }).first();
  await button.dispatchEvent('click');
  await expect(page.locator('[data-search-input]').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
});

test('a query lists results and announces the count', async ({ page }) => {
  await page.keyboard.press('Control+k');
  await page.locator('[data-search-input]').first().fill('git');
  await expect(
    page.locator('[data-search-dialog] [role="status"]').first()
  ).toHaveText(/\d+ results?/);
  await expect(page.locator('[data-search-results] a').first()).toBeVisible();
});

test('clicking a result opens that page', async ({ page }) => {
  await page.keyboard.press('Control+k');
  await page.locator('[data-search-input]').first().fill('git');
  const link = page.locator('[data-search-results] a').first();
  await expect(link).toBeVisible();
  const target = new URL((await link.getAttribute('href'))!, page.url());
  expect(target.origin).toBe(new URL(page.url()).origin);
  await link.click();
  await expect(page).toHaveURL(target.href);
});

test('ArrowDown then Enter opens the first result', async ({ page }) => {
  await page.keyboard.press('Control+k');
  const input = page.locator('[data-search-input]').first();
  await input.fill('git');
  const link = page.locator('[data-search-results] a').first();
  await expect(link).toBeVisible();
  const target = new URL((await link.getAttribute('href'))!, page.url());
  expect(target.origin).toBe(new URL(page.url()).origin);
  await input.press('ArrowDown');
  await input.press('Enter');
  await expect(page).toHaveURL(target.href);
});

test('an unmatched query says so', async ({ page }) => {
  await page.keyboard.press('Control+k');
  await page.locator('[data-search-input]').first().fill('qqqqqqqqqq');
  await expect(
    page.locator('[data-search-dialog] [role="status"]').first()
  ).toHaveText('No results found.');
  await expect(page.locator('[data-search-results] a')).toHaveCount(0);
});

async function openSearch(page: Page) {
  await page.keyboard.press('Control+k');
  return page.getByRole('combobox', { name: 'Search documentation' });
}

async function pauseSearchDebounce(page: Page) {
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
}

for (const [edit, query] of [
  ['changing', 'remote'],
  ['clearing', '']
] as const) {
  test(`${edit} a query immediately makes its highlighted result unavailable`, async ({
    page
  }) => {
    const initialURL = page.url();
    await pauseSearchDebounce(page);
    const input = await openSearch(page);
    const listbox = page.locator('[data-search-results]').first();
    await input.fill('git');
    await page.clock.runFor(150);
    const first = listbox.getByRole('option').first();
    await expect(first).toBeVisible();
    const target = new URL((await first.getAttribute('href'))!, initialURL);
    expect(target.origin).toBe(new URL(initialURL).origin);
    await input.press('ArrowDown');
    await expect(input).toHaveAttribute('aria-activedescendant', /.+/);

    await input.fill(query);
    await input.press('Enter');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(query);
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await expect(input).not.toHaveAttribute('aria-activedescendant', /.+/);
    await expect(listbox).toBeHidden();
    await expect(page).toHaveURL(initialURL);
    if (!query)
      await expect(page.getByRole('status')).toHaveText('Type to search…');
  });
}

test('Home and End retain native text editing in the combobox', async ({
  page
}) => {
  const input = await openSearch(page);
  await input.fill('git');
  await expect(page.getByRole('option').first()).toBeVisible();

  // Compare against a native input on this browser/OS, where Home and End
  // need not move the caret in the same way as on other platforms.
  const reference = page.getByRole('textbox', { name: 'Native text editing' });
  await input.evaluate(element => {
    const native = document.createElement('input');
    native.setAttribute('aria-label', 'Native text editing');
    element.after(native);
  });
  await reference.fill('git');
  for (const key of ['Home', 'End']) {
    const selectionAfter = async (field: typeof input) => {
      await field.evaluate((element: HTMLInputElement) => {
        element.focus();
        element.setSelectionRange(1, 1);
      });
      await field.press(key);
      return field.evaluate((element: HTMLInputElement) => [
        element.selectionStart,
        element.selectionEnd
      ]);
    };
    expect(await selectionAfter(input)).toEqual(
      await selectionAfter(reference)
    );
    await expect(input).not.toHaveAttribute('aria-activedescendant', /.+/);
  }
});

test('the highlighted result is the sole selected option', async ({ page }) => {
  const input = await openSearch(page);
  await input.fill('git');
  const options = page.getByRole('option');
  await expect(options.nth(1)).toBeVisible();
  await expect(page.getByRole('option', { selected: true })).toHaveCount(0);

  for (const index of [0, 1]) {
    await input.press('ArrowDown');
    const selected = page.getByRole('option', { selected: true });
    await expect(selected).toHaveCount(1);
    await expect(options.nth(index)).toHaveAttribute('aria-selected', 'true');
    await expect(options.nth(1 - index)).toHaveAttribute(
      'aria-selected',
      'false'
    );
    await expect(selected).toHaveAttribute('data-highlighted', '');
    await expect(input).toHaveAttribute(
      'aria-activedescendant',
      (await selected.getAttribute('id'))!
    );
    await expect(input).toBeFocused();
  }
});

test('composing Enter does not activate the highlighted result', async ({
  page
}) => {
  const input = await openSearch(page);
  await input.fill('git');
  const option = page.getByRole('option').first();
  await expect(option).toBeVisible();
  const target = new URL((await option.getAttribute('href'))!, page.url());
  expect(target.origin).toBe(new URL(page.url()).origin);
  await input.press('ArrowDown');
  await input.dispatchEvent('keydown', {
    key: 'Enter',
    isComposing: true,
    bubbles: true,
    cancelable: true
  });
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('git');
});

test('search finds homepage-only content', async ({ page }) => {
  const input = await openSearch(page);
  await input.fill('Donate to our charity');
  const home = page
    .getByRole('option')
    .and(page.locator('a[href="/"]', { hasText: 'Donate to our charity' }));
  await expect(home).toBeVisible();
});

const pagefindPath = '/pagefind/pagefind.js';

test('a missing search bundle reports an error and can be retried without reloading', async ({
  page
}) => {
  await page.route(
    /\/pagefind\/pagefind\.js(?:\?|$)/,
    route =>
      route.fulfill({
        status: 404,
        contentType: 'text/plain',
        body: 'Missing search bundle'
      }),
    { times: 1 }
  );

  const input = await openSearch(page);
  await expect(page.getByRole('status')).toHaveText(/Search could not load/);
  await input.press('Escape');
  await openSearch(page);
  await input.fill('git');
  await expect(page.getByRole('option').first()).toBeVisible();
});

async function routePagefind(page: Page) {
  await page.route(pagefindPath, route =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `
        let initCalls = 0;
        let oldSearchStarted = false;
        let obsoleteDetails = 0;
        const pendingInit = Promise.withResolvers();
        const pendingSearch = Promise.withResolvers();
        export function options() {}
        export async function init() {
          initCalls++;
          if (initCalls === 1) await pendingInit.promise;
        }
        export async function search(query) {
          if (query === 'old') {
            oldSearchStarted = true;
            await pendingSearch.promise;
          }
          return {
            results: [{
              async data() {
                if (query === 'old') obsoleteDetails++;
                return { url: '/faq/', meta: { title: query } };
              }
            }]
          };
        }
        export function createInstance() {
          return { init, search, async filters() {}, async destroy() {} };
        }
        export function snapshot() { return { initCalls, oldSearchStarted, obsoleteDetails }; }
        export function failInit() { pendingInit.reject(new Error('Index error')); }
        export function finishInit() { pendingInit.resolve(); }
        export function finishSearch() { pendingSearch.resolve(); }
      `
    })
  );
}

interface PagefindFixture {
  snapshot(): {
    initCalls: number;
    oldSearchStarted: boolean;
    obsoleteDetails: number;
  };
  failInit(): void;
  finishInit(): void;
  finishSearch(): void;
}

function pagefindAction(page: Page, action: keyof PagefindFixture) {
  return page.evaluate(
    async ({ path, action }) => {
      // Import the intercepted same-origin module in the browser's module map.
      const pagefind = (await import(path)) as PagefindFixture;
      return pagefind[action]();
    },
    { path: pagefindPath, action }
  );
}

test('rapid queries share pending initialization and a late failure cannot replace cleared state', async ({
  page
}) => {
  await routePagefind(page);
  await pauseSearchDebounce(page);
  const input = await openSearch(page);
  const status = page.getByRole('status');
  await expect
    .poll(() => pagefindAction(page, 'snapshot'))
    .toMatchObject({ initCalls: 1 });
  await input.fill('old');
  await page.clock.runFor(150);
  await expect(status).toHaveText('Searching…');
  await input.fill('current');
  await page.clock.runFor(150);
  await input.clear();
  // Flush the debounce before rejecting, so only an obsolete continuation
  // could replace the cleared state.
  await page.clock.runFor(150);
  await pagefindAction(page, 'failInit');
  expect.soft(await pagefindAction(page, 'snapshot')).toMatchObject({
    initCalls: 1
  });
  await expect(status).toHaveText('Type to search…');

  await input.fill('recovered');
  await page.clock.runFor(150);
  await expect(page.getByRole('option', { name: 'recovered' })).toBeVisible();
});

for (const invalidate of [
  'changing the query',
  'closing the dialog'
] as const) {
  test(`${invalidate} skips obsolete Pagefind result detail requests`, async ({
    page
  }) => {
    await routePagefind(page);
    await pauseSearchDebounce(page);
    const input = await openSearch(page);
    const status = page.getByRole('status');
    await expect
      .poll(() => pagefindAction(page, 'snapshot'))
      .toMatchObject({ initCalls: 1 });
    await pagefindAction(page, 'finishInit');
    await input.fill('old');
    await page.clock.runFor(150);
    await expect
      .poll(() => pagefindAction(page, 'snapshot'))
      .toMatchObject({ oldSearchStarted: true });

    if (invalidate === 'closing the dialog') {
      await input.press('Escape');
      await expect(input).toBeHidden();
      // Let the queued native close event run before resolving the search.
      await page.clock.runFor(150);
      await pagefindAction(page, 'finishSearch');
      await openSearch(page);
      await expect(input).toHaveValue('');
      await expect(status).toHaveText('Type to search…');
    } else {
      await input.fill('current');
      await pagefindAction(page, 'finishSearch');
    }
    expect(await pagefindAction(page, 'snapshot')).toMatchObject({
      obsoleteDetails: 0
    });

    await input.fill('recovered');
    await page.clock.runFor(150);
    await expect(page.getByRole('option', { name: 'recovered' })).toBeVisible();
  });
}

test('a search highlight matches a docs highlight', async ({ page }) => {
  const background = await page.locator('.docs-content').evaluate(element => {
    const mark = document.createElement('mark');
    mark.textContent = 'git';
    element.append(mark);
    const background = getComputedStyle(mark).backgroundColor;
    mark.remove();
    return background;
  });
  expect(background).toBe('rgba(0, 46, 173, 0.3)');
  await page.keyboard.press('Control+k');
  await page.locator('[data-search-input]').first().fill('git');
  await expect(page.locator('[data-search-results] mark').first()).toHaveCSS(
    'background-color',
    background
  );
});

test('focus shows the design ring in search', async ({ page }) => {
  await page.keyboard.press('Control+k');
  const input = page.locator('[data-search-input]').first();
  await expect(input).toHaveCSS('outline-style', 'solid');
  await input.fill('git');
  const link = page.locator('[data-search-results] a').first();
  await expect(link).toBeVisible();
  await link.focus();
  await expect(link).toHaveCSS('outline-color', 'rgb(25, 142, 238)');
  await expect(link).toHaveCSS('outline-style', 'solid');
  await expect(link).toHaveCSS('outline-width', '3px');
});
