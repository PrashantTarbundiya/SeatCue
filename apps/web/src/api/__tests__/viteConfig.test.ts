// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';

describe('Vite /api proxy configuration', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('configures server.proxy and preview.proxy for /api targeting localhost:4000 by default', async () => {
    vi.resetModules();
    const { default: viteConfig } = await import('../../../vite.config.ts');

    expect(viteConfig.server?.proxy).toEqual({
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true
      }
    });
    expect(viteConfig.preview?.proxy).toEqual({
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true
      }
    });
  });

  it('supports overriding proxy target via VITE_API_PROXY_TARGET', async () => {
    vi.stubEnv('VITE_API_PROXY_TARGET', 'http://127.0.0.1:4100');
    vi.resetModules();
    const { default: viteConfig } = await import('../../../vite.config.ts');

    expect(viteConfig.server?.proxy).toEqual({
      '/api': {
        target: 'http://127.0.0.1:4100',
        changeOrigin: true
      }
    });
    expect(viteConfig.preview?.proxy).toEqual({
      '/api': {
        target: 'http://127.0.0.1:4100',
        changeOrigin: true
      }
    });
  });
});
