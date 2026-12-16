/** Planos comerciais de quem assina o back-office. Cada plano inclui tudo do anterior. */
export const Plan = { Free: 'FREE', Pro: 'PRO', Enterprise: 'ENTERPRISE' } as const;
export type Plan = (typeof Plan)[keyof typeof Plan];
export const PLANS = Object.values(Plan);

const RANK: Record<Plan, number> = { FREE: 0, PRO: 1, ENTERPRISE: 2 };

/** O plano `have` cobre o requisito `need`? Sem requisito, qualquer plano serve. */
export const planAllows = (have: Plan | undefined, need: Plan | null | undefined) => !need || RANK[have ?? 'FREE'] >= RANK[need];
export const isPlan = (v: string): v is Plan => v in RANK;

export const maxPlan = (a: Plan, b: Plan): Plan => (RANK[a] >= RANK[b] ? a : b);
export const planAbove = (a: Plan, b: Plan) => RANK[a] > RANK[b];

export interface Subscription {
  plan: Plan;
  trialPlan: Plan | null;
  trialEndsAt: Date | null;
}

/** Plano que vale agora: o contratado, ou o do trial enquanto ele estiver vigente. */
export function effectivePlan(s: Subscription, now: Date): Plan {
  return s.trialPlan && s.trialEndsAt && s.trialEndsAt > now ? maxPlan(s.plan, s.trialPlan) : s.plan;
}
