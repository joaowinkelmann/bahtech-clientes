import type { Actor } from '../../Identity/Domain/Role';
import { authorize } from '../../Shared/Domain/Authorize';
import type { ContainerSample } from '../Infrastructure/CgroupProbe';
import type { DbNodeStatus } from '../Infrastructure/PostgresProbe';
import type { RequestMetrics } from './RequestMetrics';

export interface SystemProbes {
  container(): Promise<ContainerSample>;
  databases(): Promise<DbNodeStatus[]>;
}

export class SystemService {
  constructor(
    private readonly probes: SystemProbes,
    private readonly metrics: RequestMetrics,
    private readonly info: { version: string; commit: string; builtAt: string; environment: string; persistence: string },
  ) {}

  async overview(actor: Actor) {
    authorize(actor, 'system:read');
    const [container, databases] = await Promise.all([this.probes.container(), this.probes.databases()]);
    const down = databases.filter((d) => !d.up).length;
    const status: 'ok' | 'down' | 'degraded' = down === 0 ? 'ok' : databases[0] && !databases[0].up ? 'down' : 'degraded';
    return {
      status,
      app: { ...this.info, bun: Bun.version, pid: process.pid, hostname: process.env.HOSTNAME ?? 'local' },
      container,
      databases,
      http: this.metrics.snapshot(),
      at: new Date().toISOString(),
    };
  }

  /** Formato de exposição do Prometheus. */
  async prometheus(): Promise<string> {
    const c = await this.probes.container();
    const dbs = await this.probes.databases();
    const t = this.metrics.totals();
    const s = this.metrics.snapshot();
    const lines = [
      '# TYPE bahtech_http_requests_total counter',
      `bahtech_http_requests_total ${t.requests}`,
      '# TYPE bahtech_http_errors_5xx_total counter',
      `bahtech_http_errors_5xx_total ${t.errors5xx}`,
      '# TYPE bahtech_http_latency_p95_ms gauge',
      `bahtech_http_latency_p95_ms ${s.p95Ms}`,
      '# TYPE bahtech_container_memory_bytes gauge',
      `bahtech_container_memory_bytes ${c.memoryBytes}`,
      '# TYPE bahtech_container_cpu_percent gauge',
      `bahtech_container_cpu_percent ${c.cpuPercent ?? 0}`,
      '# TYPE bahtech_db_up gauge',
      ...dbs.map((d, i) => `bahtech_db_up{node="${i}",role="${d.role}"} ${d.up ? 1 : 0}`),
      '# TYPE bahtech_build_info gauge',
      `bahtech_build_info{version="${this.info.version}",commit="${this.info.commit}"} 1`,
    ];
    return lines.join('\n') + '\n';
  }
}
