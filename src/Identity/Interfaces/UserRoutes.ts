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
          username: t.String({ maxLength: 64 }),
          name: t.String({ maxLength: 120 }),
          password: t.String({ maxLength: 256 }),
          role: t.Union([t.Literal(Role.Admin), t.Literal(Role.Moderator), t.Literal(Role.Viewer)]),
        }),
        detail: { tags: ['Usuários'] },
      },
    )
    .patch('/:id', ({ actor, params, body }) => c.users.setActive(actor!, params.id, body.active), {
      body: t.Object({ active: t.Boolean() }),
      detail: { tags: ['Usuários'] },
    });
