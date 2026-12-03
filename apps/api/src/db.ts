import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

export function buildPgPoolConfig(databaseUrl: string) {
  return {
    connectionString: databaseUrl,
    max: 10,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 15_000,
    query_timeout: 15_000,
    keepAlive: true,
  } as const;
}

function logPgError(kind: 'pool' | 'connection', error: Error): void {
  const code = (error as { code?: unknown }).code;
  console.warn(JSON.stringify({
    event: 'pg_error',
    kind,
    name: error.name,
    ...(typeof code === 'string' ? { code } : {}),
  }));
}

export type PrismaClientOptions = {
  onPoolError?: (error: Error) => void;
  onConnectionError?: (error: Error) => void;
};

/** Native pg adapter keeps query execution on PostgreSQL, with no local SQLite fallback. */
export function createPrismaClient(databaseUrl: string, options: PrismaClientOptions = {}) {
  return new PrismaClient({
    adapter: new PrismaPg(
      { ...buildPgPoolConfig(databaseUrl) },
      {
        onPoolError: options.onPoolError ?? (error => logPgError('pool', error)),
        onConnectionError: options.onConnectionError ?? (error => logPgError('connection', error)),
      },
    ),
  });
}
