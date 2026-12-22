import { globSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { assetsDirectory } from './doc-inventory';
import { previewGet, smokeTest } from './preview';

test('text uses only the weights Lato ships', async ({ page }) => {
  await page.goto('/how-to-setup-freecodecamp-locally/');
  const weights = await page.evaluate(() => {
    const seen = new Set<string>();
    for (const element of document.querySelectorAll('body *')) {
      const { fontFamily, fontWeight } = getComputedStyle(element);
      if (!fontFamily.includes('Hack')) seen.add(fontWeight);
    }
    return [...seen].sort();
  });
  expect(weights).toEqual(['400', '700']);
});

test('Lato preloads the two emitted text faces and supplies an Arial fallback', async ({
  page,
  request,
  baseURL
}) => {
  const origin = new URL(baseURL!).origin;
  await page.goto('/faq/');
  const fonts = await page.evaluate(() => {
    const family = getComputedStyle(
      document.querySelector('main h1')!
    ).fontFamily;
    const faces = Array.from(document.styleSheets)
      .filter(
        sheet => !sheet.href || new URL(sheet.href).origin === location.origin
      )
      .flatMap(sheet => [...sheet.cssRules])
      .filter(rule => rule instanceof CSSFontFaceRule)
      .map(({ style }) => ({
        family: style.fontFamily.replaceAll('"', ''),
        source: style.getPropertyValue('src'),
        weight: style.fontWeight,
        adjust: style.getPropertyValue('size-adjust')
      }));
    const preloads = Array.from(
      document.querySelectorAll<HTMLLinkElement>(
        'link[rel="preload"][as="font"]'
      ),
      link => ({
        href: link.href,
        type: link.type,
        crossOrigin: link.crossOrigin
      })
    );
    return { family, faces, preloads };
  });
  const [primary, fallback, generic] = fonts.family
    .split(',')
    .map(name => name.trim().replaceAll('"', ''));
  expect(primary).toMatch(/^Lato-/);
  expect(fallback).toBe(`${primary} fallback: Arial`);
  expect(generic).toBe('sans-serif');
  expect(fonts.preloads).toHaveLength(2);
  const weights: string[] = [];
  for (const preload of fonts.preloads) {
    expect(preload.type).toBe('font/woff2');
    expect(preload.crossOrigin).toBe('anonymous');
    expect(preload.href).toMatch(/\/_astro\/.+\.woff2$/);
    const resource = new URL(preload.href);
    const face = fonts.faces.find(
      face => face.family === primary && face.source.includes(resource.pathname)
    );
    expect(face, preload.href).toBeDefined();
    weights.push(face!.weight);
    const response = await previewGet(request, resource, origin);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('font/woff2');
    expect((await response.body()).subarray(0, 4).toString('ascii')).toBe(
      'wOF2'
    );
  }
  expect(weights.sort()).toEqual(['400', '700']);
  for (const [weight, local] of [
    ['400', 'Arial'],
    ['700', 'Arial Bold']
  ]) {
    const face = fonts.faces.find(
      face => face.family === fallback && face.weight === weight
    );
    expect(face?.source).toBe(`local("${local}")`);
    expect(face?.adjust).toMatch(/^\d+(\.\d+)?%$/);
    expect(face?.adjust).not.toBe('100%');
  }
});

test('text stays visible in the fallback when Lato cannot load', async ({
  page
}) => {
  const blocked: string[] = [];
  await page.route('**/_astro/**/*.woff2', route => {
    blocked.push(route.request().url());
    return route.abort();
  });
  await page.goto('/faq/');
  const heading = page.getByRole('heading', {
    name: 'Frequently Asked Questions'
  });
  await expect(heading).toBeVisible();
  const fonts = await heading.evaluate(async node => {
    await document.fonts.ready;
    const [primary, fallback] = getComputedStyle(node).fontFamily.split(',');
    const faceName = fallback.trim().replaceAll('"', '');
    const local = new FontFace('Local Arial probe', 'local("Arial Bold")', {
      weight: '700'
    });
    const hasArial = await local.load().then(
      () => true,
      () => false
    );
    return {
      hasArial,
      fallbackLoaded: [...document.fonts].some(
        face =>
          face.family.replaceAll('"', '') === faceName &&
          face.weight === '700' &&
          face.status === 'loaded'
      ),
      primaryLoaded: [...document.fonts].some(
        face => face.family === primary && face.status === 'loaded'
      )
    };
  });
  expect(blocked.length).toBeGreaterThan(0);
  expect(fonts.primaryLoaded).toBe(false);
  if (fonts.hasArial) expect(fonts.fallbackLoaded).toBe(true);
});

test('packaged first-load assets stay within the measured byte budgets', () => {
  // Cold baseline: home 32 KiB, setup 84 KiB, JS 44 KiB, CSS 70 KiB,
  // WOFF2 213 KiB, active Pagefind 924 KiB. Raw bytes are deterministic.
  for (const [pattern, budgetKiB] of [
    ['index.html', 48],
    ['how-to-setup-freecodecamp-locally/index.html', 112],
    ['_astro/**/*.js', 64],
    ['_astro/**/*.css', 96],
    ['_astro/**/*.woff2', 280],
    ['pagefind/**/*', 1280]
  ] as const) {
    const bytes = globSync(pattern, {
      cwd: assetsDirectory,
      withFileTypes: true
    })
      .filter(entry => entry.isFile())
      .reduce(
        (sum, entry) => sum + statSync(join(entry.parentPath, entry.name)).size,
        0
      );
    expect(bytes, pattern).toBeGreaterThan(0);
    expect(bytes, pattern).toBeLessThanOrEqual(budgetKiB * 1024);
  }
});

smokeTest(
  'the landing image is a modern format and loads first',
  async ({ page }) => {
    await page.goto('/');
    const image = page.locator('main img').first();
    await expect(image).toHaveAttribute('fetchpriority', 'high');
    await expect(image).toHaveAttribute('src', /\.(avif|webp)/);
  }
);

test('localized screenshots are usable and the animated walkthrough is opt-in', async ({
  page,
  baseURL
}) => {
  const origin = new URL(baseURL!).origin;
  for (const [route, images] of [
    [
      '/authors-analytics-manual/',
      [
        [
          'Show steps to search by language on Google Analytics',
          '/images/google-analytics/search-by-language.png'
        ],
        [
          'Show steps to filter the Pages and Screens report by author on Google Analytics',
          '/images/google-analytics/filter-by-author.png'
        ]
      ]
    ],
    [
      '/how-to-open-a-pull-request/',
      [
        [
          'Compare & pull request prompt on GitHub',
          '/images/github/compare-pull-request-prompt.png'
        ],
        [
          'Comparing forks when making a pull request',
          '/images/github/comparing-forks-for-pull-request.png'
        ]
      ]
    ]
  ] as const) {
    await page.goto(route);
    for (const [alt, path] of images) {
      const image = page.getByRole('img', {
        name: `Image - ${alt}`,
        exact: true
      });
      if (route === '/how-to-open-a-pull-request/') {
        const disclosure = page.locator('main details').filter({
          has: page.locator(`img[src="${path}"]`)
        });
        await expect(image).toBeHidden();
        await disclosure.getByText('See screenshot', { exact: true }).click();
        await expect(disclosure).toHaveJSProperty('open', true);
      }
      await image.scrollIntoViewIfNeeded();
      await expect(image).toBeVisible();
      await expect(image).toHaveAttribute('src', path);
      const dimensions = await image.evaluate(async node => {
        if (!(node instanceof HTMLImageElement))
          throw new Error('Expected an image');
        await node.decode();
        return {
          url: node.currentSrc,
          width: Number(node.getAttribute('width')),
          height: Number(node.getAttribute('height')),
          naturalWidth: node.naturalWidth,
          naturalHeight: node.naturalHeight
        };
      });
      expect(dimensions.url).toBe(`${origin}${path}`);
      expect(dimensions.naturalWidth).toBeGreaterThan(0);
      expect(dimensions.naturalHeight).toBeGreaterThan(0);
      expect(dimensions.width).toBe(dimensions.naturalWidth);
      expect(dimensions.height).toBe(dimensions.naturalHeight);
    }
  }

  const gifPath = '/images/github/how-to-untrack.gif';
  const gif = `${origin}${gifPath}`;
  const requests: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname === gifPath)
      requests.push(request.url());
  });
  await page.clock.install();
  await page.goto('/troubleshooting-development-issues/');
  const link = page.getByRole('link', {
    name: 'Watch the terminal walkthrough (animated GIF, 3.2 MB)'
  });
  await expect(link).toHaveAttribute('href', gifPath);
  await expect(link).toHaveAttribute('data-astro-prefetch', 'false');
  await link.hover();
  await page.clock.runFor(1_000);
  await link.focus();
  await expect(link).toBeFocused();
  await page.clock.runFor(1_000);
  expect(requests).toEqual([]);

  const response = page.waitForResponse(
    response =>
      response.url() === gif && response.request().isNavigationRequest()
  );
  await link.press('Enter');
  const download = await response;
  expect(download.status()).toBe(200);
  expect(download.headers()['content-type']).toContain('image/gif');
  await expect(page).toHaveURL(gif);
});

