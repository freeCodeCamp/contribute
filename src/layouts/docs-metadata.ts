import {
  getVersionAlternates,
  getVersionStatus,
  withBase
} from '@cloudflare/nimbus-docs/runtime';
import type { DocsPageProps } from '@cloudflare/nimbus-docs/types';

type PageIdentity = Pick<DocsPageProps, 'collection' | 'entryId' | 'mode'>;

export async function getDocsMetadata({
  collection,
  entryId,
  mode
}: PageIdentity) {
  const base = import.meta.env.BASE_URL;
  const homeHref = withBase('/', base);
  const versionStatus = collection ? await getVersionStatus(collection) : null;
  let deprecationNotice: string | undefined;

  if (versionStatus?.isDeprecated && mode !== 'custom') {
    const alternates =
      collection && entryId
        ? await getVersionAlternates(collection, entryId)
        : null;
    const currentUrl = alternates?.canonical?.url
      ? withBase(alternates.canonical.url, base)
      : null;
    const latest = currentUrl
      ? `The latest version of this page is at <a href="${currentUrl}">${currentUrl}</a>.`
      : `See the <a href="${homeHref}">current docs</a> for up-to-date content.`;
    deprecationNotice = `This is the <strong>${versionStatus.version}</strong> version of the docs and is no longer maintained. ${latest}`;
  }

  return { versionStatus, homeHref, deprecationNotice };
}
