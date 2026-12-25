import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: '/gestao-3d/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icone.svg', 'icone-180.png'],
      manifest: {
        id: '/gestao-3d/',
        name: 'Gestão 3D',
        short_name: 'Gestão 3D',
        description: 'Gestão do negócio de impressão 3D',
        lang: 'pt-BR',
        start_url: '/gestao-3d/',
        scope: '/gestao-3d/',
        display: 'standalone',
        background_color: '#f4f6f8',
        theme_color: '#17456b',
        icons: [
          { src: 'icone-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icone-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icone-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'], cleanupOutdatedCaches: true },
    }),
  ],
})
