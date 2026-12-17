import { Elysia, t } from 'elysia';
import type { Container } from '../../container';
import { Role } from '../Domain/Role';
import { authPlugin } from './AuthPlugin';

export const userRoutes = (c: Container) =>
  new Elysia({ prefix: '/api/users' })
    .use(authPlugin(c))
    .onBeforeHandle(({ actor, set }) => {
      if (!actor) {
        set.status = 401;
        return { error: 'Não autenticado' };
      }
    })
    .get('/', ({ actor }) => c.users.list(actor!), { detail: { tags: ['Usuários'] } })
    .post(
      '/',
      async ({ actor, body, set }) => {
        set.status = 201;
        return c.users.create(actor!, body);
      },
      {
        body: t.Object({
          email: t.String({ minLength: 1, maxLength: 254 }),
          name: t.String({ maxLength: 120 }),
          password: t.String({ maxLength: 256 }),
          role: t.Union([t.Literal(Role.Admin), t.Literal(Role.Moderator), t.Literal(Role.Viewer)]),
          plan: t.Optional(t.Union([t.Literal('FREE'), t.Literal('PRO'), t.Literal('ENTERPRISE')])),
        }),
        detail: { tags: ['Usuários'] },
      },
    )
    .put('/:id/plan', ({ actor, params, body }) => c.users.setPlan(actor!, params.id, body.plan), {
      body: t.Object({ plan: t.Union([t.Literal('FREE'), t.Literal('PRO'), t.Literal('ENTERPRISE')]) }),
      detail: { tags: ['Planos'], summary: 'Troca o plano da conta (somente superadmin)' },
    })
    .patch('/:id', ({ actor, params, body }) => c.users.setActive(actor!, params.id, body.active), {
      body: t.Object({ active: t.Boolean() }),
      detail: { tags: ['Usuários'] },
    });
