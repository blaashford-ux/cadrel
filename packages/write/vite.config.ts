import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [react()],
  build: { outDir: '../../dist', emptyOutDir: true },
  server: { port: 5173, strictPort: true },
  test: { root: '.', pool: 'forks', poolOptions: { forks: { minForks: 1, maxForks: 2 } }, teardownTimeout: 30_000, include: ['src/**/*.test.{ts,tsx}', 'electron/**/*.test.ts', 'mcp/**/*.test.ts'] }
});
