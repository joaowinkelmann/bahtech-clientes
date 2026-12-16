import { Activity, Cpu, Database, LoaderCircle, MemoryStick, RefreshCw, Server, ToggleRight } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useT, type MessageKey } from '../i18n';
import { api, PLANS, type FlagInfo, type Plan, type SystemOverview } from '../lib/api';
import { Dialog } from './ui';

const bytes = (n: number) => {
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) (n /= 1024), i++;
  return `${n.toFixed(n >= 100 || i === 0 ? 0 : 1)} ${u[i]}`;
};
const duration = (s: number) => {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
};

const TONE = { ok: 'bg-ok', degraded: 'bg-warn', down: 'bg-danger' } as const;

export function Console(props: { open: boolean; onClose: () => void; toast: (text: string, tone?: 'ok' | 'error') => void }) {
  const { t } = useT();
  const [tab, setTab] = useState<'system' | 'flags'>('system');
  return (
    <Dialog open={props.open} onClose={props.onClose} side wide title={t('console.title')} description={t('console.subtitle')}>
      <div className="-mt-1 mb-5 flex gap-1 rounded-xl bg-idle-soft p-1" role="tablist">
        {(['system', 'flags'] as const).map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-1.5 text-[13px] font-medium transition-colors ${
              tab === k ? 'bg-surface text-ink shadow-[0_1px_2px_oklch(0.2_0.03_265/0.12)]' : 'text-ink-3 hover:text-ink-2'
            }`}
          >
            {k === 'system' ? <Server size={14} /> : <ToggleRight size={14} />} {t(`console.tab.${k}`)}
          </button>
        ))}
      </div>
      {props.open && (tab === 'system' ? <SystemTab /> : <FlagsTab toast={props.toast} />)}
    </Dialog>
  );
}

function Meter({ value, max, tone }: { value: number; max: number; tone?: string }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  const color = tone ?? (pct > 85 ? 'bg-danger' : pct > 65 ? 'bg-warn' : 'bg-brand');
  return (
    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-idle-soft" role="meter" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full rounded-full ${color} transition-[width] duration-500 ease-out`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function Section({ icon: Icon, title, aside, children }: { icon: typeof Cpu; title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="border-t border-line py-4 first:border-t-0 first:pt-0">
      <h3 className="mb-3 flex items-center justify-between gap-2 text-[13px] font-semibold">
        <span className="flex items-center gap-2"><Icon size={15} className="text-ink-3" /> {title}</span>
        {aside && <span className="text-[12px] font-normal text-ink-3">{aside}</span>}
      </h3>
      {children}
    </section>
  );
}

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[12px] text-ink-3">{label}</dt>
      <dd className="num mt-0.5 font-medium">{value}</dd>
      {sub && <dd className="num text-[12px] text-ink-3">{sub}</dd>}
    </div>
  );
}

function SystemTab() {
  const { t } = useT();
  const [data, setData] = useState<SystemOverview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    try {
      setData(await api.system());
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.failed'));
    } finally {
      setBusy(false);
    }
  }, [t]);
  useEffect(() => {
    void load();
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [load]);

  if (!data) return error ? <p className="text-danger">{error}</p> : <LoaderCircle className="animate-spin text-ink-3" />;
  const { app, container: c, databases, http } = data;

  return (
    <div>
      <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
        <span className="flex items-center gap-2.5 font-medium">
          <span className={`size-2.5 rounded-full ${TONE[data.status]}`} aria-hidden />
          {t(`console.status.${data.status}`)}
        </span>
        <span className="flex items-center gap-3 text-[12px] text-ink-3">
          {t('console.autoRefresh')}
          <button className="btn btn-ghost btn-sm" onClick={load} aria-label={t('console.refresh')}>
            <RefreshCw size={14} className={busy ? 'animate-spin' : ''} />
          </button>
        </span>
      </div>

      <Section icon={Server} title={t('console.app')}>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label={t('console.version')} value={app.version} sub={app.commit} />
          <Stat label={t('console.environment')} value={app.environment} sub={app.persistence} />
          <Stat label={t('console.uptime')} value={duration(c.uptimeSeconds)} sub={app.hostname} />
          <Stat label={t('console.runtime')} value={`Bun ${app.bun}`} />
        </dl>
      </Section>

      <Section icon={Cpu} title={t('console.container')} aside={t(`console.source.${c.source}`)}>
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <div className="flex items-baseline justify-between">
              <span className="flex items-center gap-1.5 text-[12px] text-ink-3"><Cpu size={13} /> {t('console.cpu')}</span>
              <span className="num font-medium">{c.cpuPercent === null ? '…' : `${c.cpuPercent.toFixed(1)}%`}</span>
            </div>
            <Meter value={c.cpuPercent ?? 0} max={100} />
            <p className="num mt-1 text-[12px] text-ink-3">{t('console.cpuOf', { cores: c.cpuLimitCores })}</p>
          </div>
          <div>
            <div className="flex items-baseline justify-between">
              <span className="flex items-center gap-1.5 text-[12px] text-ink-3"><MemoryStick size={13} /> {t('console.memory')}</span>
              <span className="num font-medium">{bytes(c.memoryBytes)}</span>
            </div>
            {c.memoryLimitBytes ? <Meter value={c.memoryBytes} max={c.memoryLimitBytes} /> : <div className="mt-2 h-1.5" />}
            <p className="num mt-1 text-[12px] text-ink-3">
              {c.memoryLimitBytes ? t('console.memoryOf', { limit: bytes(c.memoryLimitBytes) }) : t('console.noLimit')}
            </p>
          </div>
        </div>
      </Section>

      <Section icon={Database} title={t('console.databases')}>
        {databases.length === 0 ? (
          <p className="text-ink-2">{t('console.noDatabase')}</p>
        ) : (
          <ul className="grid gap-3">
            {databases.map((d) => (
              <li key={d.name} className="rounded-xl border border-line px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2 font-medium">
                    <span className={`size-2 shrink-0 rounded-full ${d.up ? 'bg-ok' : 'bg-danger'}`} aria-hidden />
                    <span className="truncate">{d.name}</span>
                  </span>
                  <span className="shrink-0 text-[12px] text-ink-3">
                    {t(`console.db.${d.role}`)} · {d.up ? t('console.db.up') : t('console.db.down')}
                  </span>
                </div>
                {d.up ? (
                  <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <Stat label={t('console.db.latency')} value={`${d.latencyMs} ms`} />
                    <Stat label={t('console.db.connections')} value={`${d.connections}/${d.maxConnections}`} />
                    <Stat label={t('console.db.size')} value={bytes(d.sizeBytes ?? 0)} sub={`PG ${d.version}`} />
                    <Stat
                      label={t('console.db.lag')}
                      value={d.role === 'replica' ? `${(d.replicationLagSeconds ?? 0).toFixed(1)} s` : '–'}
                      sub={d.replicas ? t('console.db.replicas', { count: d.replicas.length }) : undefined}
                    />
                  </dl>
                ) : (
                  <p className="code mt-2 text-danger">{d.error}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section icon={Activity} title={t('console.http')} aside={t('console.http.window', { minutes: http.windowSeconds / 60 })}>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label={t('console.http.requests')} value={http.requests} />
          <Stat label={t('console.http.errors')} value={http.errors5xx} />
          <Stat label={t('console.http.p50')} value={`${http.p50Ms.toFixed(1)} ms`} />
          <Stat label={t('console.http.p95')} value={`${http.p95Ms.toFixed(1)} ms`} />
        </dl>
        {http.topRoutes.length > 0 && (
          <>
            <p className="mt-4 mb-2 text-[12px] text-ink-3">{t('console.http.top')}</p>
            <ul className="grid gap-1.5">
              {http.topRoutes.map((r) => (
                <li key={r.route} className="flex items-center gap-3">
                  <span className="code w-56 shrink-0 truncate text-ink-2">{r.route}</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-idle-soft">
                    <div className="h-full rounded-full bg-brand" style={{ width: `${(r.count / http.topRoutes[0].count) * 100}%` }} />
                  </div>
                  <span className="num w-10 text-right text-[12px] text-ink-3">{r.count}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>
    </div>
  );
}

type Choice = 'inherit' | 'on' | 'off';
const choiceOf = (o?: { enabled: boolean }): Choice => (o ? (o.enabled ? 'on' : 'off') : 'inherit');

function Segmented({ value, onChange, label }: { value: Choice; onChange: (c: Choice) => void; label: string }) {
  const { t } = useT();
  const opts: { v: Choice; k: MessageKey }[] = [
    { v: 'inherit', k: 'flags.inherit' },
    { v: 'on', k: 'flags.forceOn' },
    { v: 'off', k: 'flags.forceOff' },
  ];
  return (
    <div className="inline-flex rounded-lg border border-line-strong p-0.5" role="radiogroup" aria-label={label}>
      {opts.map((o) => (
        <button
          key={o.v}
          role="radio"
          aria-checked={value === o.v}
          onClick={() => value !== o.v && onChange(o.v)}
          className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors ${
            value === o.v ? (o.v === 'on' ? 'bg-ok-soft text-ok' : o.v === 'off' ? 'bg-danger-soft text-danger' : 'bg-idle-soft text-ink') : 'text-ink-3 hover:text-ink-2'
          }`}
        >
          {t(o.k)}
        </button>
      ))}
    </div>
  );
}

function FlagsTab({ toast }: { toast: (text: string, tone?: 'ok' | 'error') => void }) {
  const { t } = useT();
  const [flags, setFlags] = useState<FlagInfo[] | null>(null);
  const [users, setUsers] = useState<Awaited<ReturnType<typeof api.users>>>([]);
  useEffect(() => {
    api.flags().then(setFlags);
    api.users().then((u) => setUsers(u.filter((x) => x.active)));
  }, []);

  async function changePlan(id: string, plan: Plan) {
    try {
      await api.setPlan(id, plan);
      setUsers((us) => us.map((u) => (u.id === id ? { ...u, plan } : u)));
      toast(t('plan.saved'));
    } catch (e) {
      toast(e instanceof Error ? e.message : t('common.failed'), 'error');
    }
  }

  async function change(key: string, userId: string | null, c: Choice) {
    try {
      setFlags(await api.setFlag(key, userId, c === 'inherit' ? null : c === 'on'));
      toast(t('flags.saved'));
    } catch (e) {
      toast(e instanceof Error ? e.message : t('common.failed'), 'error');
    }
  }

  if (!flags) return <LoaderCircle className="animate-spin text-ink-3" />;
  const editable = flags[0]?.editable ?? true;
  return (
    <>
    <p className="mb-4 rounded-xl border border-line px-4 py-3 text-[13px] text-ink-2">
      {editable ? t('flags.providerDb') : t('flags.providerExternal', { provider: flags[0]?.provider ?? '' })} {t('plan.rule')}
    </p>
    {users.length > 0 && (
      <section className="mb-4 rounded-xl border border-line">
        <h3 className="border-b border-line px-4 py-3 font-medium">{t('plan.title')}</h3>
        <ul className="grid gap-2 px-4 py-3">
          {users.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px]">
                {u.name} <span className="text-ink-3">· {t(`role.${u.role}`)}</span>
              </span>
              <select
                className="input h-8 w-auto py-0 text-[13px]"
                value={u.plan}
                onChange={(e) => changePlan(u.id, e.target.value as Plan)}
                aria-label={t('plan.of', { name: u.name })}
              >
                {PLANS.map((p) => <option key={p} value={p}>{t(`plan.${p}`)}</option>)}
              </select>
            </li>
          ))}
        </ul>
      </section>
    )}
    <ul className="grid gap-4">
      {flags.map((f) => {
        const global = f.overrides.find((o) => o.userId === null);
        return (
          <li key={f.key} className="rounded-xl border border-line">
            <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
              <div>
                <p className="font-medium">{t(`flags.desc.${f.key}` as MessageKey)}</p>
                <p className="mt-0.5 text-[12px] text-ink-3">
                  <span className="code">{f.key}</span> · {t('flags.default', { state: t(f.defaultEnabled ? 'flags.on' : 'flags.off') })}
                  {f.minPlan && <> · <span className="font-medium text-brand-ink">{t('flags.minPlan', { plan: t(`plan.${f.minPlan}`) })}</span></>}
                </p>
              </div>
              {editable && <div className="flex items-center gap-2 text-[12px] text-ink-2">
                {t('flags.global')}
                <Segmented value={choiceOf(global)} onChange={(c) => change(f.key, null, c)} label={t('flags.global')} />
              </div>}
            </div>
            {editable && users.length > 0 && (
              <div className="border-t border-line px-4 py-3">
                <p className="mb-2 text-[12px] text-ink-3">{t('flags.users')}</p>
                <ul className="grid gap-2">
                  {users.map((u) => (
                    <li key={u.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[13px]">
                        {u.name} <span className="text-ink-3">· {t(`role.${u.role}`)}</span>
                      </span>
                      <Segmented value={choiceOf(f.overrides.find((o) => o.userId === u.id))} onChange={(c) => change(f.key, u.id, c)} label={u.name} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </li>
        );
      })}
    </ul>
    </>
  );
}
