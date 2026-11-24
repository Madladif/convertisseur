import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// Interface (React) compilée dans dist/renderer ; chemins relatifs car chargée par file://.
export default defineConfig({
  root: path.resolve(__dirname, 'src/renderer'),
  base: './',
  plugins: [react()],
  build: { outDir: path.resolve(__dirname, 'dist/renderer'), emptyOutDir: true },
});
