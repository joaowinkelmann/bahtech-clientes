import { describe, expect, it } from 'bun:test';
import { EmailOutbox } from '../../../src/Messaging/Application/EmailOutbox';
import { PermanentEmailError } from '../../../src/Messaging/Domain/Email';
import { InMemoryOutboxStore } from '../../../src/Messaging/Infrastructure/InMemoryOutboxStore';
import { ResendMailer } from '../../../src/Messaging/Infrastructure/Mailers';

const msg = { to: 'a@b.com', subject: 's', text: 't', html: '<p>t</p>' };
const fake = (status: number, calls: Request[] = []) =>
  (async (url: string, init: RequestInit) => {
    calls.push(new Request(url, init));
    return new Response(status < 300 ? JSON.stringify({ id: 'em_1' }) : '{"message":"x"}', { status });
  }) as unknown as typeof fetch;

describe('ResendMailer', () => {
  it('manda a chave de idempotência e o remetente configurado', async () => {
    const calls: Request[] = [];
    await new ResendMailer('re_x', 'App <a@mail.ex.com>', fake(200, calls)).send(msg, { idempotencyKey: 'k1' });
    expect(calls[0]!.headers.get('idempotency-key')).toBe('k1');
    expect((await calls[0]!.json()).from).toBe('App <a@mail.ex.com>');
  });

  it('4xx (menos 429) é permanente; 429 e 5xx voltam para a fila', async () => {
    await expect(new ResendMailer('k', 'f', fake(403)).send(msg)).rejects.toBeInstanceOf(PermanentEmailError);
    for (const s of [429, 503]) {
      const err = await new ResendMailer('k', 'f', fake(s)).send(msg).catch((e) => e);
      expect(err).not.toBeInstanceOf(PermanentEmailError);
    }
  });

  it('a fila não insiste em erro permanente', async () => {
    const store = new InMemoryOutboxStore();
    const outbox = new EmailOutbox(store, new ResendMailer('k', 'f', fake(422)));
    const id = await outbox.queue('teste', msg);
    await outbox.drain();
    expect(store.items.get(id)!.status).toBe('failed');
  });
});
