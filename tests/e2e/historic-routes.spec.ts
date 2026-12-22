import { expect, test } from '@playwright/test';
import { docRoutes } from './doc-inventory';
import { previewRedirect } from './preview';

const SLUGS = [
  'authors-analytics-manual',
  'basic-git-workflow',
  'codebase-best-practices',
  'courses-vscode-extension',
  'curriculum-file-structure',
  'curriculum-help',
  'faq',
  'getting-started',
  'how-to-add-playwright-tests',
  'how-to-catch-outgoing-emails-locally',
  'how-to-create-catalog-items',
  'how-to-enable-new-languages',
  'how-to-fix-merge-conflicts',
  'how-to-help-with-video-challenges',
  'how-to-open-a-pull-request',
  'how-to-setup-freecodecamp-locally',
  'how-to-setup-freecodecamp-mobile-app-locally',
  'how-to-setup-wsl',
  'how-to-work-on-coding-challenges',
  'how-to-work-on-labs',
  'how-to-work-on-language-curricula',
  'how-to-work-on-localized-client-webapp',
  'how-to-work-on-quizzes',
  'how-to-work-on-reviews',
  'how-to-work-on-the-component-library',
  'how-to-work-on-the-docs-site',
  'how-to-work-on-theory-lessons',
  'how-to-work-on-tutorials-that-use-coderoad',
  'how-to-work-on-workshops',
  'moderator-handbook',
  'moderator-onboarding-guide',
  'reply-templates',
  'security-hall-of-fame',
  'security',
  'troubleshooting-development-issues',
  'user-token-workflow',
  'writing-style-guide'
];

test('every old page keeps its URL', () => {
  expect(docRoutes).toEqual(
    expect.arrayContaining(SLUGS.map(slug => `/${slug}/`))
  );
  expect(docRoutes).toContain('/');
});

test('/intro redirects to /', async ({ request, baseURL }) => {
  const base = new URL(baseURL!);
  for (const path of ['/intro', '/intro/']) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(301);
    expect(
      previewRedirect(
        response.headers().location,
        new URL(path, base),
        base.origin
      ).href
    ).toBe(new URL('/', base).href);
  }
});

test('two old page URLs still redirect', async ({ request, baseURL }) => {
  const base = new URL(baseURL!);
  const redirects = {
    '/FAQ': '/faq/',
    '/FAQ/': '/faq/',
    '/how-to-work-on-the-docs-theme': '/how-to-work-on-the-docs-site/',
    '/how-to-work-on-the-docs-theme/': '/how-to-work-on-the-docs-site/'
  };
  for (const [path, target] of Object.entries(redirects)) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(302);
    expect(
      previewRedirect(
        response.headers().location,
        new URL(path, base),
        base.origin
      ).href
    ).toBe(new URL(target, base).href);
  }
});
