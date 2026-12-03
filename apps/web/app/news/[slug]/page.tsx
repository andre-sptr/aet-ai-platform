import type { Metadata } from 'next';
import manifest from '../../../../../data/routes.json';
import PublicDetail from '../../../components/PublicDetail';
import {
  buildNewsArticleJsonLd,
  buildNewsDetailMetadata,
  serializeJsonLd,
} from '../../../lib/metadata';
import { getPublishedNewsBySlug } from '../../../lib/public-data';

export const dynamicParams = false;
export function generateStaticParams() {
  return manifest.news.map(item => ({ slug: item.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { item } = await getPublishedNewsBySlug(slug);
  return buildNewsDetailMetadata(slug, item);
}

export default async function NewsDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { item } = await getPublishedNewsBySlug(slug);
  return (
    <>
      {item && item.published && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildNewsArticleJsonLd(slug, item)) }}
        />
      )}
      <PublicDetail kind="news" routeKey={slug} initialRecord={item} />
    </>
  );
}
