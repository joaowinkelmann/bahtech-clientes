import { describe, expect, it } from 'bun:test';
import { EmailOutbox } from '../../../src/Messaging/Application/EmailOutbox';
import { InMemoryOutboxStore } from '../../../src/Messaging/Infrastructure/InMemoryOutboxStore';
import { MemoryMailer } from '../../../src/Messaging/Infrastructure/Mailers';

const msg = { to: 'a@b.com', subject: 's', text: 't', html: '<p>t</p>' };

describe('Fila de e-mails (outbox)', () => {
  it('envia o que entra na fila', async () => {
    const mailer = new MemoryMailer();
    const outbox = new EmailOutbox(new InMemoryOutboxStore(), mailer);
    await outbox.queue('teste', msg);
    await outbox.drain();
    expect(mailer.sent).toHaveLength(1);
  });

  it('provedor fora do ar: guarda e tenta de novo com espera crescente', async () => {
    let now = new Date('2026-12-17T10:00:00Z');
    const store = new InMemoryOutboxStore();
    const mailer = new MemoryMailer();
    mailer.failNext = 2;
    const outbox = new EmailOutbox(store, mailer, () => now);
    const id = await outbox.queue('teste', msg);
    await outbox.drain();
    expect(store.items.get(id)!.nextAttemptAt.getTime() - now.getTime()).toBe(60_000);
    expect(await outbox.drain()).toBe(0); // ainda não venceu
    now = new Date(now.getTime() + 60_000);
    await outbox.drain();
    expect(store.items.get(id)!.nextAttemptAt.getTime() - now.getTime()).toBe(5 * 60_000);
    now = new Date(now.getTime() + 5 * 60_000);
    expect(await outbox.drain()).toBe(1);
    expect(store.items.get(id)!.status).toBe('sent');
  });

  it('desiste depois de 5 tentativas e marca como falha', async () => {
    let now = new Date('2026-12-17T10:00:00Z');
    const store = new InMemoryOutboxStore();
    const mailer = new MemoryMailer();
    mailer.failNext = 99;
    const outbox = new EmailOutbox(store, mailer, () => now);
    const id = await outbox.queue('teste', msg);
    for (let i = 0; i < 5; i++) {
      await outbox.drain();
      now = new Date(now.getTime() + 3 * 60 * 60_000);
    }
    expect(store.items.get(id)!.status).toBe('failed');
    expect(store.items.get(id)!.lastError).toContain('indisponível');
  });
});
