import { readFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';

export interface ContainerSample {
  source: 'cgroup' | 'process';
  cpuPercent: number | null;
  cpuLimitCores: number;
  memoryBytes: number;
  memoryLimitBytes: number | null;
  uptimeSeconds: number;
}

/**
 * Lê o cgroup v2 do próprio container: é o que o Docker usa para limitar CPU e memória,
 * então os números batem com `docker stats`. Fora de container, cai nas métricas do processo.
 */
export class CgroupProbe {
  private last: { usageUsec: number; at: number } | null = null;
  constructor(private readonly root = '/sys/fs/cgroup', private readonly now = () => performance.now()) {}

  private async read(name: string) {
    return (await readFile(join(this.root, name), 'utf8')).trim();
  }

  async sample(): Promise<ContainerSample> {
    try {
      const [cpuMax, cpuStat, memCur, memMax] = await Promise.all(['cpu.max', 'cpu.stat', 'memory.current', 'memory.max'].map((f) => this.read(f)));
      const [quota, period] = cpuMax.split(/\s+/);
      const cores = quota === 'max' ? availableParallelism() : Number(quota) / Number(period);
      const usageUsec = Number(/usage_usec\s+(\d+)/.exec(cpuStat)?.[1] ?? 0);
      const at = this.now();
      let cpuPercent: number | null = null;
      if (this.last && at > this.last.at) {
        cpuPercent = ((usageUsec - this.last.usageUsec) / 1000 / (at - this.last.at) / cores) * 100;
      }
      this.last = { usageUsec, at };
      return {
        source: 'cgroup',
        cpuPercent: cpuPercent === null ? null : Math.max(0, Math.min(100, cpuPercent)),
        cpuLimitCores: Math.round(cores * 100) / 100,
        memoryBytes: Number(memCur),
        memoryLimitBytes: memMax === 'max' ? null : Number(memMax),
        uptimeSeconds: Math.round(process.uptime()),
      };
    } catch {
      const usageUsec = process.cpuUsage().user + process.cpuUsage().system;
      const at = this.now();
      const cores = availableParallelism();
      const cpuPercent = this.last ? ((usageUsec - this.last.usageUsec) / 1000 / Math.max(1, at - this.last.at) / cores) * 100 : null;
      this.last = { usageUsec, at };
      return {
        source: 'process',
        cpuPercent,
        cpuLimitCores: cores,
        memoryBytes: process.memoryUsage().rss,
        memoryLimitBytes: null,
        uptimeSeconds: Math.round(process.uptime()),
      };
    }
  }
}
