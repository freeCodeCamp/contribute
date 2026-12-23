import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { assetsDirectory, docRoutes, publicOrigin } from './doc-inventory';
import {
  previewGet,
  previewRedirect,
  previewReference,
  smokeTest
} from './preview';

type ParsedTargets = {
  links: { raw: string; image: boolean }[];
  anchors: string[];
  base?: string | null;
};

function parseTargets(page: Page, text: string): Promise<ParsedTargets> {
  return page.evaluate(html => {
    // Parse real HTML attributes (including entities) without executing
    // scripts, applying styles or loading external resources.
    const template = document.createElement('template');
    template.innerHTML = html;
    const tree = template.content;
    const links = Array.from(
      tree.querySelectorAll('a[href], img[src]'),
      node => ({
        raw: node.getAttribute(node.matches('img') ? 'src' : 'href')!,
        image: node.matches('img')
      })
    );
    const anchors = Array.from(
      tree.querySelectorAll('[id], a[name]'),
      node => node.getAttribute('id') ?? node.getAttribute('name')!
    );
    return {
      links,
      anchors,
      base: tree.querySelector('base[href]')?.getAttribute('href')
    };
  }, text);
}

const REDIRECT_STATUSES = [301, 302, 303, 307, 308];

test('internal-link resolution never leaves the preview origin', () => {
  const preview = 'http://127.0.0.1:8788';
  const source = new URL('/faq/', preview);
  expect(
    previewReference('../public-image.png?x=1#z', source, preview)?.href
  ).toBe(`${preview}/public-image.png?x=1#z`);
  expect(
    previewReference(`${publicOrigin}/faq/#heading`, source, preview)?.href
  ).toBe(`${preview}/faq/#heading`);
  expect(
    previewReference('https://example.invalid/faq/', source, preview)
  ).toBeUndefined();
  expect(
    previewReference('//example.invalid/faq/', source, preview)
  ).toBeUndefined();
  expect(previewRedirect('../security/', source, preview).href).toBe(
    `${preview}/security/`
  );
  expect(() =>
    previewRedirect('//example.invalid/faq/', source, preview)
  ).toThrow('Off-origin redirect');
  expect(() => previewRedirect(publicOrigin, source, preview)).toThrow(
    'Off-origin redirect'
  );
});

test('every internal link and fragment resolves', async ({
  page,
  request,
  baseURL
}) => {
  test.setTimeout(240_000);
  const origin = new URL(baseURL!).origin;
  const cache = new Map<
    string,
    {
      status: number;
      type: string;
      location?: string;
      parsed?: ParsedTargets;
    }
  >();

  const load = async (url: URL) => {
    const key = url.pathname + url.search;
    const cached = cache.get(key);
    if (cached) return cached;
    const response = await previewGet(request, url, origin);
    const headers = response.headers();
    const type = headers['content-type'] ?? '';
    const result = {
      status: response.status(),
      type,
      location: headers.location,
      parsed: /^(text\/html|image\/svg\+xml)\b/.test(type)
        ? await parseTargets(page, await response.text())
        : undefined
    };
    cache.set(key, result);
    await response.dispose();
    return result;
  };

  const check = async (url: URL, image: boolean) => {
    const visited = new Set<string>();
    for (let hop = 0; hop < 8; hop++) {
      if (visited.has(url.href)) return 'redirect loop';
      visited.add(url.href);
      const entry = await load(url);
      if (REDIRECT_STATUSES.includes(entry.status)) {
        if (!entry.location) return 'redirect has no Location';
        const next = previewRedirect(entry.location, url, origin);
        if (!entry.location.includes('#')) next.hash = url.hash;
        url = next;
        continue;
      }
      if (entry.status !== 200) return `HTTP ${entry.status}`;
      if (image && !entry.type.startsWith('image/'))
        return `expected image, got ${entry.type}`;
      if (!url.hash || !entry.parsed) return undefined;
      const fragment = decodeURIComponent(url.hash.slice(1).split(':~:')[0]);
      if (
        fragment &&
        fragment.toLowerCase() !== 'top' &&
        !entry.parsed.anchors.includes(fragment)
      ) {
        return `missing fragment ${fragment}`;
      }
      return undefined;
    }
    return 'too many redirects';
  };

  const broken = new Set<string>();
  const audited = new Map<string, string | undefined>();
  for (const route of docRoutes) {
    const source = new URL(route, origin);
    const entry = await load(source);
    expect(entry.status, route).toBe(200);
    expect(entry.type, route).toContain('text/html');
    const { links, base } = entry.parsed!;
    const resolutionBase = base ? new URL(base, source) : source;
    for (const { raw, image } of links) {
      try {
        const target = previewReference(raw, resolutionBase, origin);
        if (!target) continue;
        const key = `${image}:${target.href}`;
        if (!audited.has(key)) audited.set(key, await check(target, image));
        const problem = audited.get(key);
        if (problem) broken.add(`${route} → ${raw}: ${problem}`);
      } catch (error) {
        broken.add(`${route} → ${raw}: ${String(error)}`);
      }
    }
  }
  expect([...broken]).toEqual([]);
});

smokeTest(
  'a link to a heading inside a tab opens that tab',
  async ({ page }) => {
    test.setTimeout(120_000);
    const tabbedRoutes = docRoutes.filter(route => {
      const file = `${assetsDirectory}${decodeURI(route)}index.html`;
      return readFileSync(file, 'utf8').includes('role="tabpanel"');
    });
    expect(tabbedRoutes.length).toBeGreaterThan(0);
    for (const route of tabbedRoutes) {
      await page.goto(route);
      const ids = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            '[role="tabpanel"] h2[id], [role="tabpanel"] h3[id], [role="tabpanel"] h4[id]'
          )
        ].map(({ id }) => id)
      );
      for (const id of ids) {
        await page.goto('about:blank');
        await page.goto(`${route}#${id}`);
        await expect(
          page.locator(`[id="${id}"]`),
          `${route}#${id}`
        ).toBeVisible();
      }
    }
  }
);

smokeTest('a page with a malformed hash still loads', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', ({ message }) => errors.push(message));
  await page.goto('/how-to-setup-freecodecamp-locally/#%E0%A4%A');
  await page.waitForLoadState('networkidle');
  expect(errors).toEqual([]);
  await expect(page.locator('h1')).toBeVisible();
});
