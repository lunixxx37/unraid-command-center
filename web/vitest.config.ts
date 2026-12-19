// Unit tests of the web app (npm test). Tests live in src/**/__tests__/*.test.ts(x).
// Default environment is node; a test that needs a DOM declares `// @vitest-environment jsdom` in its first line.
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    include: ['src/**/__tests__/**/*.test.{ts,tsx}'],
    environment: 'node',
    // CSS is stubbed by default; tests read tokens.css as text (?raw) to compare token lists
    css: { include: [/tokens\.css/] },
  },
});
