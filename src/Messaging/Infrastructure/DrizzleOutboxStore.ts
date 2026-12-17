import { eq, sql } from 'drizzle-orm';
import type { Db } from '../../Shared/Infrastructure/Database';
import { emailOutbox as t } from '../../Shared/Infrastructure/Schema';
import type { EmailMessage, OutboxItem, OutboxStatus, OutboxStore } from '../Domain/Email';

const toItem = (r: typeof t.$inferSelect): OutboxItem => ({ ...r, message: r.message as EmailMessage, status: r.status as OutboxStatus });

export class DrizzleOutboxStore implements OutboxStore {
  constructor(private readonly db: Db) {}
  async add(i: OutboxItem) {
    await this.db.insert(t).values(i);
  }
  /** Reserva com SKIP LOCKED e empurra a próxima tentativa em 1 min: se o worker morrer no meio, a mensagem volta sozinha. */
  async claim(limit: number, now: Date) {
    const rows = await this.db.execute<{ id: string }>(sql`
      UPDATE email_outbox SET attempts = attempts + 1, next_attempt_at = ${new Date(now.getTime() + 60_000)}
      WHERE id IN (
        SELECT id FROM email_outbox WHERE status = 'pending' AND next_attempt_at <= ${now}
        ORDER BY next_attempt_at LIMIT ${limit} FOR UPDATE SKIP LOCKED
      ) RETURNING id`);
    const ids = rows.rows.map((r) => r.id);
    if (!ids.length) return [];
    const items = await this.db.select().from(t).where(sql`${t.id} IN ${ids}`);
    return items.map((r) => ({ ...toItem(r), attempts: r.attempts - 1 }));
  }
  async markSent(id: string, at: Date) {
    await this.db.update(t).set({ status: 'sent', sentAt: at, lastError: null }).where(eq(t.id, id));
  }
  async markRetry(id: string, error: string, next: Date) {
    await this.db.update(t).set({ lastError: error, nextAttemptAt: next }).where(eq(t.id, id));
  }
  async markFailed(id: string, error: string) {
    await this.db.update(t).set({ status: 'failed', lastError: error }).where(eq(t.id, id));
  }
}
