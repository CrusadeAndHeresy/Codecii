import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { execSync } from 'node:child_process';
import pkg from './package.json';

// shown on the About card so you can tell which build a phone is running
const commit = (process.env.CF_PAGES_COMMIT_SHA || (() => { try { return execSync('git rev-parse HEAD').toString(); } catch { return ''; } })()).trim().slice(0, 7);

// One stamp per build: baked into the app, and written to /version.json (never cached) so a running app can
// tell when a newer build is live.
const built = new Date().toISOString();
const versionFile = () => ({
  name: 'version-json',
  generateBundle(this: { emitFile: (f: { type: 'asset'; fileName: string; source: string }) => void }) {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: pkg.version, commit, built }) });
  },
});

// `npm run build`   → installable offline PWA (dist/)
// `npm run preview:single` → one self-contained HTML file for quick previews (dist-single/)
export default defineConfig(({ mode }) => ({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_COMMIT__: JSON.stringify(commit),
    __APP_BUILT__: JSON.stringify(built),
  },
  plugins: [
    react(),
    mode === 'single' ? null : versionFile(),
    mode === 'single'
      ? viteSingleFile()
      : VitePWA({
          registerType: 'autoUpdate',
          manifest: {
            name: 'Codecii', short_name: 'Codecii', id: '/', start_url: '/', scope: '/', display: 'standalone', display_override: ['standalone', 'minimal-ui'], orientation: 'portrait',
            background_color: '#111317', theme_color: '#111317',
            icons: [
              { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
              { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
              { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
            ],
            // Android: Codecii shows in the share sheet; a shared list opens on the Armies screen (public/share-target.js).
            share_target: {
              action: '/share-target', method: 'POST', enctype: 'multipart/form-data',
              params: { title: 'title', text: 'text', url: 'url', files: [{ name: 'list', accept: [
                'application/pdf', 'image/*', 'text/plain', 'application/json', 'application/zip', 'application/xml', 'text/xml', 'application/octet-stream',
                '.pdf', '.json', '.rosz', '.ros', '.qmlist', '.txt', '.xml', '.plist'] }] },
            },
          },
          workbox: {
            importScripts: ['share-target.js'],
            globPatterns: ['**/*.{js,css,html,svg,png,webp,woff2}'],
            // The list readers (PDF and screenshot) are big; they are kept after first use, not downloaded with the app.
            globIgnores: ['vendor/**', 'addbook/**'],
            runtimeCaching: [{
              urlPattern: ({ url }: { url: URL }) => url.pathname.includes('/vendor/'),
              handler: 'CacheFirst',
              options: { cacheName: 'readers', cacheableResponse: { statuses: [0, 200] }, expiration: { maxEntries: 40 } },
            }],
          },
        }),
  ],
  build: { outDir: mode === 'single' ? 'dist-single' : 'dist' },
}));
