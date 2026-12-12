import { afterEach, describe, expect, it, vi } from 'vitest';
import { Client } from 'pg';
import { buildPgConnectionConfig, createPool } from '../../src/db/pool.js';
import { createGracefulShutdown } from '../../src/index.js';

const ORIGINAL_DATABASE_SSL = process.env.DATABASE_SSL;

function restoreDatabaseSslEnv(): void {
  if (ORIGINAL_DATABASE_SSL === undefined) {
    delete process.env.DATABASE_SSL;
  } else {
    process.env.DATABASE_SSL = ORIGINAL_DATABASE_SSL;
  }
}

describe('Pool resiliency and graceful shutdown', () => {
  afterEach(() => {
    restoreDatabaseSslEnv();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('configures connectionTimeoutMillis and logs idle pool errors without leaking secrets', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const pool = createPool('postgresql://seatcue:super-secret-pass@127.0.0.1:5432/seatcue_test');

    try {
      const poolOptions = (pool as unknown as { options?: { connectionTimeoutMillis?: number } }).options;
      expect(poolOptions?.connectionTimeoutMillis).toBe(5000);
      expect(pool.listenerCount('error')).toBeGreaterThanOrEqual(1);

      const err = Object.assign(
        new Error('Connection terminated for postgresql://seatcue:super-secret-pass@127.0.0.1:5432/seatcue_test'),
        { code: '57P01' }
      );
      expect(() => pool.emit('error', err)).not.toThrow();

      expect(errorSpy).toHaveBeenCalledTimes(1);
      const loggedPayload = String(errorSpy.mock.calls[0]?.[0] ?? '');
      expect(loggedPayload).toContain('57P01');
      expect(loggedPayload).not.toContain('super-secret-pass');
      expect(loggedPayload).not.toContain('postgresql://');
    } finally {
      await pool.end();
    }
  });

  it('guards shutdown against repeat signals, closes idle connections, and catches closePool errors', async () => {
    let closeCallback: ((err?: Error) => void) | undefined;
    const server = {
      close: vi.fn((cb: (err?: Error) => void) => {
        closeCallback = cb;
      }),
      closeIdleConnections: vi.fn()
    };
    const closePoolMock = vi.fn().mockResolvedValue(undefined);
    const exitMock = vi.fn();
    const logger = { error: vi.fn() };

    const shutdown = createGracefulShutdown({
      server,
      closePool: closePoolMock,
      exit: exitMock,
      logger,
      timeoutMs: 5000
    });

    shutdown();
    shutdown();

    expect(server.close).toHaveBeenCalledTimes(1);
    expect(server.closeIdleConnections).toHaveBeenCalledTimes(1);

    closeCallback?.();
    await Promise.resolve();
    await Promise.resolve();

    expect(closePoolMock).toHaveBeenCalledTimes(1);
    expect(exitMock).toHaveBeenCalledTimes(1);
    expect(exitMock).toHaveBeenCalledWith(0);

    const failingClosePool = vi
      .fn()
      .mockRejectedValue(new Error('pool end failed postgresql://user:secret@host/db'));
    const failExit = vi.fn();
    const failLogger = { error: vi.fn() };
    const failShutdown = createGracefulShutdown({
      server: {
        close: (cb?: (err?: Error) => void) => cb?.(),
        closeIdleConnections: vi.fn()
      },
      closePool: failingClosePool,
      exit: failExit,
      logger: failLogger,
      timeoutMs: 5000
    });

    failShutdown();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(failLogger.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(failLogger.error.mock.calls)).not.toContain('secret');
    expect(failExit).toHaveBeenCalledWith(1);
  });

  it('forces exit via an unref-ed timer if keep-alive or active sockets hang shutdown', () => {
    vi.useFakeTimers();
    const unrefSpy = vi.fn();
    const fakeSetTimeout = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      fn: (...args: unknown[]) => void,
      ms?: number
    ) => {
      const handle = fakeSetTimeout(fn, ms);
      const originalUnref = handle.unref.bind(handle);
      handle.unref = () => {
        unrefSpy();
        return originalUnref();
      };
      return handle;
    }) as typeof setTimeout);

    const server = {
      close: vi.fn(),
      closeIdleConnections: vi.fn()
    };
    const exitMock = vi.fn();
    const logger = { error: vi.fn() };

    const shutdown = createGracefulShutdown({
      server,
      closePool: vi.fn().mockResolvedValue(undefined),
      exit: exitMock,
      logger,
      timeoutMs: 5000
    });

    shutdown();
    expect(unrefSpy).toHaveBeenCalledTimes(1);
    expect(exitMock).not.toHaveBeenCalled();

    vi.advanceTimersByTime(4999);
    expect(exitMock).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(exitMock).toHaveBeenCalledTimes(1);
    expect(exitMock).toHaveBeenCalledWith(1);
  });

  it('omits ssl for local hosts without explicit sslmode and for sslmode=disable', () => {
    process.env.DATABASE_SSL = 'true';

    for (const url of [
      'postgresql://seatcue:seatcue@localhost:5432/seatcue_dev',
      'postgresql://seatcue:seatcue@127.0.0.1:5432/seatcue_test',
      'postgresql://seatcue:seatcue@[::1]:5432/seatcue_dev',
      'postgresql://seatcue:seatcue@postgres:5432/seatcue_dev',
      'postgresql://postgres.ref:secret@db.example.supabase.co:5432/postgres?sslmode=disable',
      'postgresql://postgres.ref:secret@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=disable'
    ]) {
      const config = buildPgConnectionConfig(url);
      expect(config).toEqual({
        connectionString: url,
        connectionTimeoutMillis: 5000
      });
      expect('ssl' in config).toBe(false);
    }
  });

  it('enables ssl with rejectUnauthorized=false for Supabase hosts, DATABASE_SSL=true, and sslmode=require/no-verify', async () => {
    delete process.env.DATABASE_SSL;

    const supabaseUrls = [
      'postgresql://postgres:secret@db.fsteehhsmbygpsnabigm.supabase.co:5432/postgres',
      'postgresql://postgres.fsteehhsmbygpsnabigm:secret@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres',
      'postgresql://seatcue:seatcue@localhost:5432/seatcue_dev?sslmode=no-verify',
      'postgresql://seatcue:seatcue@localhost:5432/seatcue_dev?sslmode=require',
      'postgresql://postgres.fsteehhsmbygpsnabigm:secret@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require'
    ];

    for (const url of supabaseUrls) {
      const config = buildPgConnectionConfig(url);
      expect(config.connectionTimeoutMillis).toBe(5000);
      expect(config.ssl).toEqual({ rejectUnauthorized: false });

      const client = new Client(config);
      expect((client as unknown as { ssl?: unknown }).ssl).toEqual({ rejectUnauthorized: false });
      expect((client as unknown as { _connectionTimeoutMillis?: number })._connectionTimeoutMillis).toBe(
        5000
      );
    }

    const remoteUrl = 'postgresql://seatcue:secret@db.internal.example.com:5432/seatcue';
    expect(buildPgConnectionConfig(remoteUrl)).toEqual({
      connectionString: remoteUrl,
      connectionTimeoutMillis: 5000
    });

    process.env.DATABASE_SSL = 'true';
    expect(buildPgConnectionConfig(remoteUrl)).toEqual({
      connectionString: remoteUrl,
      connectionTimeoutMillis: 5000,
      ssl: { rejectUnauthorized: false }
    });

    const pool = createPool(
      'postgresql://postgres.fsteehhsmbygpsnabigm:secret@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require'
    );
    try {
      const poolOptions = (pool as unknown as {
        options?: { connectionTimeoutMillis?: number; ssl?: { rejectUnauthorized?: boolean } };
      }).options;
      expect(poolOptions?.connectionTimeoutMillis).toBe(5000);
      expect(poolOptions?.ssl).toEqual({ rejectUnauthorized: false });
    } finally {
      await pool.end();
    }
  });
});
