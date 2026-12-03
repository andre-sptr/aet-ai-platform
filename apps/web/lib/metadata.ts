import type { Metadata, MetadataRoute } from 'next';
import type { Event as AetEvent, News, TeamMember } from '@aet/contracts';

const DEFAULT_SITE_URL = 'https://aetpcr.site';

/** Validates and normalizes the public site origin for metadata, robots, and sitemap. */
export function getSiteUrl(rawValue = process.env.NEXT_PUBLIC_SITE_URL): string {
  const trimmed = rawValue?.trim();
  if (!trimmed) return DEFAULT_SITE_URL;
  try {
    const url = new URL(trimmed);
    return ['http:', 'https:'].includes(url.protocol) ? url.origin : DEFAULT_SITE_URL;
  } catch {
    return DEFAULT_SITE_URL;
  }
}

export const SITE_URL = getSiteUrl();

export const SITE_TITLE = 'AET AI — Asisten Cerdas Mahasiswa AET PCR';
export const SITE_DESCRIPTION =
  'Ruang berpikir mahasiswa AET Politeknik Caltex Riau. Diskusi, penulisan akademik, dan pengembangan kode dalam satu workspace.';
export const NEWS_DESCRIPTION =
  'Berita terbaru, pengumuman, dan publikasi mahasiswa AET Politeknik Caltex Riau.';
export const EVENTS_DESCRIPTION =
  'Agenda kegiatan, seminar, dan program komunitas AET Politeknik Caltex Riau.';
export const TEAM_DESCRIPTION =
  'Daftar pengurus dan tim komunitas AET Politeknik Caltex Riau.';

const OFFICIAL_SOCIALS = [
  'https://tet.pcr.ac.id/',
  'https://www.instagram.com/aetpcr/',
  'https://www.youtube.com/@AETPCR',
  'https://facebook.com/aetpcr/',
] as const;

/** Shared root metadata kept free of page-specific OpenGraph/Twitter URLs so subpages never inherit `/`. */
export const rootMetadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_TITLE, template: '%s · AET AI' },
  description: SITE_DESCRIPTION,
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/favicon.png', type: 'image/png' },
    ],
    apple: '/favicon.png',
  },
};

function normalizeRoutePath(path: string): string {
  const withSlash = path.startsWith('/') ? path : `/${path}`;
  if (withSlash === '/' || withSlash.endsWith('/')) return withSlash;
  return `${withSlash}/`;
}

/** Resolves a safe HTTP(S) or root-relative URL into an absolute public URL. */
export function resolvePublicUrl(value: string | null | undefined, siteUrl = SITE_URL): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.includes('\\')) {
    return `${getSiteUrl(siteUrl)}${trimmed}`;
  }
  try {
    const url = new URL(trimmed);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function truncateWords(text: string, maxLength: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) return normalized;
  const slice = normalized.slice(0, Math.max(0, maxLength - 1));
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace > Math.floor(maxLength * 0.5) ? slice.slice(0, lastSpace) : slice;
  return `${cut.trimEnd()}…`;
}

/** Converts Markdown article or event copy into plain-text description snippets. */
export function stripMarkdownToExcerpt(markdown: string, maxLength = 160): string {
  const plain = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^[*+-]\s+/gm, '')
    .replace(/^\d+\.\s+/gm, '')
    .replace(/[*_~]+/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\|/g, ' ');
  return truncateWords(plain, maxLength);
}

export interface PageMetadataInput {
  title: string;
  description: string;
  path: string;
  absoluteTitle?: boolean;
  type?: 'website' | 'article';
  imageUrl?: string | null;
  publishedTime?: string;
  modifiedTime?: string;
  robots?: Metadata['robots'];
  siteUrl?: string;
}

