import { readFile, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, resolve, relative, extname, dirname } from 'node:path';
import { loadManifest, projectRoot } from './route-manifest.js';

const webRoot = resolve(projectRoot, 'apps/web');
const out = join(webRoot, 'out');
const errors: string[] = [];

const DEFAULT_SITE_URL = 'https://aetpcr.site';
const HOMEPAGE_TITLE = 'AET AI — Asisten Cerdas Mahasiswa AET PCR';
const HOMEPAGE_DESCRIPTION =
  'Ruang berpikir mahasiswa AET Politeknik Caltex Riau. Diskusi, penulisan akademik, dan pengembangan kode dalam satu workspace.';

function getSiteUrl(rawValue = process.env.NEXT_PUBLIC_SITE_URL): string {
  const trimmed = rawValue?.trim();
  if (!trimmed) return DEFAULT_SITE_URL;
  try {
    const url = new URL(trimmed);
    return ['http:', 'https:'].includes(url.protocol) ? url.origin : DEFAULT_SITE_URL;
  } catch {
    return DEFAULT_SITE_URL;
  }
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function parseAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of tag.matchAll(/([a-zA-Z0-9:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    attrs[match[1].toLowerCase()] = decodeHtmlEntities(match[2] ?? match[3] ?? '');
  }
  return attrs;
}

function extractTitle(html: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match ? decodeHtmlEntities(match[1]).trim() : '';
}

function extractMetaMap(html: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = parseAttributes(match[0]);
    const key = attrs.property ?? attrs.name;
    if (key && typeof attrs.content === 'string') map.set(key.toLowerCase(), attrs.content);
  }
  return map;
}

function extractCanonical(html: string): string | undefined {
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = parseAttributes(match[0]);
    if (attrs.rel?.toLowerCase().split(/\s+/).includes('canonical') && attrs.href) return attrs.href;
  }
  return undefined;
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(value => value.isFile()).catch(() => false);
}

async function files(root: string, excluded = new Set<string>()): Promise<string[]> {
  const result: string[] = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (excluded.has(entry.name)) continue;
    const path = join(root, entry.name);
    if (entry.isDirectory()) result.push(...await files(path, excluded));
    else if (entry.isFile()) result.push(path);
  }
  return result;
}

function check(condition: unknown, message: string): void {
  if (!condition) errors.push(message);
}

const siteUrl = getSiteUrl();
const manifest = await loadManifest();
const publicRoutes = [
  '/',
  '/news/',
  '/events/',
  '/team/',
  ...manifest.news.map(({ slug }) => `/news/${slug}/`),
  ...manifest.events.map(({ id }) => `/events/${id}/`),
];
const noindexRoutes = ['/login/', '/admin/', '/admin/news/', '/admin/events/', '/admin/team/', '/admin/ai/'];
const routes = [...publicRoutes, ...noindexRoutes];

if (!await stat(out).then(value => value.isDirectory()).catch(() => false)) {
  throw new Error('Static export is missing: run npm run build:web; expected apps/web/out/.');
}
for (const route of routes) check(await exists(join(out, route, 'index.html')), `Missing static route ${route}index.html`);
check(await exists(join(out, '404.html')), 'Missing static 404.html.');
check(await exists(join(out, 'robots.txt')), 'Missing static robots.txt.');
check(await exists(join(out, 'sitemap.xml')), 'Missing static sitemap.xml.');

const sourceFiles = await files(projectRoot, new Set(['node_modules', '.next', 'out', 'dist', '.git', 'coverage']));
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');

const docSources = sourceFiles.filter(path => path.endsWith('/AETPCR.docx'));
check(docSources.length === 1 && docSources[0] === join(webRoot, 'public/AETPCR.docx'), 'AETPCR.docx must have exactly one source copy at apps/web/public/AETPCR.docx.');
const docOut = join(out, 'AETPCR.docx');
check(await exists(docOut), 'Exported AETPCR.docx is missing.');
if (docSources.length === 1 && await exists(docOut)) {
  check(digest(await readFile(docSources[0])) === digest(await readFile(docOut)), 'Exported AETPCR.docx differs from the canonical source.');
}

