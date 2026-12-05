import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  publicDir: false,
  build: {
    outDir: fileURLToPath(new URL('./dist', import.meta.url)),
    emptyOutDir: true,
    lib: { entry: fileURLToPath(new URL('./index.ts', import.meta.url)), formats: ['es'], fileName: 'index', cssFileName: 'panel-layout' },
    rollupOptions: { external: ['react', 'react/jsx-runtime', 'react-dom', 'react-resizable-panels'] },
  },
});
