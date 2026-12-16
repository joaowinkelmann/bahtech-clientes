/** Planos comerciais de quem assina o back-office. Cada plano inclui tudo do anterior. */
export const Plan = { Free: 'FREE', Pro: 'PRO', Enterprise: 'ENTERPRISE' } as const;
export type Plan = (typeof Plan)[keyof typeof Plan];
export const PLANS = Object.values(Plan);

const RANK: Record<Plan, number> = { FREE: 0, PRO: 1, ENTERPRISE: 2 };

/** O plano `have` cobre o requisito `need`? Sem requisito, qualquer plano serve. */
export const planAllows = (have: Plan | undefined, need: Plan | null | undefined) => !need || RANK[have ?? 'FREE'] >= RANK[need];
export const isPlan = (v: string): v is Plan => v in RANK;
