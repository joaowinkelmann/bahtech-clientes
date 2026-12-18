import { Elysia } from 'elysia';
import { operation } from '../../Shared/Interfaces/OpenApi';
import type { Container } from '../../container';
import { authPlugin } from '../../Identity/Interfaces/AuthPlugin';

const enc = new TextEncoder();

/**
 * Server-Sent Events: avisa as telas abertas quando flags, rollouts, canais ou planos mudam,
 * para que reavaliem a sessão sem novo login. A avaliação no servidor já é por requisição;
 * isto só torna a mudança visível na hora.
 */
export const eventRoutes = (c: Container) =>
  new Elysia().use(authPlugin(c)).get('/api/events', ({ actor, set, request }) => {
    if (!actor) {
      set.status = 401;
      return { error: 'Não autenticado' };
    }
    let cleanup = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(ctrl) {
        const send = (s: string) => {
          try {
            ctrl.enqueue(enc.encode(s));
          } catch {
            cleanup();
          }
        };
        send('retry: 3000\n\n');
        const off = c.flags.onChange((e) => send(`event: flags\ndata: ${JSON.stringify({ key: e.key })}\n\n`));
        // Comentário a cada 8 s: mantém proxies e o idle timeout do Bun abertos.
        const ping = setInterval(() => send(': ping\n\n'), 8_000);
        cleanup = () => {
          off();
          clearInterval(ping);
        };
        request.signal.addEventListener('abort', () => {
          cleanup();
          try { ctrl.close(); } catch { /* já fechado */ }
        });
      },
      cancel() {
        cleanup();
      },
    });
    return new Response(stream, {
      headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' },
    });
  }, { detail: operation("Sistema", "Acompanhar mudanças de configuração",
        "Abre conexão SSE. Eventos flags avisam quando a sessão deve reavaliar flags, planos e canais.", "session",
        { 200: "Fluxo text/event-stream." }, ['text/event-stream']) });
