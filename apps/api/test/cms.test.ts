import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { hashPassword, verifyPassword } from '../src/auth.js';
import { buildPgPoolConfig } from '../src/db.js';
import type { BackendEnv } from '../src/env.js';
import { MemoryRepository } from './memory-repository.js';
import { RateLimiter } from '../src/rate-limit.js';
import { validateDecodedImage } from '../src/storage.js';
import type { AiProvider } from '../src/ai/provider.js';

const origin = 'http://localhost:3000';
const password = 'disposable-test-password-32';
function testEnv(): BackendEnv {
  return { databaseUrl: 'postgresql://unused-test/unused', sessionSecret: randomBytes(32).toString('hex'), appOrigins: [origin], production: false, port: 4000, cookieSameSite: 'lax' };
}
async function fixture(
  run: (app: FastifyInstance, repository: MemoryRepository) => Promise<void>,
  options: {
    aiProvider?: AiProvider;
    now?: () => number;
    production?: boolean;
    rebuildHook?: string;
    rebuildFetcher?: typeof fetch;
    staticDeploy?: { trigger(): void; close?(): void };
  } = {},
) {
  const repository = new MemoryRepository();
  await repository.createAdmin('operator', await hashPassword(password));
  const env = testEnv();
  env.production = options.production ?? false;
  env.rebuildHook = options.rebuildHook;
  // Prisma loads the root .env, so a real token here would upload test images to production Blob storage.
  delete process.env.BLOB_READ_WRITE_TOKEN;
  const app = await buildApp({
    repository,
    env,
    aiProvider: options.aiProvider,
    now: options.now,
    rebuildFetcher: options.rebuildFetcher,
    staticDeploy: options.staticDeploy,
  });
  try { await run(app, repository); } finally { await app.close(); }
}
async function login(app: FastifyInstance) {
  const response = await app.inject({ method: 'POST', url: '/v1/auth/login', headers: { origin }, payload: { username: 'operator', password } });
  assert.equal(response.statusCode, 200, response.body);
  return response.cookies[0].name + '=' + encodeURIComponent(response.cookies[0].value);
}
const news = { title: 'Berita AET', slug: 'berita--aet', content: '# Berita asli', summary: null, imageUrl: null, published: false };

test('password hashing uses salted scrypt and never accepts the wrong password', async () => {
  const a = await hashPassword(password), b = await hashPassword(password);
  assert.notEqual(a, b);
  assert.equal(await verifyPassword(password, a), true);
  assert.equal(await verifyPassword('incorrect', a), false);
  assert.equal(await verifyPassword(password, 'malformed'), false);
});

test('API enforces origin/CSRF and auth on every CMS write, while public reads need no cookie', async () => {
  await fixture(async app => {
    for (const resource of ['news', 'events', 'team']) {
      assert.equal((await app.inject({ method: 'POST', url: `/v1/admin/${resource}`, payload: {} })).statusCode, 403);
      assert.equal((await app.inject({ method: 'POST', url: `/v1/admin/${resource}`, headers: { origin }, payload: {} })).statusCode, 401);
      assert.equal((await app.inject({ method: 'PATCH', url: `/v1/admin/${resource}/missing`, headers: { origin }, payload: {} })).statusCode, 401);
      assert.equal((await app.inject({ method: 'DELETE', url: `/v1/admin/${resource}/missing`, headers: { origin } })).statusCode, 401);
    }
    assert.equal((await app.inject({ method: 'GET', url: '/v1/news' })).statusCode, 200);
    const denied = await app.inject({ method: 'GET', url: '/v1/news', headers: { origin: 'https://attacker.invalid' } });
    assert.equal(denied.statusCode, 403);
    const allowed = await app.inject({ method: 'GET', url: '/v1/news', headers: { origin } });
    assert.equal(allowed.headers['access-control-allow-origin'], origin);
    assert.equal(allowed.headers['access-control-allow-credentials'], 'true');
  });
});

test('signed sessions expire, reject forged cookies, logout revokes the server-side session', async () => {
  let time = Date.now();
  await fixture(async app => {
    const cookie = await login(app);
    assert.equal((await app.inject({ url: '/v1/auth/me', headers: { cookie } })).json().user.username, 'operator');
    assert.equal((await app.inject({ url: '/v1/auth/me', headers: { cookie: cookie + 'tampered' } })).statusCode, 401);
    const logout = await app.inject({ method: 'POST', url: '/v1/auth/logout', headers: { origin, cookie }, payload: {} });
    assert.equal(logout.statusCode, 200);
    assert.equal((await app.inject({ url: '/v1/auth/me', headers: { cookie } })).statusCode, 401);
    const secondCookie = await login(app);
    time += 86_400_001;
    assert.equal((await app.inject({ url: '/v1/auth/me', headers: { cookie: secondCookie } })).statusCode, 401);
  }, { now: () => time });
});

