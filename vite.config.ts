import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  const isLiteVariant = process.env.VITE_APP_VARIANT === 'lite';
  const outDirName = process.env.VITE_OUT_DIR || (isLiteVariant ? 'dist-lite' : 'dist');

  const liteThemeArtworks = [
    'art_settings_dials_1797975147031.jpg',
    'art_mirror_screen_1797972790767.jpg',
    'art_messages_rust_1797972792678.jpg',
    'art_gallery_frames_1797972794625.jpg',
  ];

  return {
    plugins: [
      react(),
      tailwindcss(),
      ...(!isLiteVariant
        ? [
            VitePWA({
              registerType: 'autoUpdate',
              includeAssets: ['icon.svg', 'apple-touch-icon.png'],
              manifest: {
                id: '/',
                name: 'AD Rusty — LAN Companion',
                short_name: 'AD Rusty',
                description:
                  'Instant zero-cloud LAN bridge linking your Windows PC and Android phone via dark-orange QR codes.',
                theme_color: '#09090B',
                background_color: '#09090B',
                display: 'standalone',
                start_url: '/',
                scope: '/',
                icons: [
                  {
                    src: '/pwa-192x192.png',
                    sizes: '192x192',
                    type: 'image/png',
                    purpose: 'any',
                  },
                  {
                    src: '/pwa-512x512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'any',
                  },
                  {
                    src: '/pwa-maskable-512x512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'maskable',
                  },
                ],
              },
              workbox: {
                maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
                globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
                globIgnores: ['**/aistudio/**'],
                navigateFallbackDenylist: [/^\/api\//, /^\/ws/],
              },
              devOptions: {
                enabled: false,
              },
            }),
          ]
        : []),
      // Copies src/assets into active outDir so root-relative URLs like
      // "/src/assets/images/..." still resolve in production builds.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, outDirName);
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            if (isLiteVariant) {
              const distImgDir = path.resolve(distAssets, 'images');
              fs.mkdirSync(distImgDir, { recursive: true });
              for (const fname of liteThemeArtworks) {
                const srcFile = path.resolve(srcAssets, 'images', fname);
                if (fs.existsSync(srcFile)) {
                  fs.copyFileSync(srcFile, path.resolve(distImgDir, fname));
                }
              }
            } else {
              fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
            }
          }
          // Strip non-app chat screenshot attachments so production bundles stay ultra-lite
          const chatAttachmentsDir = path.resolve(distDir, 'assets/aistudio');
          if (fs.existsSync(chatAttachmentsDir)) {
            fs.rmSync(chatAttachmentsDir, { recursive: true, force: true });
          }
          // Strip unused PWA/browser icon files from standalone AD Lite APK web bundle
          if (isLiteVariant) {
            for (const unusedFile of [
              'pwa-512x512.png',
              'pwa-192x192.png',
              'pwa-maskable-512x512.png',
              'apple-touch-icon.png',
              'favicon.ico',
            ]) {
              const target = path.resolve(distDir, unusedFile);
              if (fs.existsSync(target)) {
                fs.rmSync(target, { force: true });
              }
            }
          }
        },
      },
    ],
    build: {
      outDir: outDirName,
      sourcemap: false,
      target: 'es2020',
      cssCodeSplit: true,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/hls.js')) return 'vendor-hls';
            if (id.includes('node_modules/mpegts.js')) return 'vendor-mpegts';
            if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
              return 'vendor-react';
            }
          },
        },
      },
    },
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react', 'qrcode', 'jsqr'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      allowedHosts: true as const,
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
