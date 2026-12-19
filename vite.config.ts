import { defineConfig, type Plugin } from 'vite';

function stripCrossoriginPlugin(): Plugin {
  return {
    name: 'strip-crossorigin-for-proxy',
    transformIndexHtml(html) {
      return html.replace(/ crossorigin(?=[\s>])/g, '');
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [stripCrossoriginPlugin()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    cors: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    cors: true,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 750,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('@dimforge/rapier3d-compat')) {
            return 'physics-engine';
          }
          if (id.includes('three/examples/jsm')) {
            return 'vendor-three-addons';
          }
          if (id.includes('/node_modules/three/') || id.includes('\\node_modules\\three\\')) {
            return 'vendor-three';
          }
          if (id.includes('/src/world/') || id.includes('/src/ai/')) {
            return 'game-world-ai';
          }
          if (id.includes('/src/ui/') || id.includes('/src/data/')) {
            return 'game-ui-data';
          }
          return undefined;
        },
      },
    },
  },
});
