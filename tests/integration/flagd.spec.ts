import { beforeAll, describe, expect, it } from 'bun:test';
import { FlagdProvider } from '@openfeature/flagd-provider';
import { InMemoryAuditLog } from '../../src/Audit/Infrastructure/InMemoryAuditLog';
import { FlagService } from '../../src/Flags/Application/FlagService';
import { InMemoryFlagStore } from '../../src/Flags/Infrastructure/InMemoryFlagStore';
import { Role } from '../../src/Identity/Domain/Role';

// Roda com um flagd servindo flags/flags.flagd.json (ver README). No CI: service container.
const port = process.env.TEST_FLAGD_PORT;
const d = port ? describe : describe.skip;

d('flagd (flags como código)', () => {
  let svc: FlagService;
  beforeAll(() => {
    svc = new FlagService(
      new InMemoryFlagStore(),
      new InMemoryAuditLog(),
      new FlagdProvider({ host: process.env.TEST_FLAGD_HOST ?? '127.0.0.1', port: Number(port), resolverType: 'rpc' }),
    );
  });

  it('aplica o targeting por papel e plano do arquivo versionado', async () => {
    const admin = await svc.evaluate({ id: 'a', name: 'A', role: Role.Admin, plan: 'ENTERPRISE' });
    const viewer = await svc.evaluate({ id: 'v', name: 'V', role: Role.Viewer, plan: 'ENTERPRISE' });
    const freeAdmin = await svc.evaluate({ id: 'f', name: 'F', role: Role.Admin, plan: 'FREE' });
    expect(admin['customers.export_csv']).toBe(true);
    expect(viewer['customers.export_csv']).toBe(false);
    expect(viewer['mcp.access']).toBe(false);
    expect(admin['mcp.access']).toBe(true);
    expect([freeAdmin['ui.dark_mode'], freeAdmin['customers.export_csv'], freeAdmin['mcp.access']]).toEqual([false, false, false]);
  });

  it('canary por canal da conta, também no flagd', async () => {
    const base = { name: 'X', role: Role.Admin, plan: 'FREE' as const };
    expect((await svc.evaluate({ ...base, id: 'c1', channel: 'canary' }))['ui.compact_table']).toBe(true);
    expect((await svc.evaluate({ ...base, id: 'c2', channel: 'stable' }))['ui.compact_table']).toBe(false);
    expect((await svc.evaluate({ ...base, id: 'c3' }))['ui.compact_table']).toBe(false);
  });

  it('console fica somente leitura', async () => {
    expect(svc.editable).toBe(false);
    expect(svc.providerName).toBe('flagd');
  });
});
