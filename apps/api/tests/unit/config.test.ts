import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  loadAppConfig,
  parseCorsOrigin,
  parseHost,
  parseTrustProxy
} from '../../src/config.js';

describe('App configuration, CORS, HOST, and TRUST_PROXY parsing', () => {
  const originalCorsOrigin = process.env.CORS_ORIGIN;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalHost = process.env.HOST;
  const originalTrustProxy = process.env.TRUST_PROXY;

  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();

    if (originalCorsOrigin === undefined) {
      delete process.env.CORS_ORIGIN;
    } else {
      process.env.CORS_ORIGIN = originalCorsOrigin;
    }
    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
    if (originalHost === undefined) {
      delete process.env.HOST;
    } else {
      process.env.HOST = originalHost;
    }
    if (originalTrustProxy === undefined) {
      delete process.env.TRUST_PROXY;
    } else {
      process.env.TRUST_PROXY = originalTrustProxy;
    }
  });

  it('normalizes single and multi-origin CORS values, strips trailing slashes, and rejects empty sets', () => {
    expect(parseCorsOrigin(undefined)).toBe('http://localhost:5173');
    expect(parseCorsOrigin('http://localhost:5173/')).toBe('http://localhost:5173');
    expect(parseCorsOrigin(' http://localhost:5173/// , ')).toBe('http://localhost:5173');
    expect(
      parseCorsOrigin(' http://localhost:5173/ , , http://127.0.0.1:5173/// , http://localhost:5173 ')
    ).toEqual(['http://localhost:5173', 'http://127.0.0.1:5173']);

    expect(() => parseCorsOrigin('')).toThrow(/CORS_ORIGIN/i);
    expect(() => parseCorsOrigin('   ')).toThrow(/CORS_ORIGIN/i);
    expect(() => parseCorsOrigin(' , , ')).toThrow(/CORS_ORIGIN/i);
    expect(() => parseCorsOrigin(' / , /// ')).toThrow(/CORS_ORIGIN/i);
  });

  it('loads comma-separated CORS_ORIGIN into AppConfig', () => {
    process.env.JWT_SECRET = 'test-jwt-secret-at-least-32-characters-long';
    process.env.CORS_ORIGIN = 'http://localhost:5173/, http://127.0.0.1:5173/';

    const config = loadAppConfig();
    expect(config.corsOrigin).toEqual(['http://localhost:5173', 'http://127.0.0.1:5173']);
  });

  it('defaults HOST to undefined for dual-stack binding and trims explicit hosts', () => {
    expect(parseHost(undefined)).toBeUndefined();
    expect(parseHost('')).toBeUndefined();
    expect(parseHost('   ')).toBeUndefined();
    expect(parseHost(' 0.0.0.0 ')).toBe('0.0.0.0');
    expect(parseHost(' 127.0.0.1 ')).toBe('127.0.0.1');
    expect(parseHost('::')).toBe('::');

    process.env.JWT_SECRET = 'test-jwt-secret-at-least-32-characters-long';
    delete process.env.HOST;
    expect(loadAppConfig().host).toBeUndefined();

    process.env.HOST = '   ';
    expect(loadAppConfig().host).toBeUndefined();

    process.env.HOST = ' 0.0.0.0 ';
    expect(loadAppConfig().host).toBe('0.0.0.0');

    process.env.HOST = ' 127.0.0.1 ';
    expect(loadAppConfig().host).toBe('127.0.0.1');
  });

  it('parses TRUST_PROXY booleans, hop counts, and subnets while rejecting invalid numbers', () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('')).toBe(false);
    expect(parseTrustProxy('   ')).toBe(false);
    expect(parseTrustProxy('false')).toBe(false);
    expect(parseTrustProxy('FALSE')).toBe(false);
    expect(parseTrustProxy('true')).toBe(true);
    expect(parseTrustProxy('TRUE')).toBe(true);
    expect(parseTrustProxy('1')).toBe(1);
    expect(parseTrustProxy(' 2 ')).toBe(2);
    expect(parseTrustProxy('10.0.0.0/8, 172.16.0.0/12')).toBe('10.0.0.0/8, 172.16.0.0/12');
    expect(parseTrustProxy(' loopback , uniquelocal ')).toBe('loopback, uniquelocal');

    expect(() => parseTrustProxy('0')).toThrow(/TRUST_PROXY/i);
    expect(() => parseTrustProxy('-1')).toThrow(/TRUST_PROXY/i);
    expect(() => parseTrustProxy('1.5')).toThrow(/TRUST_PROXY/i);
    expect(() => parseTrustProxy(' , ')).toThrow(/TRUST_PROXY/i);

    process.env.JWT_SECRET = 'test-jwt-secret-at-least-32-characters-long';
    delete process.env.TRUST_PROXY;
    expect(loadAppConfig().trustProxy).toBe(false);

    process.env.TRUST_PROXY = '1';
    expect(loadAppConfig().trustProxy).toBe(1);

    expect(loadAppConfig({ trustProxy: '10.0.0.0/8' }).trustProxy).toBe('10.0.0.0/8');
  });

  it('handles missing .env files gracefully when environment variables are injected directly', async () => {
    vi.resetModules();
    vi.spyOn(fs, 'existsSync').mockReturnValue(false);

    process.env.JWT_SECRET = 'injected-container-jwt-secret-32-chars';
    process.env.HOST = '0.0.0.0';
    process.env.TRUST_PROXY = '1';

    const { loadAppConfig: freshLoadAppConfig } = await import('../../src/config.js');
    const config = freshLoadAppConfig();

    expect(config.jwtSecret).toBe('injected-container-jwt-secret-32-chars');
    expect(config.host).toBe('0.0.0.0');
    expect(config.trustProxy).toBe(1);
  });
});
