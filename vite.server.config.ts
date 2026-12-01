import { defineConfig } from 'vite';

// Bundle the server into one file so production skips the TypeScript loader (~30 MB RSS).
export default defineConfig({
  build: {
    ssr: 'src/server/index.ts',
    outDir: 'dist/server',
    emptyOutDir: true,
    target: 'node24',
    minify: false,
    rollupOptions: { output: { entryFileNames: 'index.js', format: 'es' } },
  },
  ssr: { noExternal: true, target: 'node' },
});
