import { afterEach, describe, expect, it } from 'vitest';
import { loadAppConfig, parseCorsOrigin } from '../../src/config.js';

describe('App configuration and CORS origin normalization', () => {
  const originalCorsOrigin = process.env.CORS_ORIGIN;
  const originalJwtSecret = process.env.JWT_SECRET;

  afterEach(() => {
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
});
