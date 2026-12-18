import { expect, it } from 'bun:test';
import { createApp } from '../../src/app';
import { setup } from './helpers';

it.each(['', '/bahtech'])('documenta a API no prefixo público %j', async (basePath) => {
  const { c } = await setup();
  try {
    const app = createApp({ ...c, config: { ...c.config, basePath } }, { webDist: 'web' });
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
    for (const [path, methods] of Object.entries(spec.paths)) {
      for (const [method, operation] of Object.entries(methods as Record<string, any>)) {
        expect(operation.summary, `${method} ${path}`).toBeTruthy();
        expect(operation.description, `${method} ${path}`).toBeTruthy();
        expect(Object.keys(operation.responses ?? {}).length, `${method} ${path}`).toBeGreaterThan(0);
        expect(Array.isArray(operation.security), `${method} ${path}`).toBe(true);
      }
    }
    expect(spec.paths['/*']).toBeUndefined();
    expect(spec.paths['/mcp'].put).toBeUndefined();
    expect(spec.paths['/.well-known/oauth-authorization-server'].get).toBeDefined();
    expect(spec.paths['/api/auth/login'].post.security).toEqual([]);
    expect(spec.paths['/api/me/email'].put.responses['202']).toBeDefined();
    expect(spec.paths['/api/me/avatar'].put.requestBody.content['application/octet-stream']).toBeDefined();
    expect(spec.paths['/api/events'].get.responses['200'].content['text/event-stream']).toBeDefined();
    expect(spec.paths['/api/customers/export.csv'].get.responses['200'].content['text/csv']).toBeDefined();
    expect(spec.paths['/oauth/token'].post.requestBody.content['application/x-www-form-urlencoded']).toBeDefined();
    expect((spec.paths['/api/customers'] ?? spec.paths['/api/customers/']).get).toBeDefined();
  } finally {
    await c.close();
  }
});
