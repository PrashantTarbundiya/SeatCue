import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createApp } from './app.js';
import { loadAppConfig } from './config.js';
import { closePool, getPool } from './db/pool.js';
import { defaultLogger, type AppLogger } from './middleware/errorHandler.js';

export { SEAT_CUE_SERVICE } from './routes/healthRoutes.js';

export interface ShutdownServer {
  close(callback?: (err?: Error) => void): unknown;
  closeIdleConnections?: () => void;
}

export interface GracefulShutdownDeps {
  server: ShutdownServer;
  closePool: () => Promise<void>;
  exit?: (code: number) => void;
  logger?: Pick<AppLogger, 'error'>;
  timeoutMs?: number;
}

/**
 * Builds an idempotent shutdown handler that stops accepting new connections,
 * closes idle keep-alive sockets, drains the database pool safely, and arms an
 * unref'd forced-exit timer so stalled sockets never hang SIGTERM.
 */
export function createGracefulShutdown({
  server,
  closePool: closeDbPool,
  exit = (code: number) => process.exit(code),
  logger = defaultLogger,
  timeoutMs = 5000
}: GracefulShutdownDeps): () => void {
  let shuttingDown = false;

  return () => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;

    const forceTimer = setTimeout(() => {
      logger.error('Forced API shutdown after timeout');
      exit(1);
    }, timeoutMs);
    forceTimer.unref();

    server.close(async (closeErr) => {
      let exitCode = 0;
      if (closeErr) {
        exitCode = 1;
        logger.error('Error while closing HTTP server', {
          errorName: closeErr.name
        });
      }

      try {
        await closeDbPool();
      } catch (error: unknown) {
        exitCode = 1;
        logger.error('Error while closing PostgreSQL pool', {
          errorName: error instanceof Error ? error.name : 'UnknownError'
        });
      } finally {
        clearTimeout(forceTimer);
        exit(exitCode);
      }
    });

    server.closeIdleConnections?.();
  };
}

const isMain =
  Boolean(process.argv[1]) &&
  pathToFileURL(path.resolve(process.argv[1]!)).href === import.meta.url;

if (isMain) {
  const config = loadAppConfig();
  const pool = getPool();
  const app = createApp({ pool });

  const onListening = () => {
    const hostSuffix = config.host ? ` (${config.host})` : '';
    console.info(`SeatCue API listening on port ${config.port}${hostSuffix}`);
  };

  const server = config.host
    ? app.listen(config.port, config.host, onListening)
    : app.listen(config.port, onListening);

  const shutdown = createGracefulShutdown({ server, closePool });

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