test('production cookie is Secure HttpOnly and host-scoped', async () => {
  await fixture(async app => {
    const response = await app.inject({ method: 'POST', url: '/v1/auth/login', headers: { origin }, payload: { username: 'operator', password } });
    const header = String(response.headers['set-cookie']);
    assert.match(header, /__Host-aet_session=/);
    assert.match(header, /HttpOnly/);
    assert.match(header, /Secure/);
    assert.match(header, /SameSite=Lax/);
    assert.doesNotMatch(header, /Domain=/);
  }, { production: true });
});

test('news CRUD preserves double-hyphen URLs and unpublished content remains inaccessible through stale routes', async () => {
  await fixture(async app => {
    const cookie = await login(app), headers = { origin, cookie };
    const created = await app.inject({ method: 'POST', url: '/v1/admin/news', headers, payload: { ...news, summary: 'Ringkasan dipertahankan', imageUrl: 'https://pcr.ac.id/aet.jpg' } });
    assert.equal(created.statusCode, 201, created.body);
    const id = created.json().id;
    assert.equal((await app.inject({ url: '/v1/news/berita--aet' })).statusCode, 404);
    assert.deepEqual((await app.inject({ url: '/v1/news' })).json(), []);
    assert.equal((await app.inject({ url: '/v1/admin/news', headers: { cookie } })).json().length, 1);
    const published = await app.inject({ method: 'PATCH', url: `/v1/admin/news/${id}`, headers, payload: { published: true } });
    assert.equal(published.statusCode, 200, published.body);
    assert.equal(published.json().summary, 'Ringkasan dipertahankan');
    assert.equal(published.json().imageUrl, 'https://pcr.ac.id/aet.jpg');
    assert.equal((await app.inject({ url: '/v1/news/berita--aet' })).json().content, news.content);
    assert.equal((await app.inject({ method: 'POST', url: '/v1/admin/news', headers, payload: news })).statusCode, 409);
    assert.equal((await app.inject({ method: 'PATCH', url: `/v1/admin/news/${id}`, headers, payload: { published: false } })).statusCode, 200);
    assert.equal((await app.inject({ url: '/v1/news/berita--aet' })).statusCode, 404);
    assert.equal((await app.inject({ method: 'DELETE', url: `/v1/admin/news/${id}`, headers })).statusCode, 200);
    assert.deepEqual((await app.inject({ url: '/v1/admin/news', headers: { cookie } })).json(), []);
  });
});

test('CMS rejects mass assignment, unsafe URLs, invalid dates, and preserves team ordering', async () => {
  await fixture(async app => {
    const cookie = await login(app), headers = { origin, cookie };
    for (const payload of [{ ...news, admin: true }, { ...news, imageUrl: 'javascript:alert(1)' }, { ...news, slug: '../private' }]) {
      assert.equal((await app.inject({ method: 'POST', url: '/v1/admin/news', headers, payload })).statusCode, 400);
    }
    const invalidEvent = { title: 'Kegiatan', description: 'AET', startDate: '2026-01-21T01:00:00+07:00', endDate: '2026-01-20T01:00:00+07:00' };
    assert.equal((await app.inject({ method: 'POST', url: '/v1/admin/events', headers, payload: invalidEvent })).statusCode, 400);
    const member = await app.inject({ method: 'POST', url: '/v1/admin/team', headers, payload: { name: 'Nama terverifikasi', position: 'Pengurus', order: 2, socials: { website: 'https://pcr.ac.id' } } });
    assert.equal(member.statusCode, 201, member.body);
    const id = member.json().id;
    assert.equal((await app.inject({ method: 'PATCH', url: `/v1/admin/team/${id}`, headers, payload: { order: 1 } })).json().order, 1);
  });
});