const icoSrc = join(webRoot, 'public/favicon.ico');
const icoOut = join(out, 'favicon.ico');
check(await exists(icoSrc), 'Missing source favicon at apps/web/public/favicon.ico.');
check(await exists(icoOut), 'Exported favicon.ico is missing.');
if (await exists(icoSrc) && await exists(icoOut)) {
  check(digest(await readFile(icoSrc)) === digest(await readFile(icoOut)), 'Exported favicon.ico differs from apps/web/public/favicon.ico.');
}

const sitemapXml = await exists(join(out, 'sitemap.xml')) ? await readFile(join(out, 'sitemap.xml'), 'utf8') : '';
for (const route of publicRoutes) {
  const expectedUrl = `${siteUrl}${route}`;
  check(sitemapXml.includes(`<loc>${expectedUrl}</loc>`), `sitemap.xml is missing ${expectedUrl}.`);

  const htmlPath = join(out, route, 'index.html');
  if (!await exists(htmlPath)) continue;
  const html = await readFile(htmlPath, 'utf8');
  const title = extractTitle(html);
  const metas = extractMetaMap(html);
  const canonical = extractCanonical(html);

  check(title.length > 0, `Missing <title> in ${route}index.html.`);
  check(!(metas.get('robots') ?? '').toLowerCase().includes('noindex'), `Public route ${route}index.html must not emit noindex.`);
  check((metas.get('description') ?? '').length > 0, `Missing meta description in ${route}index.html.`);
  check(canonical === expectedUrl, `Canonical mismatch in ${route}index.html: expected ${expectedUrl}, got ${canonical ?? 'missing'}.`);
  check(metas.get('og:url') === expectedUrl, `og:url mismatch in ${route}index.html: expected ${expectedUrl}, got ${metas.get('og:url') ?? 'missing'}.`);
  check((metas.get('og:title') ?? '').length > 0, `Missing og:title in ${route}index.html.`);
  check((metas.get('og:description') ?? '').length > 0, `Missing og:description in ${route}index.html.`);
  check((metas.get('twitter:title') ?? '').length > 0, `Missing twitter:title in ${route}index.html.`);
  check((metas.get('twitter:description') ?? '').length > 0, `Missing twitter:description in ${route}index.html.`);
  check(html.includes('application/ld+json'), `Missing JSON-LD structured data in ${route}index.html.`);

  if (route !== '/') {
    check(metas.get('og:title') !== HOMEPAGE_TITLE, `Subpage ${route}index.html leaked homepage og:title.`);
    check(metas.get('og:description') !== HOMEPAGE_DESCRIPTION, `Subpage ${route}index.html leaked homepage og:description.`);
    check(metas.get('twitter:title') !== HOMEPAGE_TITLE, `Subpage ${route}index.html leaked homepage twitter:title.`);
    check(metas.get('twitter:description') !== HOMEPAGE_DESCRIPTION, `Subpage ${route}index.html leaked homepage twitter:description.`);
  }
  if (route === '/news/' || route === '/events/' || route === '/team/') {
    check(!html.includes('Memuat informasi AET PCR'), `Collection page ${route}index.html rendered only a loading skeleton.`);
  }
  if (route === '/news/') {
    for (const item of manifest.news) {
      check(html.includes(`href="/news/${item.slug}/"`), `/news/index.html is missing crawlable link to /news/${item.slug}/.`);
    }
  }
  if (route === '/events/') {
    for (const item of manifest.events) {
      check(html.includes(`href="/events/${item.id}/"`), `/events/index.html is missing crawlable link to /events/${item.id}/.`);
    }
  }
  if (route.startsWith('/news/') && route !== '/news/') {
    check(title !== 'Berita · AET AI', `News detail ${route}index.html emitted duplicate collection title.`);
    check(!html.includes('Memuat cerita'), `News detail ${route}index.html rendered only a loading skeleton.`);
    check(html.includes('<article') && html.includes('<h1'), `News detail ${route}index.html is missing pre-rendered article markup.`);
  }
  if (route.startsWith('/events/') && route !== '/events/') {
    check(title !== 'Kegiatan · AET AI', `Event detail ${route}index.html emitted duplicate collection title.`);
    check(!html.includes('Memuat kegiatan'), `Event detail ${route}index.html rendered only a loading skeleton.`);
    check(html.includes('<article') && html.includes('<h1'), `Event detail ${route}index.html is missing pre-rendered event markup.`);
  }
}

