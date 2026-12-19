import { writeFile } from 'node:fs/promises';

const backend = process.env.RENDER_API_URL?.trim();
const routes = [];

if (backend) {
  const url = URL.parse(backend);
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('RENDER_API_URL must be the HTTPS origin of the Render backend.');
  }
  routes.push(`/api/* ${url.origin}/api/:splat 200!`);
} else {
  console.warn('Set RENDER_API_URL in Netlify to connect the frontend to the Render backend.');
}

routes.push('/* /index.html 200');
await writeFile(new URL('../dist/client/_redirects', import.meta.url), routes.join('\n') + '\n');
