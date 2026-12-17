import type { OutboxItem, OutboxStore } from '../Domain/Email';

export class InMemoryOutboxStore implements OutboxStore {
  readonly items = new Map<string, OutboxItem>();
  async add(i: OutboxItem) { this.items.set(i.id, { ...i }); }
  async claim(limit: number, now: Date) {
    const due = [...this.items.values()].filter((i) => i.status === 'pending' && i.nextAttemptAt <= now).slice(0, limit);
    // Reserva empurrando a próxima tentativa (igual ao Postgres): outro drain não pega a mesma.
    for (const i of due) { i.attempts++; i.nextAttemptAt = new Date(now.getTime() + 60_000); }
    return due.map((i) => ({ ...i, attempts: i.attempts - 1 }));
  }
  async markSent(id: string, at: Date) { const i = this.items.get(id)!; i.status = 'sent'; i.sentAt = at; }
  async markRetry(id: string, error: string, next: Date) { const i = this.items.get(id)!; i.lastError = error; i.nextAttemptAt = next; }
  async markFailed(id: string, error: string) { const i = this.items.get(id)!; i.status = 'failed'; i.lastError = error; }
}
