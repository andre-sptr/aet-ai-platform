import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost:3000/' });
for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLDialogElement', 'Element', 'Node', 'MutationObserver', 'getComputedStyle'] as const) {
  Object.defineProperty(globalThis, name, { value: dom.window[name], configurable: true, writable: true });
}
dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
const { createElement } = await import('react');
mock.module('next/image', { exports: { default: function MockImage({ unoptimized: _unoptimized, priority: _priority, fill: _fill, ...props }: Record<string, unknown>) { return createElement('img', props); } } });
mock.module('next/link', { exports: { default: function MockLink({ prefetch: _prefetch, ...props }: Record<string, unknown>) { return createElement('a', props); } } });
mock.module('next/navigation', { exports: { usePathname: () => '/' } });
const { render, fireEvent, cleanup } = await import('@testing-library/react');
const { default: Landing } = await import('../components/Landing');
const { default: PublicShell } = await import('../components/PublicShell');
const { NewsCollection, EventsCollection, TeamCollection } = await import('../components/PublicCollections');
const { default: PublicDetail } = await import('../components/PublicDetail');
const { safeImageUrl } = await import('../components/SafeImage');
const originalFetch = globalThis.fetch;
afterEach(() => { cleanup(); globalThis.fetch = originalFetch; });

const samplePublishedNews = {
  id: 'news-1',
  title: 'Berita Pre-render AET',
  slug: 'berita-pre-render-aet',
  content: 'Isi berita lengkap untuk pengujian pre-render.',
  summary: 'Ringkasan berita uji.',
  imageUrl: null,
  published: true,
  createdAt: '2026-10-26T00:00:00.000Z',
  updatedAt: '2026-10-26T00:00:00.000Z',
};

const samplePublishedEvent = {
  id: 'event-1',
  title: 'Seminar IoT AET',
  description: 'Agenda seminar teknologi mahasiswa.',
  location: 'Auditorium PCR',
  startDate: '2026-12-20T02:00:00.000Z',
  endDate: '2026-12-20T05:00:00.000Z',
  imageUrl: null,
  published: true,
  createdAt: '2026-10-26T00:00:00.000Z',
  updatedAt: '2026-10-26T00:00:00.000Z',
};

const sampleTeamMember = {
  id: 'team-1',
  name: 'Rizky Hidayat',
  position: 'Ketua Himpunan',
  bio: 'Koordinator komunitas AET PCR.',
  photoUrl: null,
  order: 0,
  socials: null,
  createdAt: '2026-10-26T00:00:00.000Z',
  updatedAt: '2026-10-26T00:00:00.000Z',
};

test('landing navigation preserves public destinations and all three persona choices open the requested mode', () => {
  const choices: string[] = [];
  const view = render(createElement(Landing, { onSelectPersona: value => choices.push(value) }));
  for (const [label, id] of [['Smart Companion', 'daily'], ['Academic Writer', 'report'], ['Coding Expert', 'coding']]) {
    fireEvent.click(view.getByRole('button', { name: new RegExp(label) }));
    assert.equal(choices.at(-1), id);
  }
  assert.ok(view.getByRole('heading', { name: /Intelligence for every idea/ }));
  assert.ok(view.getAllByRole('link', { name: 'Berita' }).some(link => link.getAttribute('href') === '/news/'));
  const docLinks = view.getAllByRole('link', { name: /Dokumen AET PCR/ });
  assert.ok(docLinks.length >= 1 && docLinks.every(link => link.getAttribute('href') === '/AETPCR.docx'));
});

test('mobile menu opens an accessible native dialog and restores focus when closed', () => {
  const view = render(createElement(Landing, { onSelectPersona() {} }));
  const trigger = view.getByRole('button', { name: 'Buka navigasi' });
  fireEvent.click(trigger);
  const dialog = view.getByRole('dialog', { name: 'Jelajahi AET' });
  assert.equal(dialog.hasAttribute('open'), true);
  const lastLink = dialog.querySelectorAll('a')[4];
  lastLink.focus();
  fireEvent.keyDown(lastLink, { key: 'Tab' });
  assert.equal(dom.window.document.activeElement, view.getByRole('button', { name: 'Tutup navigasi' }));
  fireEvent.keyDown(view.getByRole('button', { name: 'Tutup navigasi' }), { key: 'Tab', shiftKey: true });
  assert.equal(dom.window.document.activeElement, lastLink);
  fireEvent.click(view.getByRole('button', { name: 'Tutup navigasi' }));
  assert.equal(dialog.hasAttribute('open'), false);
  assert.equal(dom.window.document.activeElement, trigger);
});

test('public collections show their real empty state rather than fabricated content', async () => {
  globalThis.fetch = async () => Response.json([]);
  const view = render(createElement(NewsCollection));
  assert.ok(await view.findByRole('heading', { name: 'Cerita baru sedang disiapkan' }));
  assert.ok(view.getByText('0 artikel dipublikasikan'));
});

test('stale exported detail shells never reveal content after the public API rejects a record', async () => {
  globalThis.fetch = async () => Response.json({ error: { code: 'NOT_FOUND', message: 'Tidak ditemukan' } }, { status: 404 });
  const view = render(createElement(PublicDetail, { kind: 'news', routeKey: 'unpublished-record' }));
  assert.ok(await view.findByRole('heading', { name: 'Konten tidak tersedia' }));
  assert.equal(view.queryByRole('article'), null);
});

