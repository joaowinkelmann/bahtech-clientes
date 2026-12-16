import { Elysia } from 'elysia';
import type { Container } from '../../container';

export const systemRoutes = (c: Container) =>
  new Elysia({ prefix: '/api' })
    .get('/health', async ({ set }) => {
      const db = await c.ping().catch(() => false);
      if (!db) set.status = 503;
      return { status: db ? 'ok' : 'degraded', db };
    }, { detail: { tags: ['Sistema'] } })
    .get('/version', () => c.config.version, { detail: { tags: ['Sistema'], summary: 'Versão, commit e data do build' } });
