import { PermanentEmailError, RETRY_MINUTES, type EmailMessage, type Mailer, type OutboxStore } from '../Domain/Email';

export class EmailOutbox {
  private timer: ReturnType<typeof setInterval> | null = null;
  private draining: Promise<number> | null = null;

  constructor(
    private readonly store: OutboxStore,
    private readonly mailer: Mailer,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Grava na fila e já tenta enviar em segundo plano (sem segurar a requisição). */
  async queue(kind: string, message: EmailMessage): Promise<string> {
    const id = crypto.randomUUID();
    const at = this.now();
    await this.store.add({ id, kind, message, attempts: 0, status: 'pending', nextAttemptAt: at, lastError: null, createdAt: at, sentAt: null });
    void this.drain().catch(() => {});
    return id;
  }

  /** Envia o que está vencido. Retorna quantas mensagens saíram. */
  drain(limit = 20): Promise<number> {
    this.draining ??= this.run(limit).finally(() => (this.draining = null));
    return this.draining;
  }

  private async run(limit: number): Promise<number> {
    let sent = 0;
    for (const item of await this.store.claim(limit, this.now())) {
      try {
        await this.mailer.send(item.message, { idempotencyKey: item.id });
        await this.store.markSent(item.id, this.now());
        sent++;
      } catch (e) {
        const error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
        const wait = RETRY_MINUTES[item.attempts];
        if (wait === undefined || e instanceof PermanentEmailError) await this.store.markFailed(item.id, error);
        else await this.store.markRetry(item.id, error, new Date(this.now().getTime() + wait * 60_000));
      }
    }
    return sent;
  }

  start(intervalMs = 5_000) {
    this.timer ??= setInterval(() => void this.drain().catch(() => {}), intervalMs);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
