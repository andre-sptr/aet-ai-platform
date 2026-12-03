import http from 'node:http';
import https from 'node:https';
import {
  EventSchema,
  NewsSchema,
  TeamMemberSchema,
  type Event as AetEvent,
  type News,
  type TeamMember,
} from '@aet/contracts';

const DEFAULT_API_BASE = 'http://localhost:4000';
const MAX_RESPONSE_BYTES = 5_000_000;
const ATTEMPT_TIMEOUT_MS = 3_000;
const TOTAL_DEADLINE_MS = 6_000;

const newsCollectionSchema = NewsSchema.array();
const eventCollectionSchema = EventSchema.array();
const teamCollectionSchema = TeamMemberSchema.array();

export interface BuildCollectionResult<T> {
  ok: boolean;
  items: T[];
  fetchedAt: number;
}

export interface FetchCollectionOptions {
  apiBase?: string;
  fetcher?: typeof fetch;
  wait?: (milliseconds: number) => Promise<void>;
}

/** Validates and normalizes the public API base URL for build-time pre-rendering. */
export function getBuildApiBase(rawValue = process.env.NEXT_PUBLIC_API_BASE_URL): string | null {
  const trimmed = (rawValue?.trim() || DEFAULT_API_BASE).replace(/\/$/, '');
  try {
    const url = new URL(trimmed);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

function defaultWait(milliseconds: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

/** Performs an HTTP(S) GET via Node builtins so Next.js `output: 'export'` never sees `revalidate: 0` or reads `.next/cache`. */
function requestTextViaNode(urlString: string, timeoutMs: number): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const url = new URL(urlString);
    const transport = url.protocol === 'https:' ? https : http;
    let settled = false;
    const finish = (err?: unknown, value?: { status: number; text: string }) => {
      if (settled) return;
      settled = true;
      if (err !== undefined) reject(err);
      else resolve(value!);
    };

    const req = transport.request(
      url,
      {
        method: 'GET',
        headers: { accept: 'application/json' },
      },
      res => {
        const status = res.statusCode ?? 500;
        if (status < 200 || status >= 300) {
          res.resume();
          finish(undefined, { status, text: '' });
          return;
        }
        const chunks: Buffer[] = [];
        let totalBytes = 0;
        res.on('data', (chunk: Buffer) => {
          totalBytes += chunk.length;
          if (totalBytes > MAX_RESPONSE_BYTES) {
            req.destroy(new Error(`Response exceeded ${MAX_RESPONSE_BYTES} bytes.`));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          finish(undefined, { status, text: Buffer.concat(chunks).toString('utf8') });
        });
        res.on('error', err => finish(err));
      },
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Request timed out after ${timeoutMs}ms.`));
    });
    req.on('error', err => finish(err));
    req.end();
  });
}

async function requestTextWithFetcher(
  fetcher: typeof fetch,
  urlString: string,
  timeoutMs: number,
): Promise<{ status: number; text: string }> {
  const response = await fetcher(urlString, {
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'manual',
  });
  if (response.status < 200 || response.status >= 300) {
    await response.body?.cancel();
    return { status: response.status, text: '' };
  }
  const text = await response.text();
  if (text.length > MAX_RESPONSE_BYTES) {
    throw new Error(`Response exceeded ${MAX_RESPONSE_BYTES} bytes.`);
  }
  return { status: response.status, text };
}

/** Fetches and validates a public collection with bounded retries and safe offline fallback. */
export async function fetchBuildCollection<T>(
  path: string,
  schema: { parse: (value: unknown) => T[] },
  options: FetchCollectionOptions = {},
): Promise<BuildCollectionResult<T>> {
  const base = getBuildApiBase(options.apiBase);
  if (!base) {
    console.warn(`[public-data] Skipping build pre-render for ${path}: invalid NEXT_PUBLIC_API_BASE_URL.`);
    return { ok: false, items: [], fetchedAt: Date.now() };
  }

  const wait = options.wait ?? defaultWait;
  const deadline = Date.now() + TOTAL_DEADLINE_MS;
  let lastError: unknown = new Error(`${path} could not be requested.`);

  for (let attempt = 0; attempt < 2; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    const timeoutMs = Math.min(ATTEMPT_TIMEOUT_MS, remaining);
    let reply: { status: number; text: string } | undefined;
    try {
      reply = options.fetcher
        ? await requestTextWithFetcher(options.fetcher, `${base}${path}`, timeoutMs)
        : await requestTextViaNode(`${base}${path}`, timeoutMs);
    } catch (error) {
      lastError = error;
    }

    if (reply) {
      if (reply.status < 500) {
        if (reply.status < 200 || reply.status >= 300) {
          console.warn(`[public-data] Failed build pre-render for ${path}: HTTP ${reply.status}.`);
          return { ok: false, items: [], fetchedAt: Date.now() };
        }
        try {
          const parsed = schema.parse(JSON.parse(reply.text));
          return { ok: true, items: parsed, fetchedAt: Date.now() };
        } catch (error) {
          console.warn(
            `[public-data] Invalid payload for ${path}: ${error instanceof Error ? error.message : 'parse error'}.`,
          );
          return { ok: false, items: [], fetchedAt: Date.now() };
        }
      }
      lastError = new Error(`HTTP ${reply.status}`);
    }

    const pause = Math.min(150 * 2 ** attempt, deadline - Date.now());
    if (attempt < 1 && pause > 0) await wait(pause);
  }

  console.warn(
    `[public-data] Build pre-render fallback for ${path}: ${lastError instanceof Error ? lastError.message : 'unavailable'}.`,
  );
  return { ok: false, items: [], fetchedAt: Date.now() };
}

interface CollectionMemo<T> {
  resolved: BuildCollectionResult<T> | null;
  inFlight: Promise<BuildCollectionResult<T>> | null;
}

function createMemo<T>(): CollectionMemo<T> {
  return { resolved: null, inFlight: null };
}

async function memoizeSuccess<T>(
  memo: CollectionMemo<T>,
  loader: () => Promise<BuildCollectionResult<T>>,
): Promise<BuildCollectionResult<T>> {
  if (memo.resolved) return memo.resolved;
  if (!memo.inFlight) {
    memo.inFlight = loader()
      .then(result => {
        if (result.ok) memo.resolved = result;
        return result;
      })
      .finally(() => {
        memo.inFlight = null;
      });
  }
  return memo.inFlight;
}

const newsMemo = createMemo<News>();
const eventsMemo = createMemo<AetEvent>();
const teamMemo = createMemo<TeamMember>();

/** Clears per-process build-time caches (used in unit tests). */
export function resetBuildDataCache(): void {
  newsMemo.resolved = null;
  newsMemo.inFlight = null;
  eventsMemo.resolved = null;
  eventsMemo.inFlight = null;
  teamMemo.resolved = null;
  teamMemo.inFlight = null;
}

/** Fetches and memoizes all published news items for the current build process without sticky failures. */
export async function getPublishedNews(options?: FetchCollectionOptions): Promise<BuildCollectionResult<News>> {
  const load = async () => {
    const result = await fetchBuildCollection('/v1/news', newsCollectionSchema, options);
    return { ok: result.ok, items: result.items.filter(item => item.published === true), fetchedAt: result.fetchedAt };
  };
  if (options) return load();
  return memoizeSuccess(newsMemo, load);
}

/** Fetches and memoizes all published events for the current build process without sticky failures. */
export async function getPublishedEvents(options?: FetchCollectionOptions): Promise<BuildCollectionResult<AetEvent>> {
  const load = async () => {
    const result = await fetchBuildCollection('/v1/events', eventCollectionSchema, options);
    return { ok: result.ok, items: result.items.filter(item => item.published === true), fetchedAt: result.fetchedAt };
  };
  if (options) return load();
  return memoizeSuccess(eventsMemo, load);
}

/** Fetches and memoizes all public team members for the current build process without sticky failures. */
export async function getPublicTeam(options?: FetchCollectionOptions): Promise<BuildCollectionResult<TeamMember>> {
  const load = () => fetchBuildCollection('/v1/team', teamCollectionSchema, options);
  if (options) return load();
  return memoizeSuccess(teamMemo, load);
}

/** Looks up a single published news item by slug from the memoized build collection. */
export async function getPublishedNewsBySlug(
  slug: string,
  options?: FetchCollectionOptions,
): Promise<{ ok: boolean; item: News | null }> {
  const result = await getPublishedNews(options);
  return { ok: result.ok, item: result.items.find(item => item.slug === slug) ?? null };
}

/** Looks up a single published event item by ID from the memoized build collection. */
export async function getPublishedEventById(
  id: string,
  options?: FetchCollectionOptions,
): Promise<{ ok: boolean; item: AetEvent | null }> {
  const result = await getPublishedEvents(options);
  return { ok: result.ok, item: result.items.find(item => item.id === id) ?? null };
}
