import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { docRoutes } from './doc-inventory';

const WCAG_TAGS = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22a',
  'wcag22aa'
];

const openEverythingAndSettle = (page: Page) =>
  page.evaluate(() => {
    document.querySelectorAll('details').forEach(details => {
      details.open = true;
    });
    document.querySelectorAll('[role="tabpanel"]').forEach(panel => {
      panel.removeAttribute('hidden');
    });
    return Promise.allSettled(
      document
        .getAnimations()
        .filter(animation => animation instanceof CSSTransition)
        .map(animation => animation.finished)
    );
  });

const violationsOf = async (axe: AxeBuilder) =>
  (await axe.analyze()).violations.map(({ id, nodes }) => ({
    id,
    targets: nodes.slice(0, 3).map(({ target }) => target.join(' '))
  }));

for (const route of docRoutes) {
  test(`${route} passes the per-page checks`, async ({ page }) => {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto(route);
      await openEverythingAndSettle(page);
      expect
        .soft(
          await violationsOf(new AxeBuilder({ page }).withTags(WCAG_TAGS)),
          `meets WCAG A and AA in ${colorScheme}`
        )
        .toEqual([]);
      if (colorScheme === 'light') {
        expect
          .soft(
            await violationsOf(
              new AxeBuilder({ page }).withRules([
                'heading-order',
                'empty-table-header',
                'label-content-name-mismatch'
              ])
            ),
            'keeps its heading and table structure'
          )
          .toEqual([]);
      }
    }

    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(route);
    await openEverythingAndSettle(page);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect.soft(overflow, 'fits a 320 px screen').toBeLessThanOrEqual(0);
  });
}

test('focus shows the 3 px design ring on each kind of control', async ({
  page
}) => {
  await page.goto('/how-to-setup-freecodecamp-locally/');
  await page.keyboard.press('Tab');
  for (const selector of [
    'a[href="#main-content"], a[href^="#"]',
    'header button',
    '[data-nb-sidebar] li > a',
    '[role="tab"]',
    '.docs-content a',
    '.nb-code-figure pre'
  ]) {
    const target = page.locator(selector).first();
    await target.focus();
    await expect(target, selector).toBeFocused();
    const ring = await target.evaluate(element => {
      const { outlineColor, outlineStyle, outlineWidth } =
        getComputedStyle(element);
      return { outlineColor, outlineStyle, outlineWidth };
    });
    expect(ring, selector).toEqual({
      outlineColor: 'rgb(25, 142, 238)',
      outlineStyle: 'solid',
      outlineWidth: '3px'
    });
  }
});

test('the ring on a code block sits inside its clipped frame', async ({
  page
}) => {
  await page.goto('/how-to-setup-freecodecamp-locally/');
  await page.keyboard.press('Tab');
  const block = page.locator('.nb-code-figure pre').first();
  await block.focus();
  const offset = await block.evaluate(
    element => getComputedStyle(element).outlineOffset
  );
  expect(offset).toBe('-3px');
});

test('every early focus stop can be seen', async ({ page }) => {
  await page.goto('/faq/');
  for (let stop = 0; stop < 8; stop += 1) {
    await page.keyboard.press('Tab');
    const clipped = await page.evaluate(() => {
      const focused = document.activeElement;
      for (let node = focused; node; node = node.parentElement) {
        const { width, height } = node.getBoundingClientRect();
        const laidOut = getComputedStyle(node).display !== 'contents';
        if (laidOut && (width <= 1 || height <= 1)) return focused?.textContent;
      }
      return null;
    });
    expect(clipped).toBeNull();
  }
});

test('social links can be reached on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  await expect(
    page.locator('a[rel~="me"][aria-label^="GitHub"]:visible')
  ).toHaveCount(1);
  await page.goto('/faq/');
  await page
    .getByRole('button', { name: /menu|navigation/i })
    .first()
    .click();
  await expect(
    page.locator('a[rel~="me"][aria-label^="GitHub"]:visible')
  ).toHaveCount(1);
});

test('the sidebar navigation has a name', async ({ page }) => {
  await page.goto('/faq/');
  await expect(page.locator('[data-nb-sidebar-tree] nav')).toHaveAttribute(
    'aria-label',
    /.+/
  );
});

test('a wide table can be reached and scrolled by keyboard', async ({
  page
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/basic-git-workflow/');
  const region = page.locator('.nb-table-scroll').first();
  await expect(region).toHaveAttribute('aria-label', /.+/);
  await region.focus();
  await expect(region).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(() => region.evaluate(({ scrollLeft }) => scrollLeft))
    .toBeGreaterThan(0);
});

test('the mobile page menu shows focus in forced colours', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/how-to-setup-freecodecamp-locally/');
  const select = page.locator('[data-nb-mobile-toc] select');
  await select.focus();
  await expect(select).toHaveCSS('outline-style', 'solid');
  await expect(select).toHaveCSS('outline-width', '3px');
});

