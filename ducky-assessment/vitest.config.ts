import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 20000,
    hookTimeout: 10000,
    reporters: ['verbose'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/index.ts', 'src/daemon.ts'],
    },
  },
  resolve: {
    // Handle the .js extension that TypeScript CommonJS output uses in imports
    extensions: ['.ts', '.js'],
  },
});
