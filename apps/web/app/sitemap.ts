import type { MetadataRoute } from 'next';
import manifest from '../../../data/routes.json';
import { buildSitemap } from '../lib/metadata';
import { getPublishedEvents, getPublishedNews } from '../lib/public-data';

export const dynamic = 'force-static';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [newsResult, eventsResult] = await Promise.all([getPublishedNews(), getPublishedEvents()]);
  const newsBySlug = new Map(newsResult.items.map(item => [item.slug, item]));
  const eventsById = new Map(eventsResult.items.map(item => [item.id, item]));

  return buildSitemap({
    news: manifest.news.map(({ slug }) => {
      const item = newsBySlug.get(slug);
      return item ? { slug, updatedAt: item.updatedAt, createdAt: item.createdAt } : { slug };
    }),
    events: manifest.events.map(({ id }) => {
      const item = eventsById.get(id);
      return item ? { id, updatedAt: item.updatedAt, createdAt: item.createdAt } : { id };
    }),
  });
}
