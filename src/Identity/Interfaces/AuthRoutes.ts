import { Elysia, t } from 'elysia';
import type { Container } from '../../container';
import { permissionsOf, ROLE_LABEL } from '../Domain/Role';
import { authPlugin, SESSION_COOKIE } from './AuthPlugin';

/** Janela fixa por IP, complementa o bloqueio por usuário do AuthService. */
class IpLimiter {
  private hits = new Map<string, { n: number; reset: number }>();
  constructor(private max = 10, private windowMs = 60_000) {}
  allow(ip: string): boolean {
    const now = Date.now();
    const h = this.hits.get(ip);
    if (!h || h.reset < now) {
      if (this.hits.size > 10_000) this.hits.clear();
      this.hits.set(ip, { n: 1, reset: now + this.windowMs });
      return true;
    }
    return ++h.n <= this.max;
  }
}

export const authRoutes = (c: Container, ipLimiter = new IpLimiter(Number(process.env.LOGIN_RATE_LIMIT ?? 10))) =>
  new Elysia({ prefix: '/api/auth' })
    .use(authPlugin(c))
    .post(
      '/login',
      async ({ body, jwt, cookie, server, request, set }) => {
        const ip = server?.requestIP(request)?.address ?? null;
        if (!ipLimiter.allow(ip ?? 'unknown')) {
          set.status = 429;
          return { error: 'Muitas tentativas. Aguarde um minuto.' };
        }
        const actor = await c.auth.login(body.username, body.password, ip);
        const token = await jwt.sign({ sub: actor.id, role: actor.role });
        cookie[SESSION_COOKIE].set({
          value: token,
          httpOnly: true,
          sameSite: 'strict',
          secure: c.config.isProd,
          path: '/',
          maxAge: c.config.jwtTtlMinutes * 60,
        });
        return { actor, roleLabel: ROLE_LABEL[actor.role], permissions: permissionsOf(actor.role), plan: actor.plan ?? 'FREE', flags: await c.flags.evaluate(actor), token: body.issueToken ? token : undefined };
      },
      {
        body: t.Object({
          username: t.String({ maxLength: 64 }),
          password: t.String({ maxLength: 256 }),
          issueToken: t.Optional(t.Boolean()),
        }),
        detail: { tags: ['Auth'], summary: 'Login (cookie httpOnly; issueToken=true devolve Bearer para API/MCP)' },
      },
    )
    .post('/logout', ({ cookie }) => {
      cookie[SESSION_COOKIE].remove();
      return { ok: true };
    }, { detail: { tags: ['Auth'] } })
    .get('/me', async ({ actor, set }) => {
      if (!actor) {
        set.status = 401;
        return { error: 'Não autenticado' };
      }
      return { actor, roleLabel: ROLE_LABEL[actor.role], permissions: permissionsOf(actor.role), plan: actor.plan ?? 'FREE', flags: await c.flags.evaluate(actor) };
    }, { detail: { tags: ['Auth'] } });
