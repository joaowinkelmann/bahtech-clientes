import { beforeAll, describe, expect, it } from 'bun:test';
import { SUPER, setup } from './helpers';

let api: Awaited<ReturnType<typeof setup>>;
let token: string;
const WEBP = new Uint8Array([...new TextEncoder().encode('RIFF'), 4, 0, 0, 0, ...new TextEncoder().encode('WEBPVP8 ')]);

const put = (body: BodyInit, tk = token) =>
  api.app.handle(new Request('http://localhost/api/me/avatar', { method: 'PUT', headers: { authorization: `Bearer ${tk}`, 'content-type': 'image/webp' }, body }));

beforeAll(async () => {
  api = await setup();
  token = await api.login(SUPER.username, SUPER.password);
});

describe('Foto de perfil (API)', () => {
  it('sessão começa sem foto', async () => {
    expect((await api.call('GET', '/api/auth/me', { token })).json.avatar).toBeNull();
  });

  it('envia, aparece na sessão e é servida com tipo real e cache privado', async () => {
    const r = await put(WEBP);
    expect(r.status).toBe(200);
    const { avatar } = await r.json();
    expect(avatar).toMatch(/^\/api\/avatars\/.+\?v=\d+$/);
    expect((await api.call('GET', '/api/auth/me', { token })).json.avatar).toBe(avatar);
    const img = await api.app.handle(new Request('http://localhost' + avatar, { headers: { authorization: `Bearer ${token}` } }));
    expect(img.headers.get('content-type')).toBe('image/webp');
    expect(img.headers.get('cache-control')).toContain('immutable');
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(WEBP);
  });

  it('recusa SVG disfarçado e exige login para ver', async () => {
    expect((await put('<svg onload="alert(1)"/>')).status).toBe(422);
    expect((await api.call('GET', '/api/avatars/superadmin')).status).toBe(401);
  });

  it('remove a foto', async () => {
    expect((await api.call('DELETE', '/api/me/avatar', { token })).json.avatar).toBeNull();
    expect((await api.call('GET', '/api/auth/me', { token })).json.avatar).toBeNull();
  });
});
