import { beforeEach, describe, expect, it } from 'bun:test';
import { InMemoryAuditLog } from '../../../src/Audit/Infrastructure/InMemoryAuditLog';
import { FlagService } from '../../../src/Flags/Application/FlagService';
import { inRollout, stageAllows } from '../../../src/Flags/Domain/FeatureFlag';
import { InMemoryFlagStore } from '../../../src/Flags/Infrastructure/InMemoryFlagStore';
import { Role, type Actor } from '../../../src/Identity/Domain/Role';
import { DomainError, ForbiddenError } from '../../../src/Shared/Domain/DomainError';

const root: Actor = { id: 'superadmin', name: 'root', role: Role.SuperAdmin };
const acc = (id: string, channel: 'stable' | 'default' | 'canary' = 'default'): Actor => ({ id, name: id, role: Role.Admin, plan: 'ENTERPRISE', account: id, channel });
const CANARY = 'ui.compact_table' as const;

let svc: FlagService;
let audit: InMemoryAuditLog;
beforeEach(() => {
  audit = new InMemoryAuditLog();
  svc = new FlagService(new InMemoryFlagStore(), audit);
});

describe('Rollout gradual', () => {
  it('é determinístico por conta e flag, e monotônico no percentual', () => {
    expect(inRollout('conta-1', CANARY, 0)).toBe(false);
    expect(inRollout('conta-1', CANARY, 100)).toBe(true);
    const ids = Array.from({ length: 1000 }, (_, i) => `conta-${i}`);
    const at30 = ids.filter((id) => inRollout(id, CANARY, 30));
    expect(at30.length).toBeGreaterThan(230);
    expect(at30.length).toBeLessThan(370);
    // quem entrou em 30% continua em 60% (subir o percentual nunca tira ninguém)
    expect(at30.every((id) => inRollout(id, CANARY, 60))).toBe(true);
    expect(inRollout('conta-7', CANARY, 30)).toBe(inRollout('conta-7', CANARY, 30));
  });

  it('anéis: a feature chega aos canais do estágio dela para trás; o % libera o próximo anel', () => {
    // canary: só o canal canary; o % vale para o canal padrão; o estável nunca
    expect(stageAllows({ stage: 'canary', percent: 0 }, 'canary', 'x', CANARY)).toBe(true);
    expect(stageAllows({ stage: 'canary', percent: 0 }, 'default', 'x', CANARY)).toBe(false);
    expect(stageAllows({ stage: 'canary', percent: 100 }, 'default', 'x', CANARY)).toBe(true);
    expect(stageAllows({ stage: 'canary', percent: 100 }, 'stable', 'x', CANARY)).toBe(false);
    // padrão: canary e padrão; o % vale para o estável
    expect(stageAllows({ stage: 'default', percent: 0 }, 'default', 'x', CANARY)).toBe(true);
    expect(stageAllows({ stage: 'default', percent: 0 }, 'stable', 'x', CANARY)).toBe(false);
    expect(stageAllows({ stage: 'default', percent: 100 }, 'stable', 'x', CANARY)).toBe(true);
    // estável: todos
    expect(stageAllows({ stage: 'stable', percent: 0 }, 'stable', 'x', CANARY)).toBe(true);
  });
});

describe('Feature canary', () => {
  it('nasce só para contas no canal canary', async () => {
    expect(await svc.isEnabled(acc('a', 'canary'), CANARY)).toBe(true);
    expect(await svc.isEnabled(acc('b'), CANARY)).toBe(false);
    expect(await svc.isEnabled(acc('c', 'stable'), CANARY)).toBe(false);
  });

  it('rollout de 100% libera para o canal padrão, mas conta fixada no estável continua fora', async () => {
    await svc.setRollout(root, CANARY, { stage: 'canary', percent: 100 });
    expect(await svc.isEnabled(acc('b'), CANARY)).toBe(true);
    expect(await svc.isEnabled(acc('c', 'stable'), CANARY)).toBe(false);
  });

  it('promover para padrão libera o canal padrão; promover para estável libera todos', async () => {
    await svc.setRollout(root, CANARY, { stage: 'default', percent: 0 });
    expect(await svc.isEnabled(acc('b'), CANARY)).toBe(true);
    expect(await svc.isEnabled(acc('c', 'stable'), CANARY)).toBe(false);
    await svc.setRollout(root, CANARY, { stage: 'stable', percent: 0 });
    expect(await svc.isEnabled(acc('c', 'stable'), CANARY)).toBe(true);
  });

  it('kill switch global desliga até no canary; override por usuário continua valendo', async () => {
    await svc.set(root, CANARY, null, false);
    expect(await svc.isEnabled(acc('a', 'canary'), CANARY)).toBe(false);
    await svc.set(root, CANARY, 'c', true);
    expect(await svc.isEnabled(acc('c', 'stable'), CANARY)).toBe(true);
  });

  it('o global "ligado" não fura a conta fixada no estável', async () => {
    await svc.set(root, CANARY, null, true);
    expect(await svc.isEnabled(acc('c', 'stable'), CANARY)).toBe(false);
    expect(await svc.isEnabled(acc('a', 'canary'), CANARY)).toBe(true);
  });

  it('usuários de uma conta seguem o canal e o sorteio da conta', async () => {
    await svc.setRollout(root, CANARY, { stage: 'canary', percent: 50 });
    const owner = acc('conta-42');
    const member: Actor = { ...owner, id: 'membro-1', role: Role.Moderator };
    expect(await svc.isEnabled(member, CANARY)).toBe(await svc.isEnabled(owner, CANARY));
  });

  it('valida, restringe ao superadmin, audita e avisa quem está ouvindo', async () => {
    const seen: string[] = [];
    svc.onChange((e) => seen.push(e.key ?? '*'));
    await expect(svc.setRollout(acc('a'), CANARY, { stage: 'stable', percent: 100 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(svc.setRollout(root, CANARY, { stage: 'canary', percent: 101 })).rejects.toBeInstanceOf(DomainError);
    await expect(svc.setRollout(root, CANARY, { stage: 'ga' as never, percent: 10 })).rejects.toBeInstanceOf(DomainError);
    await svc.setRollout(root, CANARY, { stage: 'canary', percent: 25 });
    await svc.set(root, CANARY, null, false);
    expect(seen).toEqual([CANARY, CANARY]);
    const actions = (await audit.list({ entityType: 'flag' })).map((x) => x.action).sort();
    expect(actions).toEqual(['flag.rollout_changed', 'flag.set']);
  });

  it('lista estágio e percentual atuais', async () => {
    await svc.setRollout(root, CANARY, { stage: 'canary', percent: 10 });
    const f = (await svc.list(root)).find((x) => x.key === CANARY)!;
    expect(f).toMatchObject({ stage: 'canary', percent: 10 });
  });
});
