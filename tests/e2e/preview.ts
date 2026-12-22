import { test, type APIRequestContext } from '@playwright/test';
import { publicOrigin } from './doc-inventory';

// Production-origin references belong to this site, but the audit must request
// them only from the configured preview. A redirect, unlike an authored link,
// is an HTTP instruction and must stay on the actual preview origin.
export function previewReference(
  href: string,
  base: URL,
  previewOrigin: string
) {
  const target = new URL(href, base);
  if (target.protocol !== 'http:' && target.protocol !== 'https:')
    return undefined;
  if (target.origin === previewOrigin) return target;
  if (target.origin !== publicOrigin) return undefined;
  const local = new URL(previewOrigin);
  local.pathname = target.pathname;
  local.search = target.search;
  local.hash = target.hash;
  return local;
}

export function previewRedirect(location: string, from: URL, origin: string) {
  const target = new URL(location, from);
  if (target.origin !== origin || target.protocol !== from.protocol) {
    throw new Error(`Off-origin redirect: ${from.href} → ${target.href}`);
  }
  return target;
}

export function previewGet(
  request: APIRequestContext,
  url: URL,
  origin: string
) {
  if (url.origin !== origin || !/^https?:$/.test(url.protocol)) {
    throw new Error(`Off-origin request: ${url.href}`);
  }
  return request.get(url.href, { maxRedirects: 0 });
}

// Chromium's smoke proxy already enforces the exact port. On the other
// engines, intercept canonical smoke requests so external hosts and redirects
// cannot escape the loopback preview.
export const smokeTest = test.extend({
  context: async ({ context, browserName, baseURL }, use) => {
    if (browserName !== 'chromium' && !process.env.E2E_BASE_URL && baseURL) {
      const preview = new URL(baseURL);
      if (['localhost', '127.0.0.1', '[::1]'].includes(preview.hostname)) {
        await context.route('**/*', async route => {
          const target = new URL(route.request().url());
          if (
            target.origin !== preview.origin ||
            target.protocol !== preview.protocol
          ) {
            await route.abort();
            return;
          }
          const response = await route.fetch({ maxRedirects: 0 });
          try {
            if (response.status() >= 300 && response.status() < 400) {
              await route.abort();
            } else {
              await route.fulfill({ response });
            }
          } finally {
            await response.dispose();
          }
        });

        try {
          await use(context);
        } finally {
          // Block new requests when interception is removed, then let any
          // in-flight handlers finish while their context is still alive.
          await context.setOffline(true);
          await context.unrouteAll({ behavior: 'wait' });
        }
        return;
      }
    }
    await use(context);
  }
});
