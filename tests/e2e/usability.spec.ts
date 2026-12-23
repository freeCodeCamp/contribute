import { expect, test } from '@playwright/test';

test('a docs page keeps the agreed type sizes', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/how-to-setup-freecodecamp-locally/');
  const sizes = await page.evaluate(() => {
    const size = (selector: string) => {
      const element = document.querySelector(selector);
      return element ? getComputedStyle(element).fontSize : null;
    };
    return {
      h1: size('h1'),
      h2: size('.docs-content h2'),
      h3: size('.docs-content h3'),
      body: size('.docs-content > p'),
      item: size('.docs-content li'),
      cell: size('.docs-content td'),
      aside: size('[data-slot="aside-content"]'),
      inlineCode: size('.docs-content > p code'),
      block: size('pre.astro-code'),
      sidebarGroup: size(
        '[data-nb-sidebar] .top-level > li > details > summary'
      ),
      sidebarLink: size('[data-nb-sidebar] li > a'),
      breadcrumb: size('nav[aria-label*="breadcrumb" i] a'),
      toc: size('[data-nb-toc] a')
    };
  });
  expect(sizes).toEqual({
    h1: '42px',
    h2: '35px',
    h3: '29px',
    body: '18px',
    item: '18px',
    cell: '18px',
    aside: '18px',
    inlineCode: '16px',
    block: '14px',
    sidebarGroup: '16px',
    sidebarLink: '16px',
    breadcrumb: '16px',
    toc: '16px'
  });
});

test('content inside a tab keeps the page rhythm', async ({ page }) => {
  await page.goto('/how-to-setup-freecodecamp-locally/');
  const gap = await page
    .locator('[data-nb-tabs-content] .nb-table-scroll')
    .first()
    .evaluate(element => getComputedStyle(element).marginTop);
  expect(gap).toBe('24px');
});

test('a card title is bold at the body size', async ({ page }) => {
  await page.goto('/');
  const title = page.locator('[data-slot="card-title"]').first();
  await expect(title).toHaveCSS('font-size', '18px');
  await expect(title).toHaveCSS('font-weight', '700');
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`each aside type has its own tint and border (${colorScheme})`, async ({
    page
  }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto('/how-to-setup-freecodecamp-locally/');
    const looks = await page.evaluate(() =>
      ['note', 'tip', 'caution', 'danger'].map(type => {
        const style = getComputedStyle(
          document.querySelector(
            `[data-slot="aside"][data-type="${type}"]`
          ) as Element
        );
        return {
          fill: style.backgroundColor,
          edge: style.borderTopColor,
          width: style.borderTopWidth
        };
      })
    );
    expect(new Set(looks.map(({ fill }) => fill)).size).toBe(4);
    expect(new Set(looks.map(({ edge }) => edge)).size).toBe(4);
    expect(new Set(looks.map(({ width }) => width))).toEqual(new Set(['1px']));
  });
}

for (const route of [
  '/how-to-setup-freecodecamp-locally/',
  '/how-to-work-on-the-docs-site/'
]) {
  test(`${route} has no card around a table or list`, async ({ page }) => {
    await page.goto(route);
    await expect(
      page.locator('[data-slot="card"]:has(table, ul, ol)')
    ).toHaveCount(0);
  });
}

test('a long command in a table cell wraps between words', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/how-to-setup-freecodecamp-locally/');
  const code = page
    .locator('.docs-content td code')
    .filter({ hasText: 'FCC_SUPERBLOCK=' });
  await expect(code).toHaveCSS('overflow-wrap', 'normal');
  const lines = await code.evaluate(element => element.getClientRects().length);
  expect(lines).toBeGreaterThan(1);
});