test('fonts come from the cache on the next page', async ({ page }) => {
  await page.goto('/faq/');
  await page.evaluate(() => document.fonts.ready);
  await page.goto('/getting-started/');
  await page.evaluate(() => document.fonts.ready);
  const transfers = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter(({ name }) => name.endsWith('.woff2'))
      .map(entry => (entry as PerformanceResourceTiming).transferSize)
  );
  expect(transfers.length).toBeGreaterThan(0);
  expect(transfers.every(size => size === 0)).toBe(true);
});

test('hashed fonts are cached for a year', async ({
  page,
  request,
  baseURL
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/faq/');
  await page.evaluate(() => document.fonts.ready);
  const font = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .map(({ name }) => name)
      .find(name => {
        const path = new URL(name).pathname;
        return /^\/_astro\/(?:[^/]+\/)*(?:[a-f0-9]{8,}|[^/]+\.[\w-]+)\.woff2$/.test(
          path
        );
      })
  );
  expect(font).toBeTruthy();
  const resource = new URL(font!);
  const response = await previewGet(
    request,
    resource,
    new URL(baseURL!).origin
  );
  expect(response.status()).toBe(200);
  expect(response.headers()['cache-control']).toContain('max-age=31536000');
  expect(response.headers()['cache-control']).toContain('immutable');
});

