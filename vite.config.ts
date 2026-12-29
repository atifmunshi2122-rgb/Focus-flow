/// <reference types="node" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8'));

export default defineConfig(() => {
  return {
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version || 'unknown'),
      __VERCEL_ENV__: JSON.stringify(process.env.VERCEL_ENV || ''),
      __IS_VERCEL__: JSON.stringify(process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV)),
    },
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
    },
    build: {
      chunkSizeWarningLimit: 1000,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/@react-three/fiber')) {
              return 'vendor-r3f';
            }
            if (
              id.includes('node_modules/@react-three/drei') ||
              id.includes('node_modules/three-stdlib') ||
              id.includes('node_modules/three-mesh-bvh') ||
              id.includes('node_modules/troika-')
            ) {
              return 'vendor-drei';
            }
            if (id.includes('node_modules/three/')) {
              return 'vendor-three-core';
            }
            if (id.includes('node_modules/@firebase/firestore')) {
              return 'vendor-firebase-firestore';
            }
            if (id.includes('node_modules/@firebase/auth')) {
              return 'vendor-firebase-auth';
            }
            if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) {
              return 'vendor-firebase-core';
            }
            if (id.includes('node_modules/motion')) {
              return 'vendor-motion';
            }
            if (id.includes('node_modules/lucide-react')) {
              return 'vendor-lucide';
            }
            if (id.includes('node_modules/react') || id.includes('node_modules/react-dom') || id.includes('node_modules/scheduler')) {
              return 'vendor-react';
            }
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