/** Builds complete per-route canonical, OpenGraph, and Twitter metadata. */
export function buildPageMetadata(options: PageMetadataInput): Metadata {
  const siteUrl = getSiteUrl(options.siteUrl ?? SITE_URL);
  const path = normalizeRoutePath(options.path);
  const canonicalUrl = path === '/' ? `${siteUrl}/` : `${siteUrl}${path}`;
  const fullTitle = options.absoluteTitle ? options.title : `${options.title} · AET AI`;
  const customImage = resolvePublicUrl(options.imageUrl, siteUrl);
  const ogImage = customImage ?? `${siteUrl}/favicon.png`;

  return {
    title: options.absoluteTitle ? { absolute: options.title } : options.title,
    description: options.description,
    alternates: { canonical: canonicalUrl },
    ...(options.robots ? { robots: options.robots } : {}),
    openGraph: {
      type: options.type ?? 'website',
      locale: 'id_ID',
      siteName: 'AET AI',
      url: canonicalUrl,
      title: fullTitle,
      description: options.description,
      images: [{ url: ogImage, alt: fullTitle }],
      ...(options.type === 'article' && options.publishedTime ? { publishedTime: options.publishedTime } : {}),
      ...(options.type === 'article' && options.modifiedTime ? { modifiedTime: options.modifiedTime } : {}),
    },
    twitter: {
      card: customImage ? 'summary_large_image' : 'summary',
      title: fullTitle,
      description: options.description,
      images: [ogImage],
    },
  };
}

/** Builds metadata for a published news detail page or non-indexable unavailable fallback. */
export function buildNewsDetailMetadata(slug: string, item: News | null, siteUrl = SITE_URL): Metadata {
  if (item && item.published) {
    const description = item.summary?.trim()
      ? truncateWords(item.summary, 160)
      : stripMarkdownToExcerpt(item.content, 160) || NEWS_DESCRIPTION;
    return buildPageMetadata({
      title: item.title,
      description,
      path: `/news/${slug}/`,
      type: 'article',
      imageUrl: item.imageUrl,
      publishedTime: item.createdAt,
      modifiedTime: item.updatedAt,
      siteUrl,
    });
  }
  return buildPageMetadata({
    title: 'Berita tidak tersedia',
    description: 'Artikel berita yang diminta belum tersedia atau telah dihapus dari AET AI Politeknik Caltex Riau.',
    path: `/news/${slug}/`,
    robots: { index: false, follow: false },
    siteUrl,
  });
}

/** Builds metadata for a published event detail page or non-indexable unavailable fallback. */
export function buildEventDetailMetadata(id: string, item: AetEvent | null, siteUrl = SITE_URL): Metadata {
  if (item && item.published) {
    const datePart = new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Asia/Jakarta',
    }).format(new Date(item.startDate));
    const prefix = [datePart, item.location?.trim()].filter(Boolean).join(' · ');
    const excerpt = stripMarkdownToExcerpt(item.description, 150);
    const description = truncateWords(
      excerpt ? `${prefix} — ${excerpt}` : prefix || EVENTS_DESCRIPTION,
      160,
    );
    return buildPageMetadata({
      title: item.title,
      description,
      path: `/events/${id}/`,
      type: 'website',
      imageUrl: item.imageUrl,
      siteUrl,
    });
  }
  return buildPageMetadata({
    title: 'Kegiatan tidak tersedia',
    description: 'Agenda kegiatan yang diminta belum tersedia atau telah dihapus dari AET AI Politeknik Caltex Riau.',
    path: `/events/${id}/`,
    robots: { index: false, follow: false },
    siteUrl,
  });
}

/** Builds robots.txt directives blocking private login and admin routes. */
export function buildRobots(siteUrl = SITE_URL): MetadataRoute.Robots {
  const origin = getSiteUrl(siteUrl);
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/admin/', '/login/'],
    },
    sitemap: `${origin}/sitemap.xml`,
  };
}

export interface SitemapManifest {
  news: { slug: string; updatedAt?: string; createdAt?: string }[];
  events: { id: string; updatedAt?: string; createdAt?: string }[];
  newsLastModified?: string;
  eventsLastModified?: string;
}

function parseOptionalDate(value?: string): Date | undefined {
  if (!value) return undefined;
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? undefined : new Date(timestamp);
}

function latestTimestamp(items: { updatedAt?: string; createdAt?: string }[]): string | undefined {
  let best = -Infinity;
  let bestIso: string | undefined;
  for (const item of items) {
    const candidate = item.updatedAt || item.createdAt;
    if (!candidate) continue;
    const ms = Date.parse(candidate);
    if (!Number.isNaN(ms) && ms > best) {
      best = ms;
      bestIso = candidate;
    }
  }
  return bestIso;
}