for (const viewport of [
  { width: 1280, height: 900 },
  { width: 375, height: 812 }
]) {
  test(`a page stays still while fonts load at ${viewport.width} px`, async ({
    browser,
    baseURL
  }) => {
    for (const route of ['/', '/faq/', '/how-to-setup-freecodecamp-locally/']) {
      const context = await browser.newContext({ baseURL, viewport });
      const fonts = Promise.withResolvers<void>();
      try {
        const page = await context.newPage();
        let requestedFont = false;
        await page.route('**/_astro/**/*.woff2', async request => {
          requestedFont = true;
          await fonts.promise;
          await request.continue();
        });
        await page.addInitScript(() => {
          const state = window as unknown as {
            settleLayoutShift: () => Promise<number>;
          };
          let total = 0;
          const accumulate = (entries: PerformanceEntry[]) => {
            for (const entry of entries) {
              const shift = entry as PerformanceEntry & {
                hadRecentInput: boolean;
                value: number;
              };
              if (!shift.hadRecentInput) total += shift.value;
            }
          };
          const observer = new PerformanceObserver(list =>
            accumulate(list.getEntries())
          );
          observer.observe({ type: 'layout-shift', buffered: true });
          state.settleLayoutShift = async () => {
            await document.fonts.ready;
            await new Promise(resolve =>
              requestAnimationFrame(() => requestAnimationFrame(resolve))
            );
            accumulate(observer.takeRecords());
            observer.disconnect();
            return total;
          };
        });
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('main h1')).toBeVisible();
        await page.evaluate(
          () =>
            new Promise(resolve =>
              requestAnimationFrame(() => requestAnimationFrame(resolve))
            )
        );
        expect(requestedFont, route).toBe(true);
        fonts.resolve();
        await page.waitForLoadState('load');
        const total = await page.evaluate(() =>
          (
            window as unknown as { settleLayoutShift(): Promise<number> }
          ).settleLayoutShift()
        );
        expect(total, route).toBeLessThanOrEqual(0.05);
      } finally {
        fonts.resolve();
        await context.close();
      }
    }
  });
}
