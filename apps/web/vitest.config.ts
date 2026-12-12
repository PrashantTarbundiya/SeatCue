import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    // Bound concurrent DOM instances on machines that also run the API and browser.
    minWorkers: 1,
    maxWorkers: 3,
    globals: false,
    setupFiles: ['./src/test-setup.ts']
  }
});
