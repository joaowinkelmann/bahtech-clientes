interface Hit { at: number; route: string; status: number; ms: number }

/** Métricas HTTP em memória: janela deslizante para o painel e contadores totais para /metrics. */
export class RequestMetrics {
  private hits: Hit[] = [];
  private total = { requests: 0, errors5xx: 0 };
  constructor(private readonly windowMs = 5 * 60_000, private readonly now = () => Date.now(), private readonly max = 50_000) {}

  record(route: string, status: number, ms: number) {
    this.total.requests++;
    if (status >= 500) this.total.errors5xx++;
    this.hits.push({ at: this.now(), route, status, ms });
    if (this.hits.length > this.max) this.hits.splice(0, this.hits.length - this.max);
  }

  totals() {
    return { ...this.total };
  }

  snapshot() {
    const from = this.now() - this.windowMs;
    this.hits = this.hits.filter((h) => h.at >= from);
    const durations = this.hits.map((h) => h.ms).sort((a, b) => a - b);
    const pct = (p: number) => (durations.length ? durations[Math.min(durations.length - 1, Math.ceil(p * durations.length) - 1)] : 0);
    const byRoute = new Map<string, number>();
    for (const h of this.hits) byRoute.set(h.route, (byRoute.get(h.route) ?? 0) + 1);
    return {
      windowSeconds: this.windowMs / 1000,
      requests: this.hits.length,
      errors5xx: this.hits.filter((h) => h.status >= 500).length,
      p50Ms: pct(0.5),
      p95Ms: pct(0.95),
      topRoutes: [...byRoute].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([route, count]) => ({ route, count })),
    };
  }
}
