/** Catálogo de flags: a fonte da verdade fica no código, o banco só guarda overrides. */
export const FLAGS = {
  'customers.export_csv': { defaultEnabled: false, description: 'Exportar a carteira em CSV' },
  'customers.history': { defaultEnabled: true, description: 'Linha do tempo de auditoria na tela' },
  'mcp.access': { defaultEnabled: true, description: 'Acesso ao servidor MCP' },
} as const;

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

/** Precedência: override do usuário > override global > padrão do catálogo. */
export function resolveFlags(userId: string, overrides: FlagOverride[]): Record<FlagKey, boolean> {
  const out = {} as Record<FlagKey, boolean>;
  for (const key of FLAG_KEYS) {
    const mine = overrides.find((o) => o.key === key && o.userId === userId);
    const global = overrides.find((o) => o.key === key && o.userId === null);
    out[key] = (mine ?? global)?.enabled ?? FLAGS[key].defaultEnabled;
  }
  return out;
}