for (const [width, height] of [
  [375, 812],
  [1024, 768],
  [1440, 900]
]) {
  test(`Shift+Tab never hides focus under the sticky bars at ${width} px`, async ({
    page
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/how-to-setup-freecodecamp-locally/');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.locator('main a:visible').last().focus();
    const hidden: string[] = [];
    for (let stop = 0; stop < 40; stop++) {
      await page.keyboard.press('Shift+Tab');
      const covered = await page.evaluate(() => {
        const element = document.activeElement as HTMLElement | null;
        if (!element || element === document.body) return null;
        const box = element.getBoundingClientRect();
        const bars = [...document.querySelectorAll<HTMLElement>('body *')]
          .filter(bar => {
            const { position } = getComputedStyle(bar);
            if (position !== 'sticky' && position !== 'fixed') return false;
            if (bar.contains(element) || !bar.checkVisibility()) return false;
            const edge = bar.getBoundingClientRect();
            return (
              edge.top < window.innerHeight * 0.3 &&
              edge.height < window.innerHeight * 0.4 &&
              edge.left < box.right &&
              edge.right > box.left
            );
          })
          .map(bar => bar.getBoundingClientRect().bottom);
        const barBottom = Math.max(0, ...bars);
        return box.bottom <= barBottom && box.height > 0
          ? element.textContent?.trim().slice(0, 40) || element.tagName
          : null;
      });
      if (covered) hidden.push(covered);
    }
    expect(hidden).toEqual([]);
  });
}

test('search results hold no links inside an option', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/faq/');
  await page.keyboard.press('Control+k');
  await page.locator('[data-search-input]').first().fill('git');
  await expect(page.locator('[role="option"]').first()).toBeVisible();
  await expect(
    page.locator('[data-search-results] [role="option"] :is(a, button)')
  ).toHaveCount(0);
  const results = await new AxeBuilder({ page })
    .include('[data-search-dialog][open]')
    .withTags(WCAG_TAGS)
    .analyze();
  expect(results.violations.map(violation => violation.id)).toEqual([]);
});

test('the highlighted search result has an outline, not only a colour', async ({
  page
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/faq/');
  await page.keyboard.press('Control+k');
  const input = page.locator('[data-search-input]').first();
  await input.fill('git');
  await expect(page.locator('[role="option"]').first()).toBeVisible();
  await input.press('ArrowDown');
  const highlighted = page.locator('[role="option"][data-highlighted]');
  await expect(highlighted).toHaveCount(1);
  await expect(highlighted).toHaveCSS('outline-style', 'solid');
  await expect(highlighted).toHaveCSS('outline-width', '2px');
});

for (const route of [
  '/',
  '/getting-started/',
  '/how-to-work-on-localized-client-webapp/',
  '/how-to-setup-freecodecamp-locally/'
]) {
  test(`${route} exposes no unnamed image`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(route);
    await openEverythingAndSettle(page);
    const tree = await page.locator('body').ariaSnapshot();
    expect(tree).not.toMatch(/- img\s*$/m);
  });
}

test('an aside with its own title still says its type', async ({ page }) => {
  await page.goto('/how-to-setup-freecodecamp-locally/');
  await expect(
    page.getByRole('note', { name: 'Danger: Windows users: read this first' })
  ).toHaveCount(1);
  await expect(
    page.getByRole('note', { name: 'Caution: Versions matter' })
  ).toHaveCount(1);
});

test('a scrolling table is named by its column headers', async ({ page }) => {
  await page.goto('/how-to-work-on-the-docs-site/');
  const regions = page.locator('.nb-table-scroll[role="region"]');
  await expect(regions.first()).toBeVisible();
  for (const region of await regions.all()) {
    await expect(region).toHaveAttribute('aria-label', /^Table: \S/);
  }
});

test('jumping to a heading inside a closed tab opens that tab', async ({
  page
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/how-to-setup-freecodecamp-locally/');
  const slug = await page.evaluate(() => {
    const options = document.querySelectorAll<HTMLOptionElement>(
      '[data-nb-mobile-toc-select] option'
    );
    for (const option of options) {
      const heading = document.getElementById(option.value);
      if (heading?.closest('[role="tabpanel"]') && !heading.checkVisibility())
        return option.value;
    }
    return null;
  });
  if (!slug) throw new Error('no heading inside a closed tab');
  await page.locator('[data-nb-mobile-toc-select]').selectOption(slug);
  await expect(page.locator(`[id="${slug}"]`)).toBeInViewport();
});

test('the page outline is one named nav with nested lists', async ({
  page
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/getting-started/');
  await expect(
    page.getByRole('complementary', { name: 'On this page' })
  ).toHaveCount(0);
  const nav = page.getByRole('navigation', { name: 'On this page' });
  await expect(nav).toBeVisible();
  const nested = nav.getByRole('list').getByRole('list');
  await expect(nested.first()).toBeVisible();
  const linkCount = await nav.getByRole('link').count();
  const topLevel = await nav.locator(':scope > ul > li > a').count();
  expect(topLevel).toBeLessThan(linkCount);
});

test('links that open a new tab say so', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const route of ['/faq/', '/how-to-setup-freecodecamp-locally/']) {
    await page.goto(route);
    const links = page.locator('a[target="_blank"]:visible');
    await expect(links.first()).toBeVisible();
    for (const link of await links.all()) {
      await expect(link, route).toHaveAccessibleName(/opens in a new tab/);
      const visible = (await link.innerText()).trim().replace(/\s+/g, ' ');
      if (visible)
        await expect(link, route).toHaveAccessibleName(
          new RegExp(visible.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        );
    }
  }
});

test('cards keep a border in forced colours', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/getting-started/');
  for (const slot of ['link-card', 'card']) {
    const card = page.locator(`[data-slot="${slot}"]`).first();
    await expect(card).toBeVisible();
    await expect(card).toHaveCSS('border-top-style', 'solid');
    await expect(card).toHaveCSS('border-top-width', '1px');
  }
});
