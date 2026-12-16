import { beforeEach, describe, expect, it } from 'bun:test';
import { FlagService } from '../../../src/Flags/Application/FlagService';
import { InMemoryFlagStore } from '../../../src/Flags/Infrastructure/InMemoryFlagStore';
import { InMemoryAuditLog } from '../../../src/Audit/Infrastructure/InMemoryAuditLog';
import { Role, type Actor } from '../../../src/Identity/Domain/Role';
import { DomainError, ForbiddenError } from '../../../src/Shared/Domain/DomainError';

const root: Actor = { id: 'superadmin', name: 'root', role: Role.SuperAdmin };
const ana: Actor = { id: 'u-ana', name: 'Ana', role: Role.Admin, plan: 'ENTERPRISE' };
const bia: Actor = { id: 'u-bia', name: 'Bia', role: Role.Admin, plan: 'ENTERPRISE' };

let svc: FlagService;
let audit: InMemoryAuditLog;
beforeEach(() => {
  audit = new InMemoryAuditLog();
  svc = new FlagService(new InMemoryFlagStore(), audit);
});

describe('FlagService', () => {
  it('sem override vale o padrão do catálogo', async () => {
    const f = await svc.evaluate(ana);
    expect(f['customers.export_csv']).toBe(true);
    expect(f['mcp.access']).toBe(true);
  });

  it('override global vale para todos; override do usuário vence o global', async () => {
    await svc.set(root, 'customers.export_csv', null, false);
    expect((await svc.evaluate(ana))['customers.export_csv']).toBe(false);
    await svc.set(root, 'customers.export_csv', null, true);
    expect((await svc.evaluate(ana))['customers.export_csv']).toBe(true);
    await svc.set(root, 'customers.export_csv', 'u-bia', false);
    expect((await svc.evaluate(bia))['customers.export_csv']).toBe(false);
    expect((await svc.evaluate(ana))['customers.export_csv']).toBe(true);
  });

  it('remover override volta ao padrão', async () => {
    await svc.set(root, 'mcp.access', 'u-ana', false);
    expect(await svc.isEnabled(ana, 'mcp.access')).toBe(false);
    await svc.set(root, 'mcp.access', 'u-ana', null);
    expect(await svc.isEnabled(ana, 'mcp.access')).toBe(true);
  });

  it('superadmin sempre tem tudo ligado (não se tranca para fora)', async () => {
    await svc.set(root, 'mcp.access', null, false);
    expect(await svc.isEnabled(root, 'mcp.access')).toBe(true);
  });

  it('só superadmin gerencia flags', async () => {
    await expect(svc.set(ana, 'mcp.access', null, false)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(svc.list(ana)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('recusa flag fora do catálogo', async () => {
    await expect(svc.set(root, 'nao.existe' as never, null, true)).rejects.toBeInstanceOf(DomainError);
  });

  it('audita cada mudança', async () => {
    await svc.set(root, 'customers.export_csv', 'u-ana', true);
    const [e] = await audit.list({ entityType: 'flag' });
    expect(e).toMatchObject({ action: 'flag.set', entityId: 'customers.export_csv' });
    expect(e.after).toEqual({ scope: 'u-ana', enabled: true });
  });

  it('lista catálogo com overrides', async () => {
    await svc.set(root, 'customers.export_csv', 'u-ana', true);
    const l = await svc.list(root);
    const csv = l.find((f) => f.key === 'customers.export_csv')!;
    expect(csv.defaultEnabled).toBe(true);
    expect(csv.minPlan).toBe('PRO');
    expect(csv.overrides).toEqual([{ userId: 'u-ana', enabled: true }]);
  });
});

describe('Provider OpenFeature plugável', () => {
  it('usa um provider externo (ex.: flagd/Unleash) e trava a edição local', async () => {
    const { InMemoryProvider } = await import('@openfeature/server-sdk');
    const external = new InMemoryProvider({
      'customers.export_csv': {
        variants: { on: true, off: false },
        defaultVariant: 'off',
        disabled: false,
        contextEvaluator: (ctx) => (ctx.role === 'ADMIN' ? 'on' : 'off'),
      },
    });
    const ext = new FlagService(new InMemoryFlagStore(), audit, external);
    expect((await ext.evaluate(ana))['customers.export_csv']).toBe(true);
    expect((await ext.evaluate({ id: 'v', name: 'V', role: Role.Viewer }))['customers.export_csv']).toBe(false);
    // flag ausente no provider externo cai no padrão do catálogo
    expect((await ext.evaluate(ana))['mcp.access']).toBe(true);
    await expect(ext.set(root, 'mcp.access', null, false)).rejects.toThrow(/externamente/);
    expect((await ext.list(root))[0]).toMatchObject({ editable: false, provider: 'in-memory' });
  });
});
