import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { createApp } from './app.js';
import { loadAppConfig } from './config.js';
import { closePool, getPool } from './db/pool.js';

export const SEAT_CUE_SERVICE = 'seatcue-api';

const isMain =
  Boolean(process.argv[1]) &&
  pathToFileURL(path.resolve(process.argv[1]!)).href === import.meta.url;

if (isMain) {
  const config = loadAppConfig();
  const pool = getPool();
  const app = createApp({ pool });

  const server = app.listen(config.port, () => {
    console.info(`SeatCue API listening on port ${config.port}`);
  });

  const shutdown = async () => {
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });
}
