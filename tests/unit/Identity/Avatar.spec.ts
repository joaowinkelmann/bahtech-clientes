import { describe, expect, it } from 'bun:test';
import { AvatarService } from '../../../src/Identity/Application/AvatarService';
import { MAX_AVATAR_BYTES, sniffImage } from '../../../src/Identity/Domain/Avatar';
import { InMemoryAvatarStore } from '../../../src/Identity/Infrastructure/InMemoryAvatarStore';
import { InMemoryAuditLog } from '../../../src/Audit/Infrastructure/InMemoryAuditLog';
import type { Actor } from '../../../src/Identity/Domain/Role';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const WEBP = new Uint8Array([...new TextEncoder().encode('RIFF'), 0, 0, 0, 0, ...new TextEncoder().encode('WEBP')]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const actor: Actor = { id: 'u1', name: 'Ana', role: 'ADMIN' } as Actor;

describe('Avatar', () => {
  it('reconhece só PNG, JPEG e WebP pelos bytes (não pelo nome nem pelo header)', () => {
    expect(sniffImage(PNG)).toBe('image/png');
    expect(sniffImage(JPEG)).toBe('image/jpeg');
    expect(sniffImage(WEBP)).toBe('image/webp');
    expect(sniffImage(SVG)).toBeNull();
  });

  it('salva, versiona a URL e registra na auditoria', async () => {
    const audit = new InMemoryAuditLog();
    const svc = new AvatarService(new InMemoryAvatarStore(), audit, () => 1700000000000);
    expect(await svc.urlOf('u1', '/bahtech')).toBeNull();
    await svc.set(actor, WEBP);
    expect(await svc.urlOf('u1', '/bahtech')).toBe('/bahtech/api/avatars/u1?v=1700000000000');
    expect((await svc.get('u1'))?.contentType).toBe('image/webp');
    expect((await audit.list({})).map((e) => e.action)).toContain('profile.avatar_updated');
    await svc.remove(actor);
    expect(await svc.get('u1')).toBeNull();
  });

  it('recusa SVG, arquivo vazio e acima do limite', async () => {
    const svc = new AvatarService(new InMemoryAvatarStore(), new InMemoryAuditLog());
    await expect(svc.set(actor, SVG)).rejects.toThrow();
    await expect(svc.set(actor, new Uint8Array())).rejects.toThrow();
    const big = new Uint8Array(MAX_AVATAR_BYTES + 1); big.set(PNG);
    await expect(svc.set(actor, big)).rejects.toThrow();
  });
});
