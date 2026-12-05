import { bundledModelManifests } from './scripts/bundled-model-manifests';
import { copyV3Public } from './scripts/copy-v3-public';
import path from "path";
import react from "@vitejs/plugin-react";
import { externalizeDepsPlugin, defineConfig } from "electron-vite";

const publicDir = path.resolve(__dirname, 'public');

export default defineConfig({
  main: {
    resolve: { alias: {
      '@backend/pipeline': path.resolve(__dirname, './backend/javascript/models/pipeline'),
      '@backend/cv-val/core': path.resolve(__dirname, './backend/javascript/packages/cv-val/core'),
      '@backend/cv-val/detectors': path.resolve(__dirname, './backend/javascript/packages/cv-val/detectors'),
      '@backend/cv-val/cli': path.resolve(__dirname, './backend/javascript/packages/cv-val/cli'),
      '@shared': path.resolve(__dirname, './frontend/shared/shared'),
    } },
    build: {
      rollupOptions: {
        input: {
          index: path.resolve(__dirname, "frontend/desktop/electron/main.ts"),
        },
      },
    },
    plugins: [externalizeDepsPlugin()],
  },
  preload: {
    build: {
      rollupOptions: {
        input: {
          index: path.resolve(__dirname, "frontend/desktop/electron/preload.ts"),
        },
      },
    },
    plugins: [externalizeDepsPlugin()],
  },
  renderer: {
    root: '.',
    publicDir: process.env.NODE_ENV === 'development' ? 'public' : false,
    build: {
      rollupOptions: {
        input: {
          index: path.resolve(__dirname, "index.html"),
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './frontend/shared/src'),
        '@backend/pipeline': path.resolve(__dirname, './backend/javascript/models/pipeline'),
        '@backend/cv-val/core': path.resolve(__dirname, './backend/javascript/packages/cv-val/core'),
        '@backend/cv-val/detectors': path.resolve(__dirname, './backend/javascript/packages/cv-val/detectors'),
        '@backend/cv-val/cli': path.resolve(__dirname, './backend/javascript/packages/cv-val/cli'),
        '@packages': path.resolve(__dirname, './frontend/shared/packages'),
        '@cv-val-ui': path.resolve(__dirname, './frontend/shared/packages/cv-val-ui'),
        '@apps': path.resolve(__dirname, './frontend/shared/apps'),
        '@modules': path.resolve(__dirname, './assets/modules'),
        '@shared': path.resolve(__dirname, './frontend/shared/shared'),
      },
    },
    plugins: [react(), bundledModelManifests(publicDir, true), copyV3Public(publicDir, 'all', true)],
  },
});
