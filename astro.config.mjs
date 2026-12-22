import { defineConfig } from 'astro/config';
import icon from 'astro-icon';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import { readdir, readFile } from 'fs/promises';
import { fileURLToPath } from 'url';

const INLINE_SCRIPT = /<script\b(?![^>]*\ssrc=)[^>]*>\s*[^\s<]/i;

function forbidInlineScripts() {
  return {
    name: 'awesomeb:forbid-inline-scripts',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        const root = fileURLToPath(dir);
        const files = (await readdir(root, { recursive: true })).filter((f) => f.endsWith('.html'));
        for (const file of files) {
          if (INLINE_SCRIPT.test(await readFile(path.join(root, file), 'utf8'))) {
            throw new Error(`${file} has an inline script, which the CSP in Base.astro blocks`);
          }
        }
      },
    },
  };
}

export default defineConfig({
  integrations: [icon({ iconDir: 'src/renderer/icons' }), forbidInlineScripts()],

  output: 'static',
  srcDir: 'src/renderer',
  outDir: 'dist-electron/renderer',

  build: {
    assetsPrefix: '../',
  },

  vite: {
    plugins: [tailwindcss()],
    build: {
      assetsInlineLimit: (file) => (/\.[cm]?[jt]s$|\.astro/.test(file) ? false : undefined),
    },
    resolve: {
      alias: {
        '@': path.resolve('src/main'),
        '~': path.resolve('src/shared'),
        '#': path.resolve('src/renderer'),
        '@preload': './src/preload',
        '@renderer': './src/renderer',
      },
    },
  },

  devToolbar: {
    enabled: false,
  },
});
