import { Elysia, t } from 'elysia';
import { operation } from '../../Shared/Interfaces/OpenApi';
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
    .get('/', ({ actor }) => c.users.list(actor!), { detail: operation("Usuários", "Listar usuários",
        "Lista os usuários que o ator pode gerenciar. O superadmin enxerga todas as contas.", "session",
        { 200: "Lista de usuários.", 403: "Sem permissão de gerenciar usuários." }) })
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
        detail: operation("Usuários", "Criar usuário",
        "Admin pode criar Moderador ou Leitor. O superadmin também pode criar Admin e escolher o plano inicial.", "session",
        { 201: "Usuário criado.", 403: "Papel indisponível para o ator.", 409: "E-mail já cadastrado.", 422: "Dados inválidos." }),
      },
    )
    .put('/:id/plan', ({ actor, params, body }) => c.users.setPlan(actor!, params.id, body.plan), {
      body: t.Object({ plan: t.Union([t.Literal('FREE'), t.Literal('PRO'), t.Literal('ENTERPRISE')]) }),
      detail: operation("Usuários", "Alterar plano da conta",
        "Define o plano contratado da conta pelo ID. Exclusivo do superadmin.", "session",
        { 200: "Conta atualizada.", 403: "Exige superadmin.", 404: "Conta não encontrada.", 422: "Plano inválido." }),
    })
    .patch('/:id', ({ actor, params, body }) => c.users.setActive(actor!, params.id, body.active), {
      body: t.Object({ active: t.Boolean() }),
      detail: operation("Usuários", "Ativar ou desativar usuário",
        "Muda o acesso de um usuário subordinado. Contas desativadas perdem o acesso nas próximas requisições.", "session",
        { 200: "Usuário atualizado.", 403: "Sem permissão para o papel.", 404: "Usuário ausente ou fora da equipe.", 422: "Dados inválidos." }),
    });
