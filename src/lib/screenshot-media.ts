import type { HastPluginDefinition } from '@cloudflare/nimbus-docs/markdown';

const screenshots = new Map<
  string,
  { width: number; height: number; loading?: 'lazy' }
>([
  [
    '/images/google-analytics/search-by-language.png',
    { width: 3456, height: 1946 }
  ],
  [
    '/images/google-analytics/filter-by-author.png',
    { width: 3454, height: 1944, loading: 'lazy' }
  ],
  [
    '/images/github/compare-pull-request-prompt.png',
    { width: 2044, height: 412, loading: 'lazy' }
  ],
  [
    '/images/github/comparing-forks-for-pull-request.png',
    { width: 2006, height: 758, loading: 'lazy' }
  ]
]);

export const screenshotMedia = (): HastPluginDefinition => ({
  name: 'contribute:screenshot-media',
  element: {
    filter: ['img', 'a'],
    visit(node, ctx) {
      const { tagName, properties } = node;
      if (tagName === 'img' && typeof properties.src === 'string') {
        const screenshot = screenshots.get(properties.src);
        if (!screenshot) return;
        ctx.setProperty(node, 'width', screenshot.width);
        ctx.setProperty(node, 'height', screenshot.height);
        if (screenshot.loading)
          ctx.setProperty(node, 'loading', screenshot.loading);
      } else if (
        tagName === 'a' &&
        properties.href === '/images/github/how-to-untrack.gif'
      ) {
        // The GIF should transfer only when someone follows the link.
        ctx.setProperty(node, 'data-astro-prefetch', 'false');
      }
    }
  }
});