test('upload requires authorization, matching decoded image bytes, and configured persistent storage', async () => {
  await fixture(async app => {
    assert.equal((await app.inject({ method: 'POST', url: '/v1/uploads', headers: { origin, 'content-type': 'image/png' }, payload: Buffer.from('not an image') })).statusCode, 401);
    const cookie = await login(app);
    const response = await app.inject({ method: 'POST', url: '/v1/uploads', headers: { origin, cookie, 'content-type': 'image/png' }, payload: Buffer.from('not an image') });
    assert.equal(response.statusCode, 415, response.body);
    const sharp = (await import('sharp')).default;
    const validPng = await sharp({ create: { width: 1, height: 1, channels: 3, background: '#0056d2' } }).png().toBuffer();
    assert.equal((await app.inject({ method: 'POST', url: '/v1/uploads', headers: { origin, cookie, 'content-type': 'image/png' }, payload: validPng })).statusCode, 503);
    await assert.rejects(validateDecodedImage(validPng, 'image/jpeg'), /tipe berkas/);
    await assert.rejects(validateDecodedImage(validPng.subarray(0, 30), 'image/png'), /rusak/);
  });
});

test('login has an IP abuse limit without relying on spoofed forwarding headers', async () => {
  await fixture(async app => {
    const urls = ['/v1/auth/login', '/v1/auth/%6cogin', '/v1/auth/lo%67in', '/v1/auth/login', '/v1/auth/login'];
    for (let i = 0; i < 5; i++) {
      const result = await app.inject({ method: 'POST', url: urls[i], headers: { origin, 'x-forwarded-for': `203.0.113.${i}` }, payload: { username: 'operator', password: 'wrong' } });
      assert.equal(result.statusCode, 401);
    }
    assert.equal((await app.inject({ method: 'POST', url: '/v1/auth/login', headers: { origin }, payload: { username: 'operator', password } })).statusCode, 429);
  });
});

test('rate-limit windows reset after elapsed time and never permit the extra request', () => {
  let time = 0;
  const limiter = new RateLimiter(() => time);
  limiter.take('user', 1, 1000);
  assert.throws(() => limiter.take('user', 1, 1000), /Terlalu banyak/);
  time = 1001;
  assert.doesNotThrow(() => limiter.take('user', 1, 1000));
});

