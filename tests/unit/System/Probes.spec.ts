import { describe, expect, it } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CgroupProbe } from '../../../src/System/Infrastructure/CgroupProbe';
import { RequestMetrics } from '../../../src/System/Application/RequestMetrics';

function fakeCgroup(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'cg-'));
  for (const [k, v] of Object.entries(files)) writeFileSync(join(dir, k), v);
  return dir;
}

describe('CgroupProbe', () => {
  it('lê limites e calcula CPU% entre amostras', async () => {
    const dir = fakeCgroup({ 'cpu.max': '100000 100000', 'cpu.stat': 'usage_usec 1000000\n', 'memory.current': '104857600', 'memory.max': '402653184' });
    let now = 0;
    const p = new CgroupProbe(dir, () => now);
    const first = await p.sample();
    expect(first.source).toBe('cgroup');
    expect(first.cpuLimitCores).toBe(1);
    expect(first.memoryBytes).toBe(104857600);
    expect(first.memoryLimitBytes).toBe(402653184);
    writeFileSync(join(dir, 'cpu.stat'), 'usage_usec 1500000\n');
    now = 1000; // 1s depois, 0,5s de CPU num limite de 1 core
    expect((await p.sample()).cpuPercent).toBeCloseTo(50, 0);
  });

  it('sem limite ("max") usa número de CPUs do host', async () => {
    const dir = fakeCgroup({ 'cpu.max': 'max 100000', 'cpu.stat': 'usage_usec 0', 'memory.current': '1', 'memory.max': 'max' });
    const s = await new CgroupProbe(dir, () => 0).sample();
    expect(s.cpuLimitCores).toBeGreaterThan(0);
    expect(s.memoryLimitBytes).toBeNull();
  });

  it('fora de container cai no processo', async () => {
    const s = await new CgroupProbe('/nao/existe').sample();
    expect(s.source).toBe('process');
    expect(s.memoryBytes).toBeGreaterThan(0);
  });
});

describe('RequestMetrics', () => {
  it('conta, separa erros e calcula p95 na janela', () => {
    let now = 0;
    const m = new RequestMetrics(60_000, () => now);
    for (let i = 1; i <= 100; i++) m.record('GET /api/customers', 200, i);
    m.record('POST /api/customers', 500, 5);
    const s = m.snapshot();
    expect(s.requests).toBe(101);
    expect(s.errors5xx).toBe(1);
    expect(s.p95Ms).toBe(95);
    expect(s.topRoutes[0]).toMatchObject({ route: 'GET /api/customers', count: 100 });
    now = 120_000;
    expect(m.snapshot().requests).toBe(0);
    expect(m.totals().requests).toBe(101);
  });
});
