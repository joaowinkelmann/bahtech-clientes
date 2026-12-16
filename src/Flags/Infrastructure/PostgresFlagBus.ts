import { Client } from 'pg';
import type { FlagService } from '../Application/FlagService';

const CHANNEL = 'bahtech_flags';

/**
 * Várias réplicas da API: uma mudança feita em uma avisa as outras via LISTEN/NOTIFY,
 * e cada uma repassa às suas telas abertas (SSE). Sem Redis, sem fila extra.
 */
export async function startPostgresFlagBus(url: string, flags: FlagService, notify: (payload: string) => Promise<unknown>) {
  const origin = crypto.randomUUID();
  const listener = new Client({ connectionString: url });
  let closed = false;
  listener.on('error', (e) => console.error('flag bus:', e.message));
  await listener.connect();
  await listener.query(`LISTEN ${CHANNEL}`);
  listener.on('notification', (n) => {
    if (n.channel !== CHANNEL || !n.payload) return;
    const msg = JSON.parse(n.payload) as { origin: string; key: string | null };
    if (msg.origin !== origin) flags.emit(msg.key as never, true);
  });
  const off = flags.onChange((e) => {
    if (!e.remote) void notify(JSON.stringify({ origin, key: e.key })).catch(() => {});
  });
  return async () => {
    if (closed) return;
    closed = true;
    off();
    await listener.end().catch(() => {});
  };
}
