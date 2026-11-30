import path from "path";
import react from "@vitejs/plugin-react";
import { externalizeDepsPlugin, defineConfig } from "electron-vite";

export default defineConfig({
  main: {
    resolve: { alias: { '@shared': path.resolve(__dirname, './@shared') } },
    build: {
      rollupOptions: {
        input: {
          index: path.resolve(__dirname, "electron/main.ts"),
        },
      },
    },
    plugins: [externalizeDepsPlugin()],
  },
  preload: {
    build: {
      rollupOptions: {
        input: {
          index: path.resolve(__dirname, "electron/preload.ts"),
        },
      },
    },
    plugins: [externalizeDepsPlugin()],
  },
  renderer: {
    root: '.',
    build: {
      rollupOptions: {
        input: {
          index: path.resolve(__dirname, "index.html"),
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
        '@packages': path.resolve(__dirname, './@packages'),
        '@cv-val': path.resolve(__dirname, './@packages/cv-val'),
        '@apps': path.resolve(__dirname, './@apps'),
        '@shared': path.resolve(__dirname, './@shared'),
      },
    },
    plugins: [react()],
  },
});