/** Builds sitemap.xml entries for static public pages and CMS route manifest items. */
export function buildSitemap(manifest: SitemapManifest, siteUrl = SITE_URL): MetadataRoute.Sitemap {
  const origin = getSiteUrl(siteUrl);
  const newsLastModified = parseOptionalDate(manifest.newsLastModified ?? latestTimestamp(manifest.news));
  const eventsLastModified = parseOptionalDate(manifest.eventsLastModified ?? latestTimestamp(manifest.events));

  return [
    { url: `${origin}/`, changeFrequency: 'weekly', priority: 1 },
    {
      url: `${origin}/news/`,
      ...(newsLastModified ? { lastModified: newsLastModified } : {}),
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    {
      url: `${origin}/events/`,
      ...(eventsLastModified ? { lastModified: eventsLastModified } : {}),
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    { url: `${origin}/team/`, changeFrequency: 'monthly', priority: 0.7 },
    ...manifest.news.map(item => {
      const lastModified = parseOptionalDate(item.updatedAt || item.createdAt);
      return {
        url: `${origin}/news/${item.slug}/`,
        ...(lastModified ? { lastModified } : {}),
        changeFrequency: 'monthly' as const,
        priority: 0.7,
      };
    }),
    ...manifest.events.map(item => {
      const lastModified = parseOptionalDate(item.updatedAt || item.createdAt);
      return {
        url: `${origin}/events/${item.id}/`,
        ...(lastModified ? { lastModified } : {}),
        changeFrequency: 'monthly' as const,
        priority: 0.7,
      };
    }),
  ];
}

/** Serializes structured data safely for inline `<script type="application/ld+json">`. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function organizationSchema(origin: string) {
  return {
    '@type': 'Organization',
    '@id': `${origin}/#organization`,
    name: 'Himpunan Mahasiswa AET Politeknik Caltex Riau',
    alternateName: 'AET PCR',
    url: `${origin}/`,
    logo: {
      '@type': 'ImageObject',
      url: `${origin}/favicon.png`,
    },
    sameAs: [...OFFICIAL_SOCIALS],
  };
}

function breadcrumbSchema(origin: string, items: { name: string; path: string }[]) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => {
      const path = normalizeRoutePath(item.path);
      return {
        '@type': 'ListItem',
        position: index + 1,
        name: item.name,
        item: path === '/' ? `${origin}/` : `${origin}${path}`,
      };
    }),
  };
}

/** Builds Organization + WebSite JSON-LD for the homepage. */
export function buildHomeJsonLd(siteUrl = SITE_URL) {
  const origin = getSiteUrl(siteUrl);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      organizationSchema(origin),
      {
        '@type': 'WebSite',
        '@id': `${origin}/#website`,
        name: 'AET AI',
        url: `${origin}/`,
        inLanguage: 'id-ID',
        description: SITE_DESCRIPTION,
        publisher: { '@id': `${origin}/#organization` },
      },
    ],
  };
}

/** Builds CollectionPage + BreadcrumbList JSON-LD for `/news/`. */
export function buildNewsCollectionJsonLd(items: News[], siteUrl = SITE_URL) {
  const origin = getSiteUrl(siteUrl);
  const published = items.filter(item => item.published);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      organizationSchema(origin),
      breadcrumbSchema(origin, [
        { name: 'Beranda', path: '/' },
        { name: 'Berita', path: '/news/' },
      ]),
      {
        '@type': 'CollectionPage',
        '@id': `${origin}/news/#webpage`,
        url: `${origin}/news/`,
        name: 'Berita · AET AI',
        description: NEWS_DESCRIPTION,
        inLanguage: 'id-ID',
        isPartOf: { '@id': `${origin}/#website` },
        ...(published.length
          ? {
              mainEntity: {
                '@type': 'ItemList',
                itemListElement: published.map((item, index) => ({
                  '@type': 'ListItem',
                  position: index + 1,
                  url: `${origin}/news/${item.slug}/`,
                  name: item.title,
                })),
              },
            }
          : {}),
      },
    ],
  };
}

