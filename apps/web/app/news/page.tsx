import type { Metadata } from 'next';
import { NewsCollection } from '../../components/PublicCollections';
import {
  NEWS_DESCRIPTION,
  buildNewsCollectionJsonLd,
  buildPageMetadata,
  serializeJsonLd,
} from '../../lib/metadata';
import { getPublishedNews } from '../../lib/public-data';

export const metadata: Metadata = buildPageMetadata({
  title: 'Berita',
  description: NEWS_DESCRIPTION,
  path: '/news/',
});

export default async function NewsPage() {
  const { ok, items } = await getPublishedNews();
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildNewsCollectionJsonLd(items)) }}
      />
      <NewsCollection initialData={ok ? items : undefined} />
    </>
  );
}
