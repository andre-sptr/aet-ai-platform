import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { loadManifest } from '../../../scripts/route-manifest.js';
import {
  EVENTS_DESCRIPTION,
  NEWS_DESCRIPTION,
  SITE_DESCRIPTION,
  SITE_TITLE,
  buildEventDetailMetadata,
  buildEventJsonLd,
  buildEventsCollectionJsonLd,
  buildHomeJsonLd,
  buildNewsArticleJsonLd,
  buildNewsCollectionJsonLd,
  buildNewsDetailMetadata,
  buildPageMetadata,
  buildRobots,
  buildSitemap,
  buildTeamJsonLd,
  getSiteUrl,
  rootMetadata,
  serializeJsonLd,
  stripMarkdownToExcerpt,
} from '../lib/metadata.js';
import {
  fetchBuildCollection,
  getBuildApiBase,
  getPublicTeam,
  getPublishedEventById,
  getPublishedEvents,
  getPublishedNews,
  getPublishedNewsBySlug,
  resetBuildDataCache,
} from '../lib/public-data.js';
import { NewsSchema } from '@aet/contracts';

const sampleNews = {
  id: 'news-1',
  title: 'Peluncuran AET AI',
  slug: 'peluncuran-aet-ai',
  content: '# Judul\n\nIni adalah **artikel** dengan [tautan](https://aetpcr.site) dan `kode`.',
  summary: null,
  imageUrl: 'https://cdn.example.com/news.png',
  published: true,
  createdAt: '2026-10-26T00:00:00.000Z',
  updatedAt: '2026-11-01T12:00:00.000Z',
};

const sampleEvent = {
  id: 'evt-1',
  title: 'Workshop IoT AET',
  description: 'Belajar **dasar IoT** bersama mahasiswa Teknik Elektronika Telekomunikasi.',
  location: 'Auditorium PCR',
  startDate: '2026-12-15T02:00:00.000Z',
  endDate: '2026-12-15T05:00:00.000Z',
  imageUrl: 'https://cdn.example.com/event.jpg',
  published: true,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-10T08:00:00.000Z',
};

const sampleMember = {
  id: 'team-1',
  name: 'Andi Pratama',
  position: 'Ketua Himpunan',
  bio: 'Mahasiswa AET PCR.',
  photoUrl: 'https://cdn.example.com/team.webp',
  order: 0,
  socials: null,
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-02T00:00:00.000Z',
};

test('getSiteUrl defaults to apex https://aetpcr.site and validates URL schemes', () => {
  assert.equal(getSiteUrl(undefined), 'https://aetpcr.site');
  assert.equal(getSiteUrl(''), 'https://aetpcr.site');
  assert.equal(getSiteUrl('https://aetpcr.site/'), 'https://aetpcr.site');
  assert.equal(getSiteUrl('ftp://aetpcr.site'), 'https://aetpcr.site');
  assert.equal(getSiteUrl('not a url'), 'https://aetpcr.site');
  assert.equal(getSiteUrl('https://www.aetpcr.site/path'), 'https://www.aetpcr.site');
});

test('rootMetadata keeps page-specific OpenGraph and Twitter fields unset so subpages never inherit /', () => {
  assert.equal('openGraph' in rootMetadata, false);
  assert.equal('twitter' in rootMetadata, false);
});

test('buildPageMetadata matches canonical, og:url, and Twitter metadata per route', () => {
  const home = buildPageMetadata({
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    path: '/',
    absoluteTitle: true,
  });
  assert.equal(home.alternates?.canonical, 'https://aetpcr.site/');
  assert.equal(home.openGraph?.url, 'https://aetpcr.site/');
  assert.equal(home.openGraph?.title, SITE_TITLE);
  assert.equal(home.twitter?.title, SITE_TITLE);

  const news = buildPageMetadata({
    title: 'Berita',
    description: NEWS_DESCRIPTION,
    path: '/news/',
  });
  assert.equal(news.alternates?.canonical, 'https://aetpcr.site/news/');
  assert.equal(news.openGraph?.url, 'https://aetpcr.site/news/');
  assert.equal(news.openGraph?.title, 'Berita · AET AI');
  assert.equal(news.openGraph?.description, NEWS_DESCRIPTION);
  assert.equal(news.twitter?.title, 'Berita · AET AI');
  assert.equal(news.twitter?.description, NEWS_DESCRIPTION);

  const events = buildPageMetadata({
    title: 'Kegiatan',
    description: EVENTS_DESCRIPTION,
    path: '/events/',
  });
  assert.equal(events.alternates?.canonical, 'https://aetpcr.site/events/');
  assert.equal(events.openGraph?.url, 'https://aetpcr.site/events/');
  assert.equal(events.openGraph?.description, EVENTS_DESCRIPTION);
});

