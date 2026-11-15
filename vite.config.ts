import { defineConfig } from 'vite';

// base './' : le site est servi depuis un sous-chemin (GitHub Pages), les liens doivent rester relatifs
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
