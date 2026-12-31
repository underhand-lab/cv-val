import { appIcon } from './scripts/app-icon';
import { sourceAliases } from './scripts/source-aliases';
import { bundledModelManifests } from './scripts/bundled-model-manifests';
import { copyV3Public } from './scripts/copy-v3-public';
import path from "path";
import react from "@vitejs/plugin-react";
import { externalizeDepsPlugin, defineConfig } from "electron-vite";

const publicDir = path.resolve(__dirname, 'public');

export default defineConfig({
  main: {
    resolve: { alias: sourceAliases(__dirname, 'main') },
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
      alias: sourceAliases(__dirname, 'renderer'),
    },
    plugins: [react(), appIcon(), bundledModelManifests(publicDir, true), copyV3Public(publicDir, 'all', true)],
  },
});
