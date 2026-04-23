import { defineConfig } from 'vite';

/** Vite injects VITE_* from process.env; we also default preview deploys when unset (Vercel preview env may be unset if Git branch targeting fails). */
function viteAssetVersionForDefine() {
  if (process.env.VITE_MODEL_VERSION) return '';
  return (
    process.env.VITE_ASSET_VERSION ||
    (process.env.VERCEL_ENV === 'preview' ? 'preview' : '')
  );
}

export default defineConfig({
  define: {
    'import.meta.env.VITE_ASSET_VERSION': JSON.stringify(viteAssetVersionForDefine()),
  },
  base: './',
  server: {
    host: true,
    port: 5173,
  },
  build: {
    target: 'es2020',
    sourcemap: true,
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 0,
  },
});
