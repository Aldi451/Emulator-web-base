import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Preview is served through an https proxy on an external hostname, so the
// dev/preview servers must bind 0.0.0.0 and accept any Host header.
export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    host: true,
    allowedHosts: true,
    port: 5173,
  },
  preview: {
    host: true,
    allowedHosts: true,
    port: 4173,
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
  test: {
    // Only this app's suite — never the vendored upstream reference checkout.
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'node',
  },
});
