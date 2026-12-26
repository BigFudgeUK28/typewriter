import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const offlinePage = 'index.html?offline';

export default defineConfig(({ mode }) => ({
  base: './',
  preview: {
    headers: { 'Cache-Control': 'no-cache' },
  },
  plugins: [
    VitePWA({
      // The desktop executable embeds its own assets and updates via its installer.
      disable: mode === 'desktop',
      // Register the worker without reloading a page while someone is typing.
      injectRegister: 'script-defer',
      manifest: {
        name: 'Typewriter',
        short_name: 'Typewriter',
        description:
          'Write a first draft without editing. Export as TXT, RTF, DOCX or ODT.',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#c8102e',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'icons/maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      // Cache every local icon, including the favicon and Apple touch icon, once.
      includeManifestIcons: false,
      workbox: {
        globPatterns: ['**/*.{html,js,css,svg,png,woff2}'],
        skipWaiting: true,
        clientsClaim: true,
        // Workbox normally serves its cached index before navigation routes
        // run. Give the offline copy a separate URL so online launches and
        // refreshes fetch the current HTML and its matching hashed assets.
        modifyURLPrefix: { 'index.html': offlinePage },
        navigateFallback: null,
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.mode === 'navigate',
            handler: 'NetworkOnly',
            options: { precacheFallback: { fallbackURL: offlinePage } },
          },
        ],
      },
    }),
  ],
}));
