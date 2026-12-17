import { beforeEach, describe, expect, it } from 'bun:test';
import { AuthService } from '../../../src/Identity/Application/AuthService';
import { UserService } from '../../../src/Identity/Application/UserService';
import { InMemoryUserRepository } from '../../../src/Identity/Infrastructure/InMemoryUserRepository';
import { InMemoryAuditLog } from '../../../src/Audit/Infrastructure/InMemoryAuditLog';
import { Role, type Actor } from '../../../src/Identity/Domain/Role';
import { DomainError, ForbiddenError } from '../../../src/Shared/Domain/DomainError';

const SUPER = { username: 'root', password: 'uma-senha-bem-longa-123' };
let users: InMemoryUserRepository;
let auth: AuthService;
let userSvc: UserService;
let audit: InMemoryAuditLog;
let clock = 0;

beforeEach(async () => {
  users = new InMemoryUserRepository();
  audit = new InMemoryAuditLog();
  clock = Date.parse('2026-12-16T12:00:00Z');
  auth = await AuthService.create(users, audit, { superAdmin: SUPER, maxAttempts: 3, lockMinutes: 15, now: () => new Date(clock) });
  userSvc = new UserService(users, audit);
});

const root: Actor = { id: 'superadmin', name: 'root', role: Role.SuperAdmin };

describe('AuthService', () => {
  it('separa os logins da plataforma e da carteira de clientes', async () => {
    await userSvc.create(root, { username: 'ana', name: 'Ana', password: 'senha-forte-123', role: Role.Admin });
    await expect(auth.login('root', SUPER.password, null, 'workspace')).rejects.toThrow();
    await expect(auth.login('ana', 'senha-forte-123', null, 'platform')).rejects.toThrow();
    expect((await auth.login('root', SUPER.password, null, 'platform')).role).toBe(Role.SuperAdmin);
    expect((await auth.login('ana', 'senha-forte-123', null, 'workspace')).role).toBe(Role.Admin);
  });
  it('superadmin do .env entra e não existe no banco', async () => {
    const a = await auth.login('root', SUPER.password);
    expect(a.role).toBe(Role.SuperAdmin);
    expect(await users.findByUsername('root')).toBeNull();
  });

  it('recusa senha errada com mensagem genérica', async () => {
    await expect(auth.login('root', 'errada')).rejects.toThrow('Usuário ou senha inválidos');
    await expect(auth.login('ninguem', 'x')).rejects.toThrow('Usuário ou senha inválidos');
  });

  it('bloqueia após N tentativas e libera depois do tempo', async () => {
    for (let i = 0; i < 3; i++) await expect(auth.login('root', 'errada')).rejects.toThrow();
    await expect(auth.login('root', SUPER.password)).rejects.toThrow(/bloqueado/i);
    clock += 16 * 60_000;
    expect((await auth.login('root', SUPER.password)).role).toBe(Role.SuperAdmin);
  });

  it('exige senha forte para o superadmin no boot', async () => {
    await expect(AuthService.create(users, audit, { superAdmin: { username: 'root', password: 'curta' } })).rejects.toThrow(
      /SUPERADMIN_PASSWORD/,
    );
  });

  it('usuário criado pelo admin consegue entrar', async () => {
    const admin = await userSvc.create(root, { username: 'ana', name: 'Ana', password: 'senha-forte-123', role: Role.Admin });
    const a = await auth.login('ana', 'senha-forte-123');
    expect(a).toMatchObject({ id: admin.id, role: Role.Admin });
  });

  it('usuário desativado não entra', async () => {
    const u = await userSvc.create(root, { username: 'bia', name: 'Bia', password: 'senha-forte-123', role: Role.Viewer });
    await userSvc.setActive(root, u.id, false);
    await expect(auth.login('bia', 'senha-forte-123')).rejects.toThrow('Usuário ou senha inválidos');
  });
});

describe('UserService', () => {
  it('admin cria moderador mas não cria admin', async () => {
    const admin: Actor = { id: 'a1', name: 'Ana', role: Role.Admin };
    await userSvc.create(admin, { username: 'mod', name: 'Mod', password: 'senha-forte-123', role: Role.Moderator });
    await expect(
      userSvc.create(admin, { username: 'adm2', name: 'X', password: 'senha-forte-123', role: Role.Admin }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('ninguém cria superadmin pela aplicação', async () => {
    await expect(
      userSvc.create(root, { username: 'r2', name: 'R', password: 'senha-forte-123', role: Role.SuperAdmin }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('não permite usar o username do superadmin', async () => {
    const svc = new UserService(users, audit, { reserved: ['root'] });
    await expect(
      svc.create(root, { username: 'ROOT', name: 'R', password: 'senha-forte-123', role: Role.Admin }),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it('valida senha mínima e username', async () => {
    await expect(userSvc.create(root, { username: 'a b', name: 'X', password: 'senha-forte-123', role: Role.Viewer })).rejects.toBeInstanceOf(DomainError);
    await expect(userSvc.create(root, { username: 'ok', name: 'X', password: 'curta', role: Role.Viewer })).rejects.toBeInstanceOf(DomainError);
  });

  it('nunca expõe o hash e audita a criação', async () => {
    const u = await userSvc.create(root, { username: 'carlos', name: 'Carlos', password: 'senha-forte-123', role: Role.Viewer });
    expect(JSON.stringify(u)).not.toContain('argon2');
    const [e] = await audit.list({ entityType: 'user' });
    expect(e.action).toBe('user.created');
    expect(JSON.stringify(e)).not.toContain('argon2');
  });
});
