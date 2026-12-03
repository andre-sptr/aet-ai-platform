import type { Metadata } from 'next';
import manifest from '../../../../../data/routes.json';
import PublicDetail from '../../../components/PublicDetail';
import {
  buildEventDetailMetadata,
  buildEventJsonLd,
  serializeJsonLd,
} from '../../../lib/metadata';
import { getPublishedEventById } from '../../../lib/public-data';

export const dynamicParams = false;
export function generateStaticParams() {
  return manifest.events.map(item => ({ id: item.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const { item } = await getPublishedEventById(id);
  return buildEventDetailMetadata(id, item);
}

export default async function EventDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { item } = await getPublishedEventById(id);
  return (
    <>
      {item && item.published && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildEventJsonLd(id, item)) }}
        />
      )}
      <PublicDetail kind="events" routeKey={id} initialRecord={item} />
    </>
  );
}
