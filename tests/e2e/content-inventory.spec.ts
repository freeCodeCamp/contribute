import { execFileSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  assetsDirectory,
  discoverableRoutes,
  projectDirectory,
  publishedDocs,
  publicOrigin
} from './doc-inventory';
import { previewGet } from './preview';

const packaged = (file: string) =>
  readFileSync(join(assetsDirectory, file), 'utf8');
const markdownUrls = discoverableRoutes
  .map(route => `${publicOrigin}${route}index.md`)
  .sort();

function sitemap(page: Page, text: string) {
  return page.evaluate(xml => {
    const parsed = new DOMParser().parseFromString(xml, 'application/xml');
    return {
      root: parsed.documentElement.localName,
      entries: Array.from(parsed.documentElement.children, entry => ({
        loc: entry.querySelector('loc')?.textContent,
        date: entry.querySelector('lastmod')?.textContent
      }))
    };
  }, text);
}

function metadata(page: Page, text: string) {
  return page.evaluate(html => {
    const template = document.createElement('template');
    template.innerHTML = html;
    const tree = template.content;
    const values = (selector: string, attribute: string) =>
      Array.from(tree.querySelectorAll(selector), node =>
        node.getAttribute(attribute)
      );
    return {
      title: tree.querySelector('title')?.textContent?.trim(),
      canonical: values('link[rel="canonical"]', 'href'),
      markdown: values('link[rel="alternate"][type="text/markdown"]', 'href'),
      robots: values('meta[name="robots"]', 'content')
        .join(',')
        .split(/\s*,\s*/),
      images: values('meta[property="og:image"]', 'content'),
      imageWidth: values('meta[property="og:image:width"]', 'content'),
      imageHeight: values('meta[property="og:image:height"]', 'content'),
      lastUpdated: values('main time[datetime]', 'datetime'),
      searchBody: Boolean(
        tree.querySelector(
          'main[data-pagefind-body], main [data-pagefind-body]'
        )
      )
    };
  }, text);
}

test('every agent route answers with its content type', async ({ request }) => {
  const routes = {
    '/llms.txt': 'text/plain',
    '/llms-full.txt': 'text/plain',
    '/robots.txt': 'text/plain',
    '/.well-known/ard.json': 'application/json',
    '/.well-known/ai-catalog.json': 'application/json',
    '/sitemap-index.xml': 'application/xml',
    '/og.png': 'image/png'
  };
  for (const [path, type] of Object.entries(routes)) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(200);
    expect(response.headers()['content-type'], path).toContain(type);
  }
});

