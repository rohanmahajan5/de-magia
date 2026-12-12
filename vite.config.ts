import { defineConfig } from 'vite';
import { readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const labDir = resolve(__dirname, 'lab');
const labPages = existsSync(labDir)
  ? readdirSync(labDir).filter((d) => existsSync(resolve(labDir, d, 'index.html')))
  : [];

export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        ...Object.fromEntries(labPages.map((d) => [`lab-${d}`, resolve(labDir, d, 'index.html')])),
      },
    },
  },
});
