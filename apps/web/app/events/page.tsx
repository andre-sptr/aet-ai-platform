import type { Metadata } from 'next';
import { EventsCollection } from '../../components/PublicCollections';
import {
  EVENTS_DESCRIPTION,
  buildEventsCollectionJsonLd,
  buildPageMetadata,
  serializeJsonLd,
} from '../../lib/metadata';
import { getPublishedEvents } from '../../lib/public-data';

export const metadata: Metadata = buildPageMetadata({
  title: 'Kegiatan',
  description: EVENTS_DESCRIPTION,
  path: '/events/',
});

export default async function EventsPage() {
  const { ok, items, fetchedAt } = await getPublishedEvents();
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildEventsCollectionJsonLd(items)) }}
      />
      <EventsCollection initialData={ok ? items : undefined} initialNow={fetchedAt} />
    </>
  );
}
