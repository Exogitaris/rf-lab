import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // three.js se načítá zvlášť (lazy) až pro 3D pohled
  build: { chunkSizeWarningLimit: 700 },
});