test('buildNewsDetailMetadata and buildEventDetailMetadata build unique article/event metadata and noindex missing records', () => {
  const newsMeta = buildNewsDetailMetadata(sampleNews.slug, sampleNews);
  assert.equal(newsMeta.title, 'Peluncuran AET AI');
  assert.equal(newsMeta.alternates?.canonical, 'https://aetpcr.site/news/peluncuran-aet-ai/');
  assert.equal(newsMeta.openGraph?.url, 'https://aetpcr.site/news/peluncuran-aet-ai/');
  assert.equal(newsMeta.openGraph?.title, 'Peluncuran AET AI · AET AI');
  assert.equal(newsMeta.description, 'Judul Ini adalah artikel dengan tautan dan kode.');
  assert.deepEqual(newsMeta.twitter?.images, ['https://cdn.example.com/news.png']);
  assert.equal((newsMeta.twitter as { card?: string } | undefined)?.card, 'summary_large_image');

  const eventMeta = buildEventDetailMetadata(sampleEvent.id, sampleEvent);
  assert.equal(eventMeta.title, 'Workshop IoT AET');
  assert.equal(eventMeta.alternates?.canonical, 'https://aetpcr.site/events/evt-1/');
  assert.equal(eventMeta.openGraph?.url, 'https://aetpcr.site/events/evt-1/');
  assert.ok(eventMeta.description?.includes('Auditorium PCR'));
  assert.ok(eventMeta.description?.includes('Belajar dasar IoT'));

  const missingNews = buildNewsDetailMetadata('missing-slug', null);
  assert.deepEqual(missingNews.robots, { index: false, follow: false });
  assert.notEqual(missingNews.title, 'Berita');

  const missingEvent = buildEventDetailMetadata('missing-id', { ...sampleEvent, published: false });
  assert.deepEqual(missingEvent.robots, { index: false, follow: false });
  assert.notEqual(missingEvent.title, 'Kegiatan');
});

test('stripMarkdownToExcerpt removes Markdown formatting and truncates cleanly', () => {
  const text = stripMarkdownToExcerpt('# Heading\n\n* Item **satu** dengan [link](https://example.com) dan `kode`.');
  assert.equal(text, 'Heading Item satu dengan link dan kode.');
});

test('buildRobots allows public pages, disallows login/admin, and links sitemap.xml', () => {
  const robots = buildRobots('https://aetpcr.site');
  assert.deepEqual(robots.rules, {
    userAgent: '*',
    allow: '/',
    disallow: ['/admin/', '/login/'],
  });
  assert.equal(robots.sitemap, 'https://aetpcr.site/sitemap.xml');
});

test('buildSitemap emits all static routes and CMS route manifest entries with trailing slashes and optional lastModified', async () => {
  const manifest = await loadManifest();
  const entries = buildSitemap(manifest, 'https://aetpcr.site');
  const urls = entries.map(entry => entry.url);

  assert.ok(urls.includes('https://aetpcr.site/'));
  assert.ok(urls.includes('https://aetpcr.site/news/'));
  assert.ok(urls.includes('https://aetpcr.site/events/'));
  assert.ok(urls.includes('https://aetpcr.site/team/'));

  for (const item of manifest.news) {
    assert.ok(urls.includes(`https://aetpcr.site/news/${item.slug}/`));
  }
  for (const item of manifest.events) {
    assert.ok(urls.includes(`https://aetpcr.site/events/${item.id}/`));
  }
  assert.equal(urls.length, 4 + manifest.news.length + manifest.events.length);

  const datedEntries = buildSitemap({
    news: [{ slug: sampleNews.slug, updatedAt: sampleNews.updatedAt, createdAt: sampleNews.createdAt }],
    events: [{ id: sampleEvent.id, updatedAt: sampleEvent.updatedAt, createdAt: sampleEvent.createdAt }],
  });
  const newsEntry = datedEntries.find(entry => entry.url === `https://aetpcr.site/news/${sampleNews.slug}/`);
  assert.equal((newsEntry?.lastModified as Date | undefined)?.toISOString(), sampleNews.updatedAt);
});