test('static rebuild hook triggers in production for team changes and published content mutations, but skips drafts', async () => {
  const hookUrl = 'https://hooks.vercel.invalid/deploy-token';
  const devCalls: string[] = [];
  await fixture(async app => {
    const cookie = await login(app), headers = { origin, cookie };
    const created = await app.inject({ method: 'POST', url: '/v1/admin/news', headers, payload: { ...news, published: true } });
    assert.equal(created.statusCode, 201);
    const team = await app.inject({ method: 'POST', url: '/v1/admin/team', headers, payload: { name: 'Pengurus Dev', position: 'Ketua' } });
    assert.equal(team.statusCode, 201);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(devCalls.length, 0);
  }, { production: false, rebuildHook: hookUrl, rebuildFetcher: async input => { devCalls.push(String(input)); return new Response(null, { status: 200 }); } });

  const prodCalls: { url: string; method?: string }[] = [];
  let localDeployTriggers = 0;
  let localDeployClosed = false;
  await fixture(async app => {
    const cookie = await login(app), headers = { origin, cookie };
    const flush = () => new Promise(resolve => setImmediate(resolve));

    // Team mutations affect pre-rendered /team/ -> triggers rebuild (create=1, update=2, delete=3)
    const team = await app.inject({ method: 'POST', url: '/v1/admin/team', headers, payload: { name: 'Pengurus', position: 'Ketua' } });
    assert.equal(team.statusCode, 201);
    const teamId = team.json().id;
    await flush();
    assert.equal(prodCalls.length, 1);
    assert.equal(localDeployTriggers, 1);
    await app.inject({ method: 'PATCH', url: `/v1/admin/team/${teamId}`, headers, payload: { position: 'Wakil Ketua' } });
    await flush();
    assert.equal(prodCalls.length, 2);
    assert.equal(localDeployTriggers, 2);
    await app.inject({ method: 'DELETE', url: `/v1/admin/team/${teamId}`, headers });
    await flush();
    assert.equal(prodCalls.length, 3);
    assert.equal(localDeployTriggers, 3);

    // Draft news creation, editing, and deleting -> no rebuild
    const draft = await app.inject({ method: 'POST', url: '/v1/admin/news', headers, payload: { ...news, published: false } });
    assert.equal(draft.statusCode, 201);
    const draftId = draft.json().id;
    await app.inject({ method: 'PATCH', url: `/v1/admin/news/${draftId}`, headers, payload: { slug: 'draft-baru', title: 'Draft Diperbarui' } });
    const disposableDraft = await app.inject({ method: 'POST', url: '/v1/admin/news', headers, payload: { ...news, slug: 'draft-hapus', published: false } });
    await app.inject({ method: 'DELETE', url: `/v1/admin/news/${disposableDraft.json().id}`, headers });
    await flush();
    assert.equal(prodCalls.length, 3);
    assert.equal(localDeployTriggers, 3);

    // Publishing the draft news -> triggers rebuild (4)
    await app.inject({ method: 'PATCH', url: `/v1/admin/news/${draftId}`, headers, payload: { published: true } });
    await flush();
    assert.equal(prodCalls.length, 4);
    assert.equal(localDeployTriggers, 4);

    // Editing title/content of published news without slug change -> triggers rebuild (5)
    await app.inject({ method: 'PATCH', url: `/v1/admin/news/${draftId}`, headers, payload: { title: 'Judul Diperbarui' } });
    await flush();
    assert.equal(prodCalls.length, 5);
    assert.equal(localDeployTriggers, 5);

    // Changing slug on published news -> triggers rebuild (6)
    await app.inject({ method: 'PATCH', url: `/v1/admin/news/${draftId}`, headers, payload: { slug: 'slug-berubah' } });
    await flush();
    assert.equal(prodCalls.length, 6);
    assert.equal(localDeployTriggers, 6);

    // Creating directly published news -> triggers rebuild (7)
    const publishedNews = await app.inject({ method: 'POST', url: '/v1/admin/news', headers, payload: { ...news, slug: 'terbit-langsung', published: true } });
    assert.equal(publishedNews.statusCode, 201);
    await flush();
    assert.equal(prodCalls.length, 7);
    assert.equal(localDeployTriggers, 7);

    // Deleting published news -> triggers rebuild (8)
    await app.inject({ method: 'DELETE', url: `/v1/admin/news/${publishedNews.json().id}`, headers });
    await flush();
    assert.equal(prodCalls.length, 8);
    assert.equal(localDeployTriggers, 8);

    // Published event lifecycle: create published (9), edit title/location (10), unpublish (11)
    const event = await app.inject({ method: 'POST', url: '/v1/admin/events', headers, payload: { title: 'Seminar AET', description: 'Acara', startDate: '2026-11-20T09:00:00+07:00', published: true } });
    assert.equal(event.statusCode, 201);
    const eventId = event.json().id;
    await flush();
    assert.equal(prodCalls.length, 9);
    assert.equal(localDeployTriggers, 9);
    await app.inject({ method: 'PATCH', url: `/v1/admin/events/${eventId}`, headers, payload: { title: 'Seminar AET Update', location: 'Auditorium PCR' } });
    await flush();
    assert.equal(prodCalls.length, 10);
    assert.equal(localDeployTriggers, 10);
    await app.inject({ method: 'PATCH', url: `/v1/admin/events/${eventId}`, headers, payload: { published: false } });
    await flush();
    assert.equal(prodCalls.length, 11);
    assert.equal(localDeployTriggers, 11);
    // Deleting now-draft event -> no rebuild
    await app.inject({ method: 'DELETE', url: `/v1/admin/events/${eventId}`, headers });
    await flush();
    assert.equal(prodCalls.length, 11);
    assert.equal(localDeployTriggers, 11);

    assert.ok(prodCalls.every(call => call.url === hookUrl && call.method === 'POST'));
  }, {
    production: true,
    rebuildHook: hookUrl,
    rebuildFetcher: async (input, init) => { prodCalls.push({ url: String(input), method: init?.method }); return new Response(null, { status: 200 }); },
    staticDeploy: {
      trigger() { localDeployTriggers += 1; },
      close() { localDeployClosed = true; },
    },
  });
  assert.equal(localDeployClosed, true);
});

