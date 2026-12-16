import { describe, expect, it } from 'bun:test';
import { can, canManageRole, Role } from '../../../src/Identity/Domain/Role';

describe('RBAC', () => {
  it('leitor só lê', () => {
    expect(can(Role.Viewer, 'customers:read')).toBe(true);
    expect(can(Role.Viewer, 'customers:create')).toBe(false);
    expect(can(Role.Viewer, 'customers:read_pii')).toBe(false);
  });

  it('moderador cadastra, edita e ativa/suspende, mas não inativa', () => {
    for (const p of ['customers:create', 'customers:update', 'customers:activate', 'customers:suspend'] as const) {
      expect(can(Role.Moderator, p)).toBe(true);
    }
    expect(can(Role.Moderator, 'customers:inactivate')).toBe(false);
    expect(can(Role.Moderator, 'audit:read')).toBe(false);
  });

  it('admin inativa, reativa, lê auditoria e gerencia usuários', () => {
    for (const p of ['customers:inactivate', 'customers:reactivate', 'audit:read', 'users:manage'] as const) {
      expect(can(Role.Admin, p)).toBe(true);
    }
    expect(can(Role.Admin, 'customers:anonymize')).toBe(false);
  });

  it('superadmin pode tudo', () => {
    expect(can(Role.SuperAdmin, 'customers:anonymize')).toBe(true);
    expect(can(Role.SuperAdmin, 'system:read')).toBe(true);
  });

  it('cada papel só gerencia papéis abaixo dele', () => {
    expect(canManageRole(Role.Admin, Role.Moderator)).toBe(true);
    expect(canManageRole(Role.Admin, Role.Admin)).toBe(false);
    expect(canManageRole(Role.SuperAdmin, Role.Admin)).toBe(true);
    expect(canManageRole(Role.SuperAdmin, Role.SuperAdmin)).toBe(false);
    expect(canManageRole(Role.Moderator, Role.Viewer)).toBe(false);
  });
});