test('malformed API collection responses produce an error state without crashing the page', async () => {
  globalThis.fetch = async () => Response.json({ unexpected: 'not an article list' });
  const view = render(createElement(NewsCollection));
  assert.ok(await view.findByRole('alert'));
  assert.equal(view.queryByText('0 artikel dipublikasikan'), null);
});

test('an unpublished record is withheld even when a misconfigured API returns HTTP 200', async () => {
  globalThis.fetch = async () => Response.json({ id: 'private-test', title: 'Draf privat', slug: 'private-test', content: 'Konten privat uji', summary: null, imageUrl: null, published: false, createdAt: '2026-10-26T00:00:00.000Z', updatedAt: '2026-10-26T00:00:00.000Z' });
  const view = render(createElement(PublicDetail, { kind: 'news', routeKey: 'private-test' }));
  assert.ok(await view.findByRole('heading', { name: 'Konten tidak tersedia' }));
  assert.equal(view.queryByText('Draf privat'), null);
  assert.equal(view.queryByText('Konten privat uji'), null);
});

test('public image URLs reject executable schemes and credential-bearing destinations', () => {
  assert.equal(safeImageUrl('javascript:alert(1)'), null);
  assert.equal(safeImageUrl('https://secret@example.com/image.png'), null);
  assert.equal(safeImageUrl('//example.com/image.png'), null);
  assert.equal(safeImageUrl('/favicon.png'), '/favicon.png');
  assert.equal(safeImageUrl('https://example.com/image.png'), 'https://example.com/image.png');
});

test('PublicShell wraps navigation, main content, and footer inside a single root container for route scroll handling', () => {
  const view = render(createElement(PublicShell, null, createElement('p', null, 'Konten uji')));
  assert.equal(view.container.children.length, 1);
  const root = view.container.firstElementChild!;
  assert.ok(root.querySelector('header.public-header'));
  assert.ok(root.querySelector('main#main-content'));
  assert.ok(root.querySelector('footer.public-footer'));
});

test('pre-rendered collections render cards and crawlable links immediately and revalidate live against the API', async () => {
  let resolveNewsFetch!: (response: Response) => void;
  globalThis.fetch = () => new Promise<Response>(resolve => { resolveNewsFetch = resolve; });
  const newsView = render(createElement(NewsCollection, { initialData: [samplePublishedNews] }));
  assert.ok(newsView.getByRole('heading', { name: 'Berita Pre-render AET' }));
  assert.ok(newsView.getByRole('link', { name: /Berita Pre-render AET/ }).getAttribute('href') === '/news/berita-pre-render-aet/');

  resolveNewsFetch(Response.json([{ ...samplePublishedNews, title: 'Berita Terbaru Live' }]));
  assert.ok(await newsView.findByRole('heading', { name: 'Berita Terbaru Live' }));
  cleanup();

  globalThis.fetch = async () => Response.json([samplePublishedEvent]);
  const eventView = render(createElement(EventsCollection, { initialData: [samplePublishedEvent], initialNow: Date.parse('2026-12-01T00:00:00.000Z') }));
  assert.ok(eventView.getByRole('heading', { name: 'Seminar IoT AET' }));
  assert.ok(eventView.getByRole('link', { name: /Seminar IoT AET/ }).getAttribute('href') === '/events/event-1/');
  cleanup();

  globalThis.fetch = async () => Response.json([sampleTeamMember]);
  const teamView = render(createElement(TeamCollection, { initialData: [sampleTeamMember] }));
  assert.ok(teamView.getByRole('heading', { name: 'Rizky Hidayat' }));
});

test('pre-rendered PublicDetail renders immediately, rejects unpublished initialRecord, and clears stale records on 404 or unpublish', async () => {
  globalThis.fetch = async () => Response.json(samplePublishedNews);
  const draftView = render(createElement(PublicDetail, {
    kind: 'news',
    routeKey: samplePublishedNews.slug,
    initialRecord: { ...samplePublishedNews, published: false, title: 'Bocoran Draf' },
  }));
  assert.equal(draftView.queryByText('Bocoran Draf'), null);
  assert.ok(await draftView.findByRole('heading', { name: 'Berita Pre-render AET' }));
  cleanup();

  let resolve404!: (response: Response) => void;
  globalThis.fetch = () => new Promise<Response>(resolve => { resolve404 = resolve; });
  const staleView = render(createElement(PublicDetail, {
    kind: 'news',
    routeKey: samplePublishedNews.slug,
    initialRecord: samplePublishedNews,
  }));
  assert.ok(staleView.getByRole('heading', { name: 'Berita Pre-render AET' }));
  resolve404(Response.json({ error: { code: 'NOT_FOUND', message: 'Tidak ditemukan' } }, { status: 404 }));
  assert.ok(await staleView.findByRole('heading', { name: 'Konten tidak tersedia' }));
  assert.equal(staleView.queryByRole('article'), null);
  cleanup();

  globalThis.fetch = async () => Response.json({ ...samplePublishedNews, published: false });
  const unpublishedLiveView = render(createElement(PublicDetail, {
    kind: 'news',
    routeKey: samplePublishedNews.slug,
    initialRecord: samplePublishedNews,
  }));
  assert.ok(await unpublishedLiveView.findByRole('heading', { name: 'Konten tidak tersedia' }));
  assert.equal(unpublishedLiveView.queryByRole('article'), null);
});
