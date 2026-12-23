import { existsSync, globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import cloudflareConfig from '../../cloudflare.config';
import { assetsDirectory, docRoutes } from './doc-inventory';

const packagedWorker = join(assetsDirectory, '..');
const localPackage = { tag: '@local-package' };

test(
  'the deployment package preserves the Worker settings',
  localPackage,
  () => {
    const config: unknown = JSON.parse(
      readFileSync(join(packagedWorker, 'worker.config.json'), 'utf8')
    );
    expect(config).toEqual({
      ...cloudflareConfig.worker,
      env: { ASSETS: { type: 'assets' } }
    });
  }
);

test(
  'the deployment package keeps the Workers asset files',
  localPackage,
  () => {
    for (const file of ['_headers', '_redirects', '404.html', 'index.html']) {
      expect(existsSync(join(packagedWorker, 'assets', file)), file).toBe(true);
    }
  }
);

test(
  'packaged HTML, Markdown and MDX match the source inventory',
  localPackage,
  () => {
    const html = docRoutes.map(
      route => `${decodeURI(route).slice(1)}index.html`
    );
    expect(globSync('**/*.html', { cwd: assetsDirectory }).sort()).toEqual(
      [...html, '404.html'].sort()
    );
    for (const extension of ['md', 'mdx']) {
      const files = docRoutes.map(
        route => `${decodeURI(route).slice(1)}index.${extension}`
      );
      expect(
        globSync(`**/*.${extension}`, { cwd: assetsDirectory }).sort()
      ).toEqual(files.sort());
    }
  }
);

test('pages, sources, assets and the 404 page carry the hardening headers', async ({
  page,
  request
}) => {
  await page.goto('/');
  const css = await page
    .locator('link[rel="stylesheet"][href^="/_astro/"]')
    .first()
    .getAttribute('href');
  expect(css).toMatch(/^\/_astro\/[^?#]+\.css$/);
  const paths = ['/', '/faq/', '/faq/index.mdx', '/no-such-page/', css!];
  for (const path of paths) {
    const response = await request.head(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(path === '/no-such-page/' ? 404 : 200);
    const headers = response.headers();
    expect(headers['x-content-type-options'], path).toBe('nosniff');
    expect(headers['content-security-policy'], path).toBe(
      "frame-ancestors 'none'"
    );
    expect(
      headers['content-security-policy-report-only'],
      path
    ).toBeUndefined();
    expect(headers['referrer-policy'], path).toBe(
      'strict-origin-when-cross-origin'
    );
    expect(
      headers['permissions-policy']?.split(/\s*,\s*/).sort(),
      path
    ).toEqual(['camera=()', 'geolocation=()', 'microphone=()']);
    if (path === css) {
      expect(headers['cache-control']).toBe(
        'public, max-age=31536000, immutable'
      );
    }
  }
});