test('Markdown and MDX sources are served but never indexed', async ({
  request
}) => {
  for (const { route } of publishedDocs) {
    for (const [extension, type] of [
      ['md', 'text/markdown'],
      ['mdx', 'text/mdx']
    ]) {
      const path = `${route}index.${extension}`;
      const response = await request.head(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(200);
      expect(response.headers()['content-type'], path).toContain(type);
      expect(response.headers()['x-robots-tag'], path).toBe('noindex');
    }
  }
});

test('robots.txt states the content signals', async ({ request }) => {
  const response = await request.get('/robots.txt', { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(await response.text()).toContain(
    'Content-Signal: ai-train=yes, search=yes, ai-input=yes'
  );
});

test('the 404 response is not indexable or searchable', async ({
  page,
  request
}) => {
  const response = await request.get('/no-such-page/', { maxRedirects: 0 });
  expect(response.status()).toBe(404);
  const info = await metadata(page, await response.text());
  expect(info.robots).toContain('noindex');
  expect(info.markdown).toEqual([]);
  expect(info.searchBody).toBe(false);
});

test('all sitemap shards match discoverable source pages and their dates', async ({
  page
}) => {
  const index = await sitemap(page, packaged('sitemap-index.xml'));
  expect(index.root).toBe('sitemapindex');
  const shards = index.entries.map(({ loc }) => {
    expect(loc).toMatch(
      /^https:\/\/contribute\.freecodecamp\.org\/sitemap-\d+\.xml$/
    );
    return new URL(loc!).pathname.slice(1);
  });
  expect(shards.length).toBeGreaterThan(0);
  expect(shards.sort()).toEqual(
    globSync('sitemap-[0-9]*.xml', { cwd: assetsDirectory }).sort()
  );
  const entries = [];
  for (const file of shards) {
    const shard = await sitemap(page, packaged(file));
    expect(shard.root, file).toBe('urlset');
    entries.push(...shard.entries);
  }
  expect(
    entries.map(({ loc }) => loc ?? '').sort((a, b) => a.localeCompare(b))
  ).toEqual(
    discoverableRoutes
      .map(route => `${publicOrigin}${route}`)
      .sort((a, b) => a.localeCompare(b))
  );
  const dates = new Map(entries.map(({ loc, date }) => [loc, date]));
  for (const doc of publishedDocs) {
    const sourceDate =
      doc.lastUpdated ??
      execFileSync('git', ['log', '-1', '--format=%aI', '--', doc.file], {
        cwd: projectDirectory,
        encoding: 'utf8'
      }).trim();
    expect(sourceDate, doc.file).not.toBe('');
    const expected = new Date(sourceDate).toISOString();
    if (!doc.noindex)
      expect(dates.get(`${publicOrigin}${doc.route}`), doc.file).toBe(expected);
    if (doc.route !== '/') {
      const info = await metadata(
        page,
        packaged(`${decodeURI(doc.route).slice(1)}index.html`)
      );
      expect(info.lastUpdated, doc.file).toContain(expected);
    }
  }
});

test('a docs page shows when it last changed', async ({ page }) => {
  await page.goto('/faq/');
  await expect(page.locator('main time[datetime]').first()).toBeVisible();
});

test('llms indexes list every discoverable document and only those documents', async ({
  request
}) => {
  const index = await request.get('/llms.txt', { maxRedirects: 0 });
  expect(index.status()).toBe(200);
  const links = [
    ...(await index.text()).matchAll(/\[[^\]\r\n]*\]\(([^\s)]+)\)/g)
  ].map(([, target]) => target);
  expect(links.sort()).toEqual(markdownUrls);

  const aggregate = await request.get('/llms-full.txt', { maxRedirects: 0 });
  expect(aggregate.status()).toBe(200);
  const citations = [
    ...(await aggregate.text()).matchAll(/^Source: (\S+) · Markdown: (\S+)$/gm)
  ];
  expect(citations.map(([, source]) => source).sort()).toEqual(
    discoverableRoutes.map(route => `${publicOrigin}${route}`).sort()
  );
  expect(citations.map(([, , target]) => target).sort()).toEqual(markdownUrls);
});

test('every page has its own title, canonical URL and social card', async ({
  page,
  request,
  baseURL
}) => {
  const origin = new URL(baseURL!).origin;
  const titles: string[] = [];
  const images: string[] = [];
  for (const { route, noindex } of publishedDocs) {
    const response = await request.get(route, { maxRedirects: 0 });
    expect(response.status(), route).toBe(200);
    const info = await metadata(page, await response.text());
    expect(info.title, route).toBeTruthy();
    titles.push(info.title ?? '');
    expect(info.canonical, route).toEqual([`${publicOrigin}${route}`]);
    expect(info.markdown, route).toEqual([`${publicOrigin}${route}index.md`]);
    expect(info.robots.includes('noindex'), route).toBe(noindex);
    if (!noindex && !process.env.E2E_BASE_URL) {
      expect(response.headers()['x-robots-tag'], route).toBeUndefined();
    }
    expect(info.images, route).toHaveLength(1);
    const image = new URL(info.images[0]!);
    expect(image.origin, route).toBe(publicOrigin);
    expect(info.imageWidth, route).toEqual(['1200']);
    expect(info.imageHeight, route).toEqual(['630']);
    images.push(image.href);
    const localImage = new URL(origin);
    localImage.pathname = image.pathname;
    localImage.search = image.search;
    const responseImage = await previewGet(request, localImage, origin);
    expect(responseImage.status(), route).toBe(200);
    expect(responseImage.headers()['content-type'], route).toContain(
      'image/png'
    );
    const png = await responseImage.body();
    expect(png.subarray(0, 8).toString('hex'), route).toBe('89504e470d0a1a0a');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)], route).toEqual([
      1200, 630
    ]);
  }
  expect(new Set(titles).size).toBe(publishedDocs.length);
  expect(new Set(images).size).toBe(publishedDocs.length);
});

test('a Markdown page starts with its title', async ({ request }) => {
  const response = await request.get('/faq/index.md', { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(await response.text()).toMatch(
    /^---\r?\ntitle: "Frequently Asked Questions"/
  );
});

test('representative Unicode survives HTML, Markdown, MDX and full discovery', async ({
  page,
  request
}) => {
  const full = await request.get('/llms-full.txt', { maxRedirects: 0 });
  expect(full.status()).toBe(200);
  const aggregate = await full.text();
  for (const [route, phrase] of [
    ['/writing-style-guide/', '¿Cuántos años tienes?'],
    ['/how-to-work-on-language-curricula/', '我叫王华 (wǒ jiào wáng huá)。']
  ]) {
    await page.goto(route);
    await expect(
      page.locator('main').getByText(phrase, { exact: true }).first()
    ).toBeVisible();
    const title = await page.locator('main h1').innerText();
    const markdown = await request.get(`${route}index.md`, { maxRedirects: 0 });
    const mdx = await request.get(`${route}index.mdx`, { maxRedirects: 0 });
    expect(markdown.status(), route).toBe(200);
    expect(mdx.status(), route).toBe(200);
    const body = await markdown.text();
    expect(body.split(/\r?\n/), route).toContain(`# ${title}`);
    expect(body, route).toContain(phrase);
    expect(await mdx.text(), route).toContain(phrase);
    expect(aggregate, route).toContain(phrase);
  }
});

test('Pagefind indexes the active source inventory', async ({
  page,
  request
}) => {
  const loader = await request.get('/pagefind/pagefind.js', {
    maxRedirects: 0
  });
  expect(loader.status()).toBe(200);
  expect(loader.headers()['content-type']).toMatch(/javascript/);
  const manifest = await request.get('/pagefind/pagefind-entry.json', {
    maxRedirects: 0
  });
  expect(manifest.status()).toBe(200);
  const index = (await manifest.json()) as {
    languages: { en: { page_count: number } };
  };
  const expected = publishedDocs.filter(
    doc =>
      doc.searchable === 'true' || (doc.searchable !== 'false' && !doc.noindex)
  );
  expect(expected.length).toBeGreaterThan(0);
  expect.soft(index.languages.en.page_count).toBe(expected.length);
  for (const doc of publishedDocs) {
    const info = await metadata(
      page,
      packaged(`${decodeURI(doc.route).slice(1)}index.html`)
    );
    expect.soft(info.searchBody, doc.route).toBe(expected.includes(doc));
  }
});
