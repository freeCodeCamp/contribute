import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const publicOrigin = 'https://contribute.freecodecamp.org';
export const projectDirectory = fileURLToPath(
  new URL('../../', import.meta.url)
);
export const assetsDirectory = join(
  projectDirectory,
  '.cloudflare/output/v1/workers/default/assets'
);

const sourceDirectory = join(projectDirectory, 'src/content/docs');

// These are the project's top-level scalar frontmatter fields. Do not read
// flags from nested sidebar settings, code examples, or generated artifacts.
const scalar = (frontmatter: string, key: string) =>
  new RegExp(`^${key}:[ \\t]*(?:"([^"]*)"|'([^']*)'|([^#\\r\\n]*))`, 'm')
    .exec(frontmatter)
    ?.slice(1)
    .find(value => value !== undefined)
    ?.trim();

export const docs = globSync('**/*.{md,mdx}', { cwd: sourceDirectory })
  .sort()
  .map(file => {
    const source = readFileSync(join(sourceDirectory, file), 'utf8');
    const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(
      source
    )?.[1];
    if (!frontmatter) throw new Error(`Missing doc frontmatter in ${file}`);
    const slug =
      scalar(frontmatter, 'slug') ??
      file.replace(/\.mdx?$/, '').replace(/(?:^|\/)index$/, '');
    const { origin, pathname } = new URL(
      slug ? `/${slug}/` : '/',
      publicOrigin
    );
    // Callers reuse pathname as a URL reference. Dot-segment normalization
    // can leave a leading "//", which would then select a different host.
    if (origin !== publicOrigin || pathname.startsWith('//')) {
      throw new Error(
        `Invalid document route from ${file}: ${JSON.stringify(slug)}`
      );
    }
    return {
      file: `src/content/docs/${file}`,
      route: pathname,
      draft: scalar(frontmatter, 'draft') === 'true',
      noindex: scalar(frontmatter, 'noindex') === 'true',
      searchable: scalar(frontmatter, 'searchable'),
      lastUpdated: scalar(frontmatter, 'lastUpdated')
    };
  });

export const publishedDocs = docs.filter(doc => !doc.draft);
export const docRoutes = publishedDocs.map(doc => doc.route);
export const discoverableRoutes = publishedDocs
  .filter(doc => !doc.noindex)
  .map(doc => doc.route);