test('inline code has a tint and no border', async ({ page }) => {
  await page.goto('/how-to-work-on-coding-challenges/');
  const code = page
    .locator('.docs-content p code:not([class])')
    .filter({ hasNot: page.locator('xpath=ancestor::a') })
    .first();
  await expect(code).toHaveCSS('border-top-width', '0px');
  await expect(code).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

for (const [viewport, least] of [
  [1280, 652],
  [1440, 720],
  [1920, 720]
] as const) {
  test(`the docs column is at least as wide as main at ${viewport} px`, async ({
    page
  }) => {
    await page.setViewportSize({ width: viewport, height: 900 });
    await page.goto('/how-to-setup-freecodecamp-locally/');
    const { width } = (await page.locator('.docs-content').boundingBox()) as {
      width: number;
    };
    expect(width).toBeGreaterThanOrEqual(least);
  });
}

test('a landing card is at least as wide as main at 1280 px', async ({
  page
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const { width } = (await page
    .locator('[data-slot="card"]')
    .first()
    .boundingBox()) as { width: number };
  expect(width).toBeGreaterThanOrEqual(528);
});

test('the landing title stays on one line at 1280 px', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const lines = await page.locator('h1').evaluate(element => {
    const { lineHeight } = getComputedStyle(element);
    return element.getBoundingClientRect().height / parseFloat(lineHeight);
  });
  expect(Math.round(lines)).toBe(1);
});

test('the landing title keeps its display size', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const size = await page
    .locator('h1')
    .evaluate(element => getComputedStyle(element).fontSize);
  expect(size).toBe('64px');
});

test('a code block shows its copy button and no language label', async ({
  page
}) => {
  await page.goto('/how-to-setup-freecodecamp-locally/');
  const figure = page.locator('.nb-code-figure:not(.nb-code-figure-titled)');
  const label = await figure
    .first()
    .evaluate(element => getComputedStyle(element, '::before').content);
  expect(label).toBe('none');
  await expect(figure.first().locator('button.nb-code-copy')).toHaveCSS(
    'opacity',
    '1'
  );
});

for (const [colorScheme, surface, theme, ink] of [
  ['light', 'rgb(255, 255, 255)', 'github-light-default', '#1f2328'],
  ['dark', 'rgb(27, 27, 50)', 'catppuccin-mocha', '#cdd6f4']
] as const) {
  test(`code sits on the card surface in ${theme} (${colorScheme})`, async ({
    page
  }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto('/how-to-work-on-coding-challenges/');
    const figure = page.locator('.nb-code-figure').first();
    await expect(figure).toHaveCSS('background-color', surface);
    const themeInk = await figure
      .locator('pre')
      .evaluate(
        (element, mode) =>
          getComputedStyle(element).getPropertyValue(`--shiki-${mode}`),
        colorScheme
      );
    expect(themeInk.toLowerCase()).toBe(ink);
  });
}

test('the sidebar starts under the header', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/faq/');
  const gap = await page.evaluate(() => {
    const header = document.querySelector('header') as Element;
    const rail = document
      .querySelector('[data-nb-sidebar]')
      ?.closest('.sticky');
    return (
      (rail as Element).getBoundingClientRect().top -
      header.getBoundingClientRect().bottom
    );
  });
  expect(gap).toBeLessThanOrEqual(0);
});

test('surfaces have square corners', async ({ page }) => {
  await page.goto('/how-to-setup-freecodecamp-locally/');
  const radii = await page.evaluate(() =>
    [
      '[data-slot="aside"]',
      '.nb-code-figure',
      '.docs-content table',
      '[data-nb-sidebar] li > a',
      'header button'
    ].map(selector => {
      const element = document.querySelector(selector) as Element;
      return getComputedStyle(element).borderTopLeftRadius;
    })
  );
  expect(new Set(radii)).toEqual(new Set(['0px']));
});

for (const width of [375, 1280]) {
  test(`a heading link lands just under the sticky bars at ${width} px`, async ({
    page
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/how-to-work-on-the-docs-site/');
    const id = await page
      .locator('.docs-content h2[id]')
      .nth(2)
      .getAttribute('id');
    await page.goto(`/how-to-work-on-the-docs-site/#${id}`);
    const gap = await page.evaluate(target => {
      const heading = document.getElementById(target)!;
      const barBottom = Math.max(
        ...[...document.querySelectorAll<HTMLElement>('body *')]
          .filter(bar => {
            const { position } = getComputedStyle(bar);
            const edge = bar.getBoundingClientRect();
            return (
              (position === 'sticky' || position === 'fixed') &&
              bar.checkVisibility() &&
              edge.top < window.innerHeight * 0.3 &&
              edge.height < window.innerHeight * 0.4
            );
          })
          .map(bar => bar.getBoundingClientRect().bottom)
      );
      return heading.getBoundingClientRect().top - barBottom;
    }, id!);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(48);
  });
}

test('a pressed button darkens while held', async ({ page }) => {
  await page.goto('/faq/');
  const button = page.locator('[data-nb-theme-toggle]:visible').first();
  await expect(button).toHaveCSS('background-image', 'none');
  const box = await button.boundingBox();
  if (!box) throw new Error('no theme toggle');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(button).toHaveCSS('background-image', /linear-gradient/);
  await page.mouse.move(0, 0);
  await page.mouse.up();
});

test('a pressed tab and a pressed dark-mode button', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/how-to-setup-freecodecamp-locally/');
  const tab = page.getByRole('tab', { name: 'Dev Container', exact: true });
  await tab.focus();
  await page.keyboard.down('Space');
  await expect(tab).toHaveCSS('background-image', 'none');
  await page.keyboard.up('Space');
  const button = page.locator('[data-nb-theme-toggle]:visible').first();
  await button.focus();
  await page.keyboard.down('Space');
  await expect(button).toHaveCSS(
    'background-image',
    /rgba\(133, 133, 145, 0\.35\)/
  );
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.up('Space');
});

test('a link in page text drops its underline for a fill on hover', async ({
  page
}) => {
  await page.goto('/faq/');
  const link = page.locator('.docs-content a:not([class])').first();
  await expect(link).toHaveCSS('text-decoration-line', 'underline');
  await link.hover();
  await expect(link).toHaveCSS('text-decoration-line', 'none');
  await expect(link).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

test('a tab keeps its width when it becomes bold', async ({ page }) => {
  await page.goto('/how-to-setup-freecodecamp-locally/');
  const tab = page.getByRole('tab', { name: 'Dev Container', exact: true });
  const before = (await tab.boundingBox())?.width;
  await tab.click();
  await expect(tab).toHaveCSS('font-weight', '700');
  expect((await tab.boundingBox())?.width).toBe(before);
});