test('API serves /robots.txt and emits X-Robots-Tag: noindex, nofollow across success, error, and SSE responses', async () => {
  const provider: AiProvider = {
    async *stream() { yield 'ok'; },
    async complete() { return 'ok'; },
  };
  await fixture(async app => {
    const robots = await app.inject({ method: 'GET', url: '/robots.txt' });
    assert.equal(robots.statusCode, 200);
    assert.match(String(robots.headers['content-type']), /^text\/plain;\s*charset=utf-8/i);
    assert.equal(robots.body, 'User-agent: *\nDisallow: /\n');
    assert.equal(robots.headers['x-robots-tag'], 'noindex, nofollow');

    const health = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(health.statusCode, 200);
    assert.equal(health.headers['x-robots-tag'], 'noindex, nofollow');

    const rootNotFound = await app.inject({ method: 'GET', url: '/' });
    assert.equal(rootNotFound.statusCode, 404);
    assert.equal(rootNotFound.headers['x-robots-tag'], 'noindex, nofollow');

    const corsDenied = await app.inject({ method: 'GET', url: '/v1/news', headers: { origin: 'https://attacker.invalid' } });
    assert.equal(corsDenied.statusCode, 403);
    assert.equal(corsDenied.headers['x-robots-tag'], 'noindex, nofollow');
    assert.equal(corsDenied.headers['x-content-type-options'], 'nosniff');

    const unauthorized = await app.inject({ method: 'GET', url: '/v1/admin/news' });
    assert.equal(unauthorized.statusCode, 401);
    assert.equal(unauthorized.headers['x-robots-tag'], 'noindex, nofollow');

    const chatStream = await app.inject({
      method: 'POST',
      url: '/v1/chat',
      headers: { origin },
      payload: { persona: 'daily', effort: 'fast', messages: [{ role: 'user', content: 'Halo' }] },
    });
    assert.equal(chatStream.statusCode, 200);
    assert.equal(chatStream.headers['x-robots-tag'], 'noindex, nofollow');
    assert.equal(chatStream.headers['cache-control'], 'no-store, no-transform');
  }, { aiProvider: provider });
});

test('API maps database unavailability errors to 503, logs 500s safely without leaking details, and configures bounded pg timeouts', async () => {
  const poolConfig = buildPgPoolConfig('postgresql://postgres:postgres@localhost:5432/aet_ai');
  assert.equal(poolConfig.max, 10);
  assert.equal(poolConfig.connectionTimeoutMillis, 5_000);
  assert.equal(poolConfig.idleTimeoutMillis, 30_000);
  assert.equal(poolConfig.statement_timeout, 15_000);
  assert.equal(poolConfig.query_timeout, 15_000);

  await fixture(async (app, repository) => {
    const loggedErrors: Record<string, unknown>[] = [];
    app.log.error = ((obj: unknown) => {
      if (obj && typeof obj === 'object') loggedErrors.push(obj as Record<string, unknown>);
    }) as typeof app.log.error;

    const dbErrors: unknown[] = [
      Object.assign(new Error("Can't reach database server"), { code: 'P1001' }),
      Object.assign(new Error('Database timeout'), { code: 'P1002' }),
      Object.assign(new Error('Pool timeout'), { code: 'P2024' }),
      Object.assign(new Error('Driver unreachable'), {
        code: 'P2010',
        meta: { driverAdapterError: { cause: { kind: 'DatabaseNotReachable' } } },
      }),
      new Error('timeout exceeded when trying to connect'),
    ];
    for (const simulated of dbErrors) {
      repository.list = async () => { throw simulated; };
      const res = await app.inject({ method: 'GET', url: '/v1/news' });
      assert.equal(res.statusCode, 503);
      assert.equal(res.json().error.code, 'DATABASE_UNAVAILABLE');
      assert.equal(res.headers['x-robots-tag'], 'noindex, nofollow');
    }

    repository.getAiSettings = async () => {
      throw Object.assign(new Error('Pool timeout'), { code: 'P2024' });
    };
    const chatDbDown = await app.inject({
      method: 'POST',
      url: '/v1/chat',
      headers: { origin },
      payload: { persona: 'daily', effort: 'fast', messages: [{ role: 'user', content: 'Halo' }] },
    });
    assert.equal(chatDbDown.statusCode, 503);
    assert.equal(chatDbDown.json().error.code, 'DATABASE_UNAVAILABLE');
    assert.equal(chatDbDown.headers['x-robots-tag'], 'noindex, nofollow');

    repository.list = async () => { throw new Error('secret-db-password-must-not-leak'); };
    const unhandled = await app.inject({ method: 'GET', url: '/v1/events' });
    assert.equal(unhandled.statusCode, 500);
    assert.equal(unhandled.json().error.code, 'INTERNAL_ERROR');
    assert.equal(unhandled.headers['x-robots-tag'], 'noindex, nofollow');
    assert.doesNotMatch(unhandled.body, /secret-db-password-must-not-leak/);

    const lastLog = loggedErrors.at(-1);
    assert.equal(lastLog?.event, 'unhandled_api_error');
    assert.equal(lastLog?.method, 'GET');
    assert.equal(lastLog?.route, '/v1/events');
    assert.equal(lastLog?.errorName, 'Error');
    assert.doesNotMatch(JSON.stringify(loggedErrors), /secret-db-password-must-not-leak/);
  });
});
