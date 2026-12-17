import { jwt } from '@elysia/jwt';
import { Elysia } from 'elysia';
import type { Container } from '../../container';
import type { Actor } from '../Domain/Role';

export const SESSION_COOKIE = 'bt_session';

/**
 * Resolve o ator a partir do cookie httpOnly (web) ou do header Bearer (API/MCP).
 * O JWT só carrega o id: papel e status são relidos a cada request, então
 * desativar ou rebaixar um usuário vale na hora.
 */
export const authPlugin = (c: Container) =>
  new Elysia({ name: 'auth' })
    .use(jwt({ name: 'jwt', secret: c.config.jwtSecret, exp: `${c.config.jwtTtlMinutes}m`, alg: 'HS256' }))
    .derive({ as: 'global' }, async ({ jwt, cookie, headers, path }) => {
      const bearer = headers.authorization?.startsWith('Bearer ') ? headers.authorization.slice(7) : null;
      // API keys e tokens OAuth (bt_…) têm audiência única: o endpoint MCP.
      if (bearer?.startsWith('bt_')) {
        const r = path === '/mcp' ? await c.access.resolveBearer(bearer) : null;
        return { actor: r?.actor ?? null, authVia: 'api' as const, scopes: r?.scopes ?? ([] as string[]) };
      }
      const token = bearer ?? (cookie[SESSION_COOKIE]?.value as string | undefined);
      let actor: Actor | null = null;
      if (token) {
        const payload = await jwt.verify(token);
        // Tokens de desafio MFA (typ=mfa) não são sessão.
        if (payload && typeof payload.sub === 'string' && !payload.typ) actor = await c.auth.resolve(payload.sub);
      }
      return { actor, authVia: bearer ? ('api' as const) : ('web' as const), scopes: ['customers.read', 'customers.write'] as string[] };
    });