for (const relHtml of ['404.html', ...noindexRoutes.map(route => `${route.slice(1)}index.html`)]) {
  const htmlPath = join(out, relHtml);
  if (!await exists(htmlPath)) continue;
  const html = await readFile(htmlPath, 'utf8');
  const metas = extractMetaMap(html);
  check((metas.get('robots') ?? '').toLowerCase().includes('noindex'), `Missing noindex directive on ${relHtml}.`);
  check(!metas.has('og:url'), `Non-public/error page ${relHtml} must not emit og:url (found ${metas.get('og:url')}).`);
}

const exportedFiles = await files(out);
check(exportedFiles.some(path => path.endsWith('.woff2')), 'No local WOFF2 font was exported.');
check(exportedFiles.some(path => path.endsWith('.css')), 'No stylesheet was exported.');
check(exportedFiles.some(path => path.endsWith('.js')), 'No browser JavaScript was exported.');

for (const path of exportedFiles.filter(path => path.endsWith('.html') || path.endsWith('.css'))) {
  const text = await readFile(path, 'utf8');
  const refs = path.endsWith('.html')
    ? [...text.matchAll(/(?:src|href)=["']([^"']+)["']/g)].map(match => match[1])
    : [...text.matchAll(/url\(\s*["']?([^\s)"']+)["']?\s*\)/g)].map(match => match[1]);
  for (const reference of refs) {
    const decoded = reference.replaceAll('&amp;', '&');
    if (/^(?:https?:|data:|blob:|mailto:|tel:|#|\/\/)/i.test(decoded)) continue;
    const pathPart = decoded.split(/[?#]/)[0];
    if (!/\.(?:css|js|woff2?|ttf|otf|ico|svg|png|jpe?g|webp|docx)$/i.test(pathPart)) continue;
    let assetPath: string;
    try {
      assetPath = pathPart.startsWith('/') ? resolve(out, `.${decodeURIComponent(pathPart)}`) : resolve(dirname(path), decodeURIComponent(pathPart));
    } catch {
      errors.push(`Invalid asset URL in ${relative(out, path)}.`);
      continue;
    }
    check(assetPath.startsWith(`${out}/`) && await exists(assetPath), `Broken local asset ${pathPart} in ${relative(out, path)}.`);
  }
}

for (const path of sourceFiles.filter(path => path.startsWith(`${webRoot}/`) && /\.[cm]?[jt]sx?$/.test(path))) {
  const text = await readFile(path, 'utf8');
  check(!/\/app\/api\/|\/app\/.*\/route\.[cm]?[jt]sx?$/.test(path), `Runtime route handler found in static frontend: ${relative(webRoot, path)}.`);
  check(!/^[\s;]*["']use server["']/m.test(text), `Server action found in static frontend: ${relative(webRoot, path)}.`);
  check(!/(?:from\s*|import\s*\()["'](?:@prisma\/client|fastify|@fastify\/[^"']+|pg|server-only)["']/.test(text), `Backend-only dependency found in static frontend: ${relative(webRoot, path)}.`);
}

const sensitiveNames = ['SUMOPOD_API_KEY', 'SESSION_SECRET', 'DATABASE_URL', 'BLOB_READ_WRITE_TOKEN', 'TAVILY_API_KEY', 'STATIC_REBUILD_HOOK_URL'];
const sensitiveValues = sensitiveNames.map(name => process.env[name]).filter((value): value is string => Boolean(value && value.length >= 12 && !/^(?:replace-|postgresql:\/\/postgres:postgres@localhost)/.test(value)));
for (const path of exportedFiles.filter(path => ['.html', '.js', '.json', '.css', '.map', '.txt', '.xml'].includes(extname(path)))) {
  const text = await readFile(path, 'utf8');
  check(!sensitiveValues.some(value => text.includes(value)), `A configured backend secret value appears in ${relative(out, path)}; do not publish.`);
  check(!/\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}/.test(text), `A possible API token appears in ${relative(out, path)}; review before publishing.`);
}

if (errors.length) {
  console.error(errors.map(error => `- ${error}`).join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Verified static export: ${routes.length} required routes, ${exportedFiles.length} files, SEO canonical/OG/JSON-LD checks, favicon.ico, local assets/font, canonical DOCX, browser/backend separation, and configured-secret scan. Output: apps/web/out/.`);
}
