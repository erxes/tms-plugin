import { reactRouter } from '@react-router/dev/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite-plus';

// The server bundle starts at server/main.ts, which serves the pages with the host check in
// front (React Router's custom-server layout), so the server and the routes share one module graph.
export default defineConfig({
  environments: { ssr: { build: { rolldownOptions: { input: './server/main.ts' } } } },
  plugins: [tailwindcss(), reactRouter()],
  // Development answers only the hosts the site list names (server/dev.ts checks them too).
  server: { allowedHosts: ['localhost', '127.0.0.1'] },
});
