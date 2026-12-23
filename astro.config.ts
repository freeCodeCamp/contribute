import { access } from 'node:fs/promises';
import { basename, isAbsolute } from 'node:path';
import { defineConfig, fontProviders } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import cloudflare from '@astrojs/cloudflare';
import nimbus, {
  defineConfig as defineNimbusConfig
} from '@cloudflare/nimbus-docs';
import { screenshotMedia } from './src/lib/screenshot-media';
import { keyboardTableScroll } from './src/lib/table-scroll';

const fontFaces = [
  { weight: 400, style: 'normal', hack: 'Regular' },
  { weight: 400, style: 'italic', hack: 'Italic' },
  { weight: 700, style: 'normal', hack: 'Bold' },
  { weight: 700, style: 'italic', hack: 'BoldItalic' }
] as const;

const hackVariants = fontFaces.map(({ weight, style, hack }) => ({
  src: [`./src/assets/fonts/hack-zeroslash/Hack-ZeroSlash-${hack}.woff2`] as [
    string
  ],
  weight,
  style
}));

const latoSubsets: [string, string] = ['latin', 'latin-ext'];
let latoResolved = false;

const npmFonts = fontProviders.npm({
  remote: false,
  exists: path =>
    access(path).then(
      () => true,
      () => false
    )
});

const latoProvider: typeof npmFonts = {
  ...npmFonts,
  async resolveFont(options) {
    const result = await npmFonts.resolveFont(options);
    // The npm provider does not assign subset metadata. Astro uses it to
    // select preloads and to compute the matching fallback font metrics.
    const missing = new Map<string, string>(
      fontFaces.flatMap(({ weight, style }) =>
        latoSubsets.map(
          subset => [`lato-${subset}-${weight}-${style}.woff2`, subset] as const
        )
      )
    );
    const fonts = [];
    for (const font of result?.fonts ?? []) {
      for (const source of font.src) {
        if (!('url' in source) || !isAbsolute(source.url)) continue;
        const file = basename(source.url);
        const subset = missing.get(file);
        if (!subset) continue;
        missing.delete(file);
        fonts.push({ ...font, src: [source], meta: { ...font.meta, subset } });
        break;
      }
    }
    if (missing.size > 0) {
      throw new Error(
        `Missing Lato files in the installed Fontsource package: ${[
          ...missing.keys()
        ].join(', ')}`
      );
    }
    latoResolved = true;
    return { fonts };
  }
};

export const nimbusConfig = defineNimbusConfig({
  site: 'https://contribute.freecodecamp.org',
  title: 'Contribute | freeCodeCamp.org',
  description: 'Contribute to freeCodeCamp.org',
  locale: 'en',
  github: null,
  editPattern: 'https://github.com/freeCodeCamp/contribute/edit/main/{path}',
  sidebar: {
    items: [
      {
        label: 'Introduction',
        items: ['getting-started', 'faq', 'security']
      },
      {
        label: 'Code Contributions',
        items: [
          'how-to-setup-freecodecamp-locally',
          'codebase-best-practices',
          'basic-git-workflow',
          'how-to-work-on-coding-challenges',
          'how-to-work-on-quizzes',
          'how-to-work-on-reviews',
          'how-to-work-on-theory-lessons',
          'how-to-work-on-labs',
          'how-to-work-on-the-component-library',
          'how-to-work-on-workshops',
          'how-to-setup-freecodecamp-mobile-app-locally',
          'how-to-work-on-localized-client-webapp',
          'how-to-work-on-language-curricula',
          'how-to-add-playwright-tests',
          'how-to-work-on-the-docs-site',
          'how-to-open-a-pull-request',
          'how-to-fix-merge-conflicts'
        ]
      },
      {
        label: 'Additional Guides',
        items: [
          'curriculum-file-structure',
          'curriculum-help',
          'user-token-workflow',
          'how-to-catch-outgoing-emails-locally',
          'how-to-setup-wsl',
          'how-to-work-on-tutorials-that-use-coderoad',
          'writing-style-guide',
          'troubleshooting-development-issues'
        ]
      },
      {
        label: 'Handbooks (Staff & Mods)',
        items: [
          'moderator-handbook',
          'reply-templates',
          'courses-vscode-extension',
          'how-to-enable-new-languages',
          'authors-analytics-manual',
          'how-to-create-catalog-items',
          'how-to-help-with-video-challenges'
        ]
      },
      {
        label: 'Our Community',
        items: [
          {
            link: 'https://github.com/freecodecamp/freecodecamp',
            label: 'GitHub'
          },
          {
            link: 'https://forum.freecodecamp.org/c/site-community',
            label: 'Discourse Forum'
          },
          {
            link: 'https://discord.gg/PRyKn3Vbay',
            label: 'Chat Server'
          }
        ]
      }
    ]
  },
  socialImageAlt: 'Contribute to freeCodeCamp'
});

export default defineConfig({
  output: 'static',
  adapter: cloudflare({
    prerenderEnvironment: 'node',
    imageService: 'compile'
  }),
  session: false,
  trailingSlash: 'always',
  markdown: {
    shikiConfig: {
      themes: { light: 'github-light-default', dark: 'catppuccin-mocha' },
      defaultColor: false
    }
  },
  fonts: [
    {
      name: 'Lato',
      cssVariable: '--font-lato',
      provider: latoProvider,
      options: { package: '@fontsource/lato' },
      weights: ['400', '700'],
      styles: ['normal', 'italic'],
      subsets: latoSubsets,
      formats: ['woff2'],
      fallbacks: ['sans-serif']
    },
    {
      name: 'Hack-ZeroSlash',
      cssVariable: '--font-hack-zeroslash',
      provider: fontProviders.local(),
      fallbacks: ['monospace'],
      options: {
        variants: hackVariants as [
          (typeof hackVariants)[number],
          ...typeof hackVariants
        ]
      }
    }
  ],
  vite: {
    plugins: [tailwindcss()]
  },
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'hover'
  },
  integrations: [
    {
      name: 'require-lato',
      hooks: {
        'astro:build:done': () => {
          // Astro can continue after font provider errors.
          if (!latoResolved) {
            throw new Error(
              'Lato did not resolve from the installed Fontsource package.'
            );
          }
        }
      }
    },
    nimbus(nimbusConfig, {
      rules: {
        'nimbus/frontmatter-shape': 'error',
        'nimbus/internal-link': [
          'error',
          {
            components: [
              { name: 'LinkCard', attr: 'href' },
              { name: 'LinkButton', attr: 'href' }
            ]
          }
        ]
      },
      markdown: {
        hastPlugins: [keyboardTableScroll(), screenshotMedia()],
        componentMap: {
          LinkButton: {
            revision: '1',
            render: ({ attrs, children }) =>
              `[${children.trim()}](${String(attrs.href)})`
          }
        }
      }
    })
  ]
});