test('JSON-LD builders emit valid structured data and escape script-breaking characters', () => {
  const homeLd = buildHomeJsonLd();
  assert.equal(homeLd['@graph'][0]['@type'], 'Organization');
  assert.equal(homeLd['@graph'][1]['@type'], 'WebSite');

  const newsLd = buildNewsArticleJsonLd(sampleNews.slug, { ...sampleNews, title: 'A </script> & B' });
  const serialized = serializeJsonLd(newsLd);
  assert.equal(serialized.includes('</script>'), false);
  assert.ok(serialized.includes('\\u003c/script\\u003e'));

  const eventLd = buildEventJsonLd(sampleEvent.id, sampleEvent);
  assert.equal(eventLd['@graph'][2]['@type'], 'Event');

  const newsColLd = buildNewsCollectionJsonLd([sampleNews]);
  assert.equal(newsColLd['@graph'][2]['@type'], 'CollectionPage');

  const eventsColLd = buildEventsCollectionJsonLd([sampleEvent]);
  assert.equal(eventsColLd['@graph'][2]['@type'], 'CollectionPage');

  const teamLd = buildTeamJsonLd([sampleMember]);
  assert.equal(teamLd['@graph'][2]['@type'], 'AboutPage');
});

test('build-time public-data helpers validate schemas, filter drafts, retry transient 5xx, and fail safely offline', async () => {
  assert.equal(getBuildApiBase('https://api.aetpcr.site/'), 'https://api.aetpcr.site');
  assert.equal(getBuildApiBase('https://user:pass@api.aetpcr.site'), null);

  let attempts = 0;
  const recovered = await fetchBuildCollection('/v1/news', NewsSchema.array(), {
    apiBase: 'http://localhost:4000',
    fetcher: (async () => {
      attempts++;
      if (attempts === 1) return new Response('busy', { status: 503 });
      return Response.json([sampleNews, { ...sampleNews, id: 'draft-1', slug: 'draft', published: false }]);
    }) as typeof fetch,
    wait: async () => {},
  });
  assert.equal(attempts, 2);
  assert.equal(recovered.ok, true);
  assert.equal(recovered.items.length, 2);

  const filteredNews = await getPublishedNews({
    apiBase: 'http://localhost:4000',
    fetcher: (async () => Response.json([sampleNews, { ...sampleNews, id: 'draft-1', slug: 'draft', published: false }])) as typeof fetch,
  });
  assert.equal(filteredNews.ok, true);
  assert.deepEqual(filteredNews.items.map(item => item.slug), [sampleNews.slug]);

  const foundNews = await getPublishedNewsBySlug(sampleNews.slug, {
    apiBase: 'http://localhost:4000',
    fetcher: (async () => Response.json([sampleNews])) as typeof fetch,
  });
  assert.equal(foundNews.item?.title, sampleNews.title);

  const foundEvent = await getPublishedEventById(sampleEvent.id, {
    apiBase: 'http://localhost:4000',
    fetcher: (async () => Response.json([sampleEvent])) as typeof fetch,
  });
  assert.equal(foundEvent.item?.title, sampleEvent.title);

  const publishedEvents = await getPublishedEvents({
    apiBase: 'http://localhost:4000',
    fetcher: (async () => Response.json([sampleEvent])) as typeof fetch,
  });
  assert.equal(publishedEvents.items.length, 1);

  const team = await getPublicTeam({
    apiBase: 'http://localhost:4000',
    fetcher: (async () => Response.json([sampleMember])) as typeof fetch,
  });
  assert.equal(team.items.length, 1);

  const offline = await fetchBuildCollection('/v1/news', NewsSchema.array(), {
    apiBase: 'http://localhost:4000',
    fetcher: (async () => {
      throw new TypeError('connect ECONNREFUSED');
    }) as typeof fetch,
    wait: async () => {},
  });
  assert.equal(offline.ok, false);
  assert.deepEqual(offline.items, []);
  assert.equal(typeof offline.fetchedAt, 'number');

  const invalid = await fetchBuildCollection('/v1/news', NewsSchema.array(), {
    apiBase: 'http://localhost:4000',
    fetcher: (async () => Response.json({ invalid: true })) as typeof fetch,
    wait: async () => {},
  });
  assert.equal(invalid.ok, false);
  assert.deepEqual(invalid.items, []);
  assert.equal(typeof invalid.fetchedAt, 'number');
});

test('Node HTTP transport works without Next.js fetch cache and does not memoize failed results', async () => {
  let hits = 0;
  let serveError = true;
  const server = http.createServer((req, res) => {
    hits++;
    if (req.url === '/v1/news' && serveError) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'not ready' } }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify([sampleNews]));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected TCP port');
  const prevApiBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = `http://127.0.0.1:${address.port}`;
  resetBuildDataCache();
  try {
    const first = await getPublishedNews();
    assert.equal(first.ok, false);
    assert.equal(first.items.length, 0);

    serveError = false;
    const second = await getPublishedNews();
    assert.equal(second.ok, true);
    assert.equal(second.items.length, 1);
    assert.equal(hits, 2);

    const third = await getPublishedNews();
    assert.equal(third.ok, true);
    assert.equal(third.items.length, 1);
    assert.equal(hits, 2);
  } finally {
    resetBuildDataCache();
    if (prevApiBase === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApiBase;
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
