import { describe, expect, it } from 'bun:test';
import { InMemoryAuditLog } from '../../../src/Audit/Infrastructure/InMemoryAuditLog';
import { MagicLinkService } from '../../../src/Identity/Application/MagicLinkService';
import { InMemoryMagicLinkStore } from '../../../src/Identity/Infrastructure/InMemoryMagicLinkStore';
import { InMemoryUserRepository } from '../../../src/Identity/Infrastructure/InMemoryUserRepository';
import { Role } from '../../../src/Identity/Domain/Role';
import { EmailOutbox } from '../../../src/Messaging/Application/EmailOutbox';
import { InMemoryOutboxStore } from '../../../src/Messaging/Infrastructure/InMemoryOutboxStore';
import { MemoryMailer } from '../../../src/Messaging/Infrastructure/Mailers';

async function setup(active = true) {
  let now = new Date('2026-12-17T10:00:00Z');
  const users = new InMemoryUserRepository();
  await users.save({
    id: '11111111-1111-1111-1111-111111111111', username: 'ana', name: 'Ana', email: 'ana@empresa.com', role: Role.Admin,
    plan: 'FREE' as never, trialPlan: null, trialEndsAt: null, createdBy: null, releaseChannel: 'default',
    passwordHash: 'x', active, createdAt: now, lastLoginAt: null,
  });
  const mailer = new MemoryMailer();
  const outbox = new EmailOutbox(new InMemoryOutboxStore(), mailer, () => now);
  const svc = new MagicLinkService(users, new InMemoryMagicLinkStore(), outbox, new InMemoryAuditLog(),
    async (id) => { const u = await users.findById(id); return u?.active ? { id: u.id, name: u.name, role: u.role } : null; },
    { publicUrl: 'https://app.test/bahtech', minutes: 15, now: () => now });
  const token = async () => { await outbox.drain(); return mailer.sent.at(-1)?.text.match(/#magic=([\w-]+)/)?.[1]; };
  return { svc, mailer, token, advance: (ms: number) => (now = new Date(now.getTime() + ms)) };
}

describe('Link mágico', () => {
  it('envia link com o token no fragmento e entra uma única vez', async () => {
    const { svc, token } = await setup();
    await svc.request('  ANA@empresa.com ');
    const t = await token();
    expect(t).toBeTruthy();
    expect((await svc.verify(t!)).name).toBe('Ana');
    await expect(svc.verify(t!)).rejects.toThrow('Link inválido');
  });

  it('não revela se o e-mail existe e não envia para conta inativa', async () => {
    const { svc, mailer } = await setup(false);
    await svc.request('ana@empresa.com');
    await svc.request('ninguem@empresa.com');
    expect(mailer.sent).toHaveLength(0);
  });

  it('expira', async () => {
    const { svc, token, advance } = await setup();
    await svc.request('ana@empresa.com');
    const t = await token();
    advance(16 * 60_000);
    await expect(svc.verify(t!)).rejects.toThrow();
  });

  it('limita pedidos por e-mail', async () => {
    const { svc, mailer, token } = await setup();
    for (let i = 0; i < 5; i++) await svc.request('ana@empresa.com');
    await token();
    expect(mailer.sent).toHaveLength(3);
  });
});
