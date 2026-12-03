import { buildApp } from './app.js';
import { readBackendEnv } from './env.js';
import { extractErrorCode } from './errors.js';
import { createPrismaRepository, type Repository } from './repository.js';

function logProcessEvent(event: string, error: unknown): void {
  const name = error instanceof Error ? error.name : undefined;
  const code = extractErrorCode(error);
  console.error(JSON.stringify({
    event,
    ...(name ? { name } : {}),
    ...(code ? { code } : {}),
  }));
}

const env = readBackendEnv();
let repository: Repository = await createPrismaRepository(env.databaseUrl);
if (env.production) {
  try {
    await repository.ping();
  } catch (error) {
    logProcessEvent('startup_db_ping_failed', error);
  }
} else {
  try {
    await repository.ping();
  } catch {
    await repository.close?.().catch(() => {});
    const { createDevFallbackRepository, seedDevFallbackAdmin } = await import('./dev-repository.js');
    repository = createDevFallbackRepository();
    console.warn('PostgreSQL tidak tersedia; memakai penyimpanan in-memory development (data/legacy-content.json).');
    await seedDevFallbackAdmin(repository, { production: env.production });
  }
}
const app = await buildApp({ env, repository });
let shuttingDown = false;
const shutdown = (exitCode: number) => {
  if (shuttingDown) return;
  shuttingDown = true;
  const forceExit = setTimeout(() => process.exit(exitCode), 5_000);
  forceExit.unref();
  void app.close()
    .then(() => process.exit(exitCode))
    .catch(() => process.exit(exitCode || 1));
};
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => shutdown(0));
}
process.on('unhandledRejection', reason => {
  logProcessEvent('unhandled_rejection', reason);
});
process.on('uncaughtException', error => {
  logProcessEvent('uncaught_exception', error);
  shutdown(1);
});
await app.listen({ host: '0.0.0.0', port: env.port });
console.info(`AET API listening on port ${env.port}`);
