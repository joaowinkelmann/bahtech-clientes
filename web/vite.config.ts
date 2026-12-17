import tailwind from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export default defineConfig({
  // Caminhos relativos: o mesmo build roda na raiz ou num subcaminho (ex.: /batech/) atrás do nginx.
  base: './',
  plugins: [{
    name: 'bahtech-admin-route',
    configureServer(server) {
      server.middlewares.use('/admin/', (req, res, next) => {
        if (req.originalUrl?.split('?')[0] !== '/admin/') return next();
        res.writeHead(308, { Location: '../admin' }).end();
      });
    },
  }, react(), tailwind()],
  define: {
    __APP_VERSION__: JSON.stringify(process.env.APP_VERSION ?? pkg.version),
  },
  server: { port: 5173, proxy: { '/api': 'http://localhost:8080', '/mcp': 'http://localhost:8080' } },
  build: { sourcemap: false, target: 'es2022' },
});
