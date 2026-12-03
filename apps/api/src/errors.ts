export class ApiError extends Error {
  constructor(public statusCode: number, public code: string, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

const DB_UNAVAILABLE_CODES = new Set([
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  'P2024',
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EPIPE',
  '53300',
  '57P01',
  '57P02',
  '57P03',
  '57014',
]);

const DB_UNAVAILABLE_DRIVER_KINDS = new Set([
  'DatabaseNotReachable',
  'ConnectionClosed',
  'SocketTimeout',
  'TooManyConnections',
]);

const DB_UNAVAILABLE_MESSAGE_PATTERN = /^(?:timeout exceeded when trying to connect|Connection terminated(?: due to connection timeout| unexpectedly)?|timeout expired|Query read timeout)$/i;

type ErrorShape = {
  name?: unknown;
  code?: unknown;
  message?: unknown;
  meta?: {
    code?: unknown;
    driverAdapterError?: {
      cause?: {
        kind?: unknown;
        code?: unknown;
        originalCode?: unknown;
      };
    };
  };
};

export function extractErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const record = error as ErrorShape;
  if (typeof record.code === 'string' && record.code) return record.code;
  const cause = record.meta?.driverAdapterError?.cause;
  if (typeof cause?.originalCode === 'string' && cause.originalCode) return cause.originalCode;
  if (typeof cause?.code === 'string' && cause.code) return cause.code;
  if (typeof record.meta?.code === 'string' && record.meta.code) return record.meta.code;
  if (typeof cause?.kind === 'string' && cause.kind) return cause.kind;
  return undefined;
}

export function isDatabaseUnavailableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as ErrorShape;
  if (record.name === 'PrismaClientInitializationError') return true;
  if (typeof record.code === 'string' && DB_UNAVAILABLE_CODES.has(record.code)) return true;
  const cause = record.meta?.driverAdapterError?.cause;
  if (typeof cause?.kind === 'string' && DB_UNAVAILABLE_DRIVER_KINDS.has(cause.kind)) return true;
  if (typeof cause?.originalCode === 'string' && DB_UNAVAILABLE_CODES.has(cause.originalCode)) return true;
  if (typeof cause?.code === 'string' && DB_UNAVAILABLE_CODES.has(cause.code)) return true;
  if (typeof record.meta?.code === 'string' && DB_UNAVAILABLE_CODES.has(record.meta.code)) return true;
  if (typeof record.message === 'string') {
    if (DB_UNAVAILABLE_MESSAGE_PATTERN.test(record.message.trim())) return true;
    if (/Can't reach database server|Timed out fetching a new connection/i.test(record.message)) return true;
  }
  return false;
}
