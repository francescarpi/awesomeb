import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

const exclude = ['node_modules/**', '.git/**', '.opencode/**', '.claude/**', 'dist/**', 'docs/**'];

export default defineConfig({
  resolve: {
    alias: {
      '@': resolve('src/main'),
      '~': resolve('src/shared'),
      '#': resolve('src/renderer'),
      '@renderer': resolve('src/renderer'),
    },
  },
  test: {
    exclude,
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          setupFiles: ['vitest.setup.ts'],
          exclude: [...exclude, 'src/renderer/**'],
        },
      },
      {
        extends: true,
        test: {
          name: 'dom',
          setupFiles: ['vitest.setup.ts', 'vitest.setup.dom.ts'],
          include: ['src/renderer/**/*.{test,spec}.?(c|m)[jt]s?(x)'],
        },
      },
    ],
  },
});