/** Builds CollectionPage + BreadcrumbList JSON-LD for `/events/`. */
export function buildEventsCollectionJsonLd(items: AetEvent[], siteUrl = SITE_URL) {
  const origin = getSiteUrl(siteUrl);
  const published = items.filter(item => item.published);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      organizationSchema(origin),
      breadcrumbSchema(origin, [
        { name: 'Beranda', path: '/' },
        { name: 'Kegiatan', path: '/events/' },
      ]),
      {
        '@type': 'CollectionPage',
        '@id': `${origin}/events/#webpage`,
        url: `${origin}/events/`,
        name: 'Kegiatan · AET AI',
        description: EVENTS_DESCRIPTION,
        inLanguage: 'id-ID',
        isPartOf: { '@id': `${origin}/#website` },
        ...(published.length
          ? {
              mainEntity: {
                '@type': 'ItemList',
                itemListElement: published.map((item, index) => ({
                  '@type': 'ListItem',
                  position: index + 1,
                  url: `${origin}/events/${item.id}/`,
                  name: item.title,
                })),
              },
            }
          : {}),
      },
    ],
  };
}

/** Builds AboutPage + Organization member + BreadcrumbList JSON-LD for `/team/`. */
export function buildTeamJsonLd(members: TeamMember[], siteUrl = SITE_URL) {
  const origin = getSiteUrl(siteUrl);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        ...organizationSchema(origin),
        ...(members.length
          ? {
              member: members.map(member => ({
                '@type': 'Person',
                name: member.name,
                jobTitle: member.position,
                ...(resolvePublicUrl(member.photoUrl, origin)
                  ? { image: resolvePublicUrl(member.photoUrl, origin) }
                  : {}),
              })),
            }
          : {}),
      },
      breadcrumbSchema(origin, [
        { name: 'Beranda', path: '/' },
        { name: 'Tim AET', path: '/team/' },
      ]),
      {
        '@type': 'AboutPage',
        '@id': `${origin}/team/#webpage`,
        url: `${origin}/team/`,
        name: 'Tim AET · AET AI',
        description: TEAM_DESCRIPTION,
        inLanguage: 'id-ID',
        mainEntity: { '@id': `${origin}/#organization` },
      },
    ],
  };
}

/** Builds NewsArticle + BreadcrumbList JSON-LD for `/news/[slug]/`. */
export function buildNewsArticleJsonLd(slug: string, item: News, siteUrl = SITE_URL) {
  const origin = getSiteUrl(siteUrl);
  const url = `${origin}/news/${slug}/`;
  const image = resolvePublicUrl(item.imageUrl, origin);
  const description = item.summary?.trim()
    ? truncateWords(item.summary, 160)
    : stripMarkdownToExcerpt(item.content, 160) || NEWS_DESCRIPTION;

  return {
    '@context': 'https://schema.org',
    '@graph': [
      organizationSchema(origin),
      breadcrumbSchema(origin, [
        { name: 'Beranda', path: '/' },
        { name: 'Berita', path: '/news/' },
        { name: item.title, path: `/news/${slug}/` },
      ]),
      {
        '@type': 'NewsArticle',
        '@id': `${url}#article`,
        mainEntityOfPage: { '@type': 'WebPage', '@id': url },
        url,
        headline: item.title,
        description,
        datePublished: item.createdAt,
        dateModified: item.updatedAt,
        inLanguage: 'id-ID',
        ...(image ? { image: [image] } : {}),
        author: { '@id': `${origin}/#organization` },
        publisher: { '@id': `${origin}/#organization` },
      },
    ],
  };
}

/** Builds Event + BreadcrumbList JSON-LD for `/events/[id]/`. */
export function buildEventJsonLd(id: string, item: AetEvent, siteUrl = SITE_URL) {
  const origin = getSiteUrl(siteUrl);
  const url = `${origin}/events/${id}/`;
  const image = resolvePublicUrl(item.imageUrl, origin);
  const description = stripMarkdownToExcerpt(item.description, 160) || EVENTS_DESCRIPTION;

  return {
    '@context': 'https://schema.org',
    '@graph': [
      organizationSchema(origin),
      breadcrumbSchema(origin, [
        { name: 'Beranda', path: '/' },
        { name: 'Kegiatan', path: '/events/' },
        { name: item.title, path: `/events/${id}/` },
      ]),
      {
        '@type': 'Event',
        '@id': `${url}#event`,
        url,
        name: item.title,
        description,
        startDate: item.startDate,
        ...(item.endDate ? { endDate: item.endDate } : {}),
        ...(image ? { image: [image] } : {}),
        eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
        ...(item.location?.trim()
          ? { location: { '@type': 'Place', name: item.location.trim() } }
          : {}),
        organizer: { '@id': `${origin}/#organization` },
      },
    ],
  };
}
