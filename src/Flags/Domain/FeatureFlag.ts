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

export type Stage = 'ga' | 'canary';
export const STAGES: Stage[] = ['ga', 'canary'];
/** Canal de release da conta. "stable" fixa a conta fora de qualquer canary (volta instantânea). */
export type ReleaseChannel = 'stable' | 'default' | 'canary';
export const CHANNELS: ReleaseChannel[] = ['stable', 'default', 'canary'];
export const isChannel = (c: unknown): c is ReleaseChannel => typeof c === 'string' && (CHANNELS as string[]).includes(c);

export interface Rollout {
  stage: Stage;
  /** % das contas do canal padrão que recebem a feature canary. */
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

export function stageAllows(r: Rollout, channel: ReleaseChannel, accountId: string, key: string): boolean {
  if (r.stage === 'ga') return true;
  if (channel === 'canary') return true;
  if (channel === 'stable') return false;
  return inRollout(accountId, key, r.percent);
}

export function validateRollout(r: Rollout): Rollout {
  if (!STAGES.includes(r.stage)) throw new DomainError('Estágio inválido', 'stage');
  if (!Number.isInteger(r.percent) || r.percent < 0 || r.percent > 100) throw new DomainError('Percentual deve ser de 0 a 100', 'percent');
  return { stage: r.stage, percent: r.percent };
}

export const FLAGS = {
  'customers.export_csv': { defaultEnabled: true, minPlan: 'PRO', stage: 'ga', description: 'Exportar a carteira em CSV' },
  'customers.history': { defaultEnabled: true, minPlan: null, stage: 'ga', description: 'Linha do tempo de auditoria na tela' },
  'mcp.access': { defaultEnabled: true, minPlan: 'ENTERPRISE', stage: 'ga', description: 'Acesso ao servidor MCP' },
  'ui.dark_mode': { defaultEnabled: true, minPlan: 'PRO', stage: 'ga', description: 'Tema escuro' },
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
