/** Catálogo de flags: a fonte da verdade fica no código, o banco só guarda overrides. */
import type { Plan } from '../../Billing/Domain/Plan';

interface FlagDef {
  defaultEnabled: boolean;
  description: string;
  /** Plano mínimo que dá direito à feature. null = todos os planos. */
  minPlan: Plan | null;
}

export const FLAGS = {
  'customers.export_csv': { defaultEnabled: true, minPlan: 'PRO', description: 'Exportar a carteira em CSV' },
  'customers.history': { defaultEnabled: true, minPlan: null, description: 'Linha do tempo de auditoria na tela' },
  'mcp.access': { defaultEnabled: true, minPlan: 'ENTERPRISE', description: 'Acesso ao servidor MCP' },
  'ui.dark_mode': { defaultEnabled: true, minPlan: 'PRO', description: 'Tema escuro' },
} as const satisfies Record<string, FlagDef>;

export type FlagKey = keyof typeof FLAGS;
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
