import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/{unit,fuzz}/**/*.test.ts'],
    setupFiles: ['tests/fuzz/setup.ts'],
  },
});
