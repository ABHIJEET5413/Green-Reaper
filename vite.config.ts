import { defineConfig, type Plugin } from 'vite';

/**
 * Strips `type="module"` and `crossorigin` from the production HTML entry
 * so the IIFE bundle executes natively from both HTTP servers AND Android
 * `file:///android_asset/www/index.html` with ZERO INTERNET permission.
 */
function offlineFileCompatibleHtml(): Plugin {
  return {
    name: 'offline-file-compatible-html',
    enforce: 'post',
    transformIndexHtml(html) {
      return html
        .replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/g, '<script defer src="$1"></script>')
        .replace(/<link rel="stylesheet" crossorigin href="([^"]+)">/g, '<link rel="stylesheet" href="$1">');
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [offlineFileCompatibleHtml()],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    target: 'es2020',
    minify: 'esbuild',
    chunkSizeWarningLimit: 1800,
    rollupOptions: {
      output: {
        format: 'iife',
        inlineDynamicImports: true,
        entryFileNames: 'assets/green-reaper.js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
});
