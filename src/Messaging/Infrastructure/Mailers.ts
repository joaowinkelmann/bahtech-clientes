import { PermanentEmailError, type EmailMessage, type Mailer } from '../Domain/Email';

/** Desenvolvimento e demo: imprime a mensagem no log do container (com o link) em vez de enviar. */
export class LogMailer implements Mailer {
  readonly name = 'log';
  async send(m: EmailMessage) {
    console.info(JSON.stringify({ msg: 'email (log)', to: m.to, subject: m.subject, text: m.text }));
  }
}

/** Testes: guarda o que seria enviado. `failNext` simula queda do provedor. */
export class MemoryMailer implements Mailer {
  readonly name = 'memory';
  readonly sent: EmailMessage[] = [];
  failNext = 0;
  async send(m: EmailMessage) {
    if (this.failNext > 0) { this.failNext--; throw new Error('provedor indisponível'); }
    this.sent.push(m);
  }
}

/** Resend (https://resend.com/docs/api-reference/emails/send-email): só fetch, sem SDK. */
export class ResendMailer implements Mailer {
  readonly name = 'resend';
  constructor(private readonly apiKey: string, private readonly from: string, private readonly fetchFn: typeof fetch = fetch) {}
  async send(m: EmailMessage, opts: { idempotencyKey?: string } = {}) {
    const headers: Record<string, string> = { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' };
    if (opts.idempotencyKey) headers['idempotency-key'] = opts.idempotencyKey;
    const res = await this.fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      headers,
      body: JSON.stringify({ from: this.from, to: [m.to], subject: m.subject, text: m.text, html: m.html }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const msg = `Resend ${res.status}: ${(await res.text()).slice(0, 200)}`;
      // 429 e 5xx passam: a fila tenta de novo com backoff. Outros 4xx não mudam tentando de novo.
      throw res.status >= 400 && res.status < 500 && res.status !== 429 ? new PermanentEmailError(msg) : new Error(msg);
    }
    const { id } = (await res.json().catch(() => ({}))) as { id?: string };
    console.info(JSON.stringify({ msg: 'email enviado', provider: 'resend', id }));
  }
}

/** Sem provedor configurado: a fila guarda, mas nada sai (o magic link fica desligado). */
export class DisabledMailer implements Mailer {
  readonly name = 'disabled';
  async send(): Promise<void> {
    throw new Error('E-mail não configurado (MAIL_PROVIDER=disabled)');
  }
}
