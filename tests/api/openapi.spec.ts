import { expect, it } from 'bun:test';
import { createApp } from '../../src/app';
import { setup } from './helpers';

it.each(['', '/bahtech'])('documenta a API no prefixo público %j', async (basePath) => {
  const { c } = await setup();
  try {
    const app = createApp({ ...c, config: { ...c.config, basePath } }, { webDist: '/nonexistent' });
    // O proxy encaminha as requisições ao Elysia sem o prefixo público.
    const page = await app.handle(new Request('http://localhost/api/docs'));
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toContain('text/html');
    const configuration = (await page.text()).match(/data-configuration='([^']*)'/)?.[1];
    expect(JSON.parse(configuration!.replaceAll("&quot;", '"')).url).toBe(`${basePath}/api/docs/json`);

    const response = await app.handle(new Request('http://localhost/api/docs/json'));
    expect(response.status).toBe(200);
    const spec = await response.json();
    expect(spec.servers).toEqual([{ url: basePath || '/' }]);
    expect(spec.paths['/api/auth/login'].post).toBeDefined();
    expect((spec.paths['/api/customers'] ?? spec.paths['/api/customers/']).get).toBeDefined();
  } finally {
    await c.close();
  }
});
