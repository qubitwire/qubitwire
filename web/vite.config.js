import { defineConfig } from 'vite';
import { resolve } from 'node:path';

const page = (p) => resolve(import.meta.dirname, p);
export default defineConfig({
  server: { port: 5298, proxy: { '/api': 'http://127.0.0.1:4298', '/feed.xml': 'http://127.0.0.1:4298' } },
  build: { rollupOptions: { input: { home: page('index.html'), app: page('app/index.html'), docs: page('docs/index.html'), nf: page('404.html') } } },
});
