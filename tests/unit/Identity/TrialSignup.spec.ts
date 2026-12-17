import { expect, it } from 'bun:test';
import { InMemoryAuditLog } from '../../../src/Audit/Infrastructure/InMemoryAuditLog';
import { TrialSignupService } from '../../../src/Identity/Application/TrialSignupService';
import { InMemoryTrialSignupStore } from '../../../src/Identity/Infrastructure/InMemoryTrialSignupStore';
import { InMemoryUserRepository } from '../../../src/Identity/Infrastructure/InMemoryUserRepository';

it('só cria uma conta isolada após confirmação e inicia a duração no cadastro', async () => {
  const users = new InMemoryUserRepository();
  let email = '';
  let now = new Date('2026-12-17T12:00:00Z');
  const signup = new TrialSignupService(users, new InMemoryTrialSignupStore(users), {
    queue: async (_kind, message) => { email = message.text; return 'queued'; },
  }, new InMemoryAuditLog(), {
    publicUrl: 'https://bahtech.example', minutes: 15, policy: async () => ({ plan: 'PRO', days: 14 }), now: () => now,
  });
  await signup.request(' ADMIN@example.org ');
  expect(await users.list()).toEqual([]);
  const token = email.match(/#trial=([\w-]+)/)?.[1] ?? '';
  expect(token).toHaveLength(43);
  now = new Date('2026-12-17T12:10:00Z');
  const trialPassword = 'local-test-password';
  const input = { name: 'Operação Teste', password: trialPassword };
  expect(await signup.invitationEmail(token)).toBe('admin@example.org');
  expect(await signup.invitationEmail(token)).toBe('admin@example.org');
  const account = await signup.complete(token, input);
  expect(account).toMatchObject({ email: 'admin@example.org', selfService: true, plan: 'FREE', trialPlan: 'PRO', trialEndsAt: new Date('2026-12-31T12:10:00Z') });
  await expect(signup.complete(token, input)).rejects.toThrow();
  await expect(signup.invitationEmail(token)).rejects.toThrow();
  expect(await users.list()).toHaveLength(1);
});
