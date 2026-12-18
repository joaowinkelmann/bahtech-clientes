import { Elysia } from 'elysia';
import { operation } from '../../Shared/Interfaces/OpenApi';
import type { Container } from '../../container';

export const systemRoutes = (c: Container) =>
  new Elysia({ prefix: '/api' })
    .get('/health', async ({ set }) => {
      const db = await c.ping().catch(() => false);
      if (!db) set.status = 503;
      return { status: db ? 'ok' : 'degraded', db };
    }, { detail: operation("Sistema", "Verificar disponibilidade",
        "Consulta a persistência. Retorna 503 quando o banco está indisponível.", "pub",
        { 200: "Serviço disponível.", 503: "Persistência indisponível." }) })
    .get('/version', () => c.config.version, { detail: operation("Sistema", "Consultar versão",
        "Retorna versão, commit, data de build e ambiente da instância.", "pub",
        { 200: "Metadados do build." }) });
