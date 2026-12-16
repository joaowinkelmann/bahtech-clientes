/** Catálogo de flags: a fonte da verdade fica no código, o banco só guarda overrides. */
import type { Plan } from '../../Billing/Domain/Plan';
import { DomainError } from '../../Shared/Domain/DomainError';

interface FlagDef {
  defaultEnabled: boolean;
  description: string;
  /** Plano mínimo que dá direito à feature. null = todos os planos. */
  minPlan: Plan | null;
  /** Estágio inicial: "canary" só liga para contas no canal canary (ou no sorteio do rollout). */
  stage: Stage;
}

/**
 * Anéis de release, do mais novo ao mais estável. A conta escolhe um canal (o mesmo vocabulário)
 * e a feature avança de anel em anel: canary -> padrão -> estável.
 */
export type ReleaseChannel = 'canary' | 'default' | 'stable';
export const CHANNELS: ReleaseChannel[] = ['stable', 'default', 'canary'];
export type Stage = ReleaseChannel;
export const STAGES: Stage[] = ['canary', 'default', 'stable'];
const RING: Record<ReleaseChannel, number> = { canary: 0, default: 1, stable: 2 };
export const nextStage = (s: Stage): Stage | null => STAGES[RING[s] + 1] ?? null;
export const previousStage = (s: Stage): Stage | null => STAGES[RING[s] - 1] ?? null;
export const isChannel = (c: unknown): c is ReleaseChannel => typeof c === 'string' && (CHANNELS as string[]).includes(c);

export interface Rollout {
  stage: Stage;
  /** % das contas do próximo anel que já recebem a feature (rollout gradual). */
  percent: number;
}
export interface FlagRollout extends Rollout {
  key: FlagKey;
}

/** FNV-1a 32 bits: sorteio estável por (conta, flag), sem estado. */
function bucket(accountId: string, key: string): number {
  let h = 0x811c9dc5;
  for (const ch of `${key}:${accountId}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) % 100;
}

/** A conta está dentro do rollout? Subir o percentual nunca tira quem já estava. */
export const inRollout = (accountId: string, key: string, percent: number) => bucket(accountId, key) < percent;

/** O canal recebe a feature se estiver no anel dela ou antes; o anel seguinte, conforme o %. */
export function stageAllows(r: Rollout, channel: ReleaseChannel, accountId: string, key: string): boolean {
  const gap = RING[channel] - RING[r.stage];
  if (gap <= 0) return true;
  if (gap === 1) return inRollout(accountId, key, r.percent);
  return false;
}

export function validateRollout(r: Rollout): Rollout {
  if (!STAGES.includes(r.stage)) throw new DomainError('Estágio inválido', 'stage');
  if (!Number.isInteger(r.percent) || r.percent < 0 || r.percent > 100) throw new DomainError('Percentual deve ser de 0 a 100', 'percent');
  return { stage: r.stage, percent: r.percent };
}

export const FLAGS = {
  'customers.export_csv': { defaultEnabled: true, minPlan: 'PRO', stage: 'stable', description: 'Exportar a carteira em CSV' },
  'customers.history': { defaultEnabled: true, minPlan: null, stage: 'stable', description: 'Linha do tempo de auditoria na tela' },
  'mcp.access': { defaultEnabled: true, minPlan: 'ENTERPRISE', stage: 'stable', description: 'Acesso ao servidor MCP' },
  'ui.dark_mode': { defaultEnabled: true, minPlan: 'PRO', stage: 'stable', description: 'Tema escuro' },
  'ui.compact_table': { defaultEnabled: true, minPlan: null, stage: 'canary', description: 'Nova tabela compacta (canary)' },
} as const satisfies Record<string, FlagDef>;

export type FlagKey = keyof typeof FLAGS;
export const defaultRollout = (key: FlagKey): Rollout => ({ stage: FLAGS[key].stage, percent: 0 });
export const FLAG_KEYS = Object.keys(FLAGS) as FlagKey[];
export const isFlagKey = (k: string): k is FlagKey => k in FLAGS;

/** userId null = override global (todos os usuários). */
export interface FlagOverride {
  key: FlagKey;
  userId: string | null;
  enabled: boolean;
}

export interface FlagStore {
  list(): Promise<FlagOverride[]>;
  rollouts(): Promise<FlagRollout[]>;
  saveRollout(r: FlagRollout): Promise<void>;
  upsert(o: FlagOverride): Promise<void>;
  remove(key: FlagKey, userId: string | null): Promise<void>;
}

/** (Legado, sem plano) Precedência: override do usuário > override global > padrão do catálogo. */
export function resolveFlags(userId: string, overrides: FlagOverride[]): Record<FlagKey, boolean> {
  const out = {} as Record<FlagKey, boolean>;
  for (const key of FLAG_KEYS) {
    const mine = overrides.find((o) => o.key === key && o.userId === userId);
    const global = overrides.find((o) => o.key === key && o.userId === null);
    out[key] = (mine ?? global)?.enabled ?? FLAGS[key].defaultEnabled;
  }
  return out;
}
