import { Activity, ChevronDown, Cpu, Database, Copy, FlaskConical, Gift, KeyRound, Search, ShieldCheck, Undo2, LoaderCircle, MemoryStick, Receipt, RefreshCw, Rocket, Server, Shield, ToggleRight, Users, Wallet } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useT, type MessageKey } from '../i18n';
import { api, CHANNELS, money, PLANS, type Channel, type BillingSettings, type FlagInfo, type PaidPlan, type PaymentRow, type Plan, type SystemOverview } from '../lib/api';
import { Field } from './ui';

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

export function Console(props: { toast: (text: string, tone?: 'ok' | 'error') => void }) {
  const { t } = useT();
  const [tab, setTab] = useState<'system' | 'users' | 'flags' | 'releases' | 'billing' | 'security'>('system');
  return (
    <section aria-label={t('console.title')}>
      <div className="mb-5 flex flex-wrap gap-1 rounded-xl bg-idle-soft p-1" role="tablist">
        {(['system', 'users', 'flags', 'releases', 'billing', 'security'] as const).map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg px-3 text-[13px] font-medium transition-colors ${
              tab === k ? 'bg-surface text-ink shadow-[0_1px_2px_oklch(0.2_0.03_265/0.12)]' : 'text-ink-3 hover:text-ink-2'
            }`}
          >
            {k === 'system' ? <Server size={14} /> : k === 'users' ? <Users size={14} /> : k === 'flags' ? <ToggleRight size={14} /> : k === 'releases' ? <Rocket size={14} /> : k === 'billing' ? <Wallet size={14} /> : <KeyRound size={14} />} {t(`console.tab.${k}`)}
          </button>
        ))}
      </div>
      {tab === 'system' ? <SystemTab /> : tab === 'users' ? <ActiveUsers toast={props.toast} /> : tab === 'flags' ? <FlagsTab toast={props.toast} /> : tab === 'releases' ? <ReleasesTab toast={props.toast} /> : tab === 'billing' ? <BillingTab toast={props.toast} /> : <SecurityTab toast={props.toast} />}
    </section>
  );
}

function ActiveUsers({ toast }: { toast: (text: string, tone?: 'ok' | 'error') => void }) {
  const { t } = useT();
  const [users, setUsers] = useState<Awaited<ReturnType<typeof api.users>>>();
  const [failed, setFailed] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  useEffect(() => {
    api.users().then((result) => setUsers(result.filter((user) => user.active))).catch(() => setFailed(true));
  }, []);
  async function changePlan(id: string, plan: Plan) {
    setSavingPlan(true);
    try {
      const updated = await api.setPlan(id, plan);
      setUsers((current) => current?.map((user) => user.id === id ? updated : user));
      toast(t('plan.saved'));
    } catch (e) {
      toast(e instanceof Error ? e.message : t('common.failed'), 'error');
    } finally {
      setSavingPlan(false);
    }
  }
  if (failed) return <p role="alert">{t('common.failed')}</p>;
  if (!users) return <p role="status">{t('app.loading')}</p>;
  return (
    <section aria-labelledby="active-users-heading" className="border-t border-line pt-4">
      <header className="mb-3 flex items-center justify-between gap-2">
        <h2 id="active-users-heading" className="flex items-center gap-2 text-sm font-semibold"><Users size={15} aria-hidden /> {t('console.tab.users')}</h2>
        <span className="num text-sm text-ink-2">{users.length}</span>
      </header>
      <ul className="divide-y divide-line">
        {users.map((user) => (
          <li key={user.id} className="grid items-center gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_11rem] sm:gap-4">
            <div className="min-w-0 break-words"><p className="font-medium">{user.name}</p><p className="text-sm text-ink-2">{user.username} · {t(`role.${user.role}`)}</p></div>
            <label className="grid gap-1">
              <span className="label">{t('plan.label')}</span>
              <select className="input min-h-11 text-sm" value={user.plan} disabled={savingPlan} onChange={(e) => void changePlan(user.id, e.target.value as Plan)} aria-label={t('plan.of', { name: user.name })}>
                {PLANS.map((plan) => <option key={plan} value={plan}>{t(`plan.${plan}`)}</option>)}
              </select>
            </label>
          </li>
        ))}
      </ul>
    </section>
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

      <Section icon={Cpu} title={t('console.container')}>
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
  const [search, setSearch] = useState('');
  const [flags, setFlags] = useState<FlagInfo[] | null>(null);
  const [users, setUsers] = useState<Awaited<ReturnType<typeof api.users>>>([]);
  useEffect(() => {
    api.flags().then(setFlags);
    api.users().then((u) => setUsers(u.filter((x) => x.active)));
  }, []);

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
  const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const query = normalize(search.trim());
  const visibleFlags = flags.filter((f) => normalize(`${t(`flags.desc.${f.key}` as MessageKey)} ${f.key}`).includes(query));
  return (
    <>
    <p className="mb-4 rounded-xl border border-line px-4 py-3 text-[13px] text-ink-2">
      {editable ? t('flags.providerDb') : t('flags.providerExternal', { provider: flags[0]?.provider ?? '' })} {t('plan.rule')}
    </p>
    <label className="relative mb-4 block">
      <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" aria-hidden />
      <input className="input min-h-11 pl-9" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('flags.search')} aria-label={t('flags.search')} />
    </label>
    {visibleFlags.length === 0 && <p className="py-4 text-sm text-ink-2" role="status">{t('flags.noMatch')}</p>}
    <ul className="grid gap-4">
      {visibleFlags.map((f) => {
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
              <details className="group border-t border-line">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 text-[13px] text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
                  <ChevronDown size={14} className="-rotate-90 group-open:rotate-0" aria-hidden />
                  {t('flags.users')}
                </summary>
                <ul className="grid gap-2 px-4 pb-3">
                  {users.map((u) => (
                    <li key={u.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[13px]">
                        {u.name} <span className="text-ink-3">· {t(`role.${u.role}`)}</span>
                      </span>
                      <Segmented value={choiceOf(f.overrides.find((o) => o.userId === u.id))} onChange={(c) => change(f.key, u.id, c)} label={u.name} />
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </li>
        );
      })}
    </ul>
    </>
  );
}

function BillingTab({ toast }: { toast: (text: string, tone?: 'ok' | 'error') => void }) {
  const { t, locale } = useT();
  const [s, setS] = useState<BillingSettings | null>(null);
  const [provider, setProvider] = useState('');
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [cashFlow, setCashFlow] = useState<Awaited<ReturnType<typeof api.cashFlow>> | null>(null);
  const [cashFlowFailed, setCashFlowFailed] = useState(false);
  const [accounts, setAccounts] = useState<Awaited<ReturnType<typeof api.users>>>([]);
  const [grant, setGrant] = useState<{ userId: string; plan: PaidPlan; days: number }>({ userId: '', plan: 'PRO', days: 14 });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [cfg, pays, users] = await Promise.all([api.billingSettings(), api.payments(), api.users()]);
    setS(cfg.settings);
    setProvider(cfg.provider);
    setPayments(pays);
    setAccounts(users.filter((u) => u.role === 'ADMIN' && u.active));
  }, []);
  useEffect(() => {
    load().catch(() => toast(t('common.failed'), 'error'));
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let current = true;
    setCashFlowFailed(false);
    api.cashFlow(month).then((data) => { if (current) setCashFlow(data); })
      .catch(() => { if (current) setCashFlowFailed(true); });
    return () => { current = false; };
  }, [month]);

  async function save() {
    if (!s) return;
    setBusy(true);
    try {
      setS(await api.saveBillingSettings(s));
      toast(t('billing.saved'));
    } catch (e) {
      toast(e instanceof Error ? e.message : t('common.failed'), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function grantTrial() {
    try {
      await api.grantTrial(grant.userId, grant.plan, grant.days);
      toast(t('billing.granted'));
      void load();
    } catch (e) {
      toast(e instanceof Error ? e.message : t('common.failed'), 'error');
    }
  }

  if (!s) return <LoaderCircle className="animate-spin text-ink-3" />;
  const nameOf = (id: string) => accounts.find((a) => a.id === id)?.name ?? id.slice(0, 8);
  const reais = (cents: number) => (cents / 100).toFixed(2);
  const cents = (v: string) => Math.round(Number(v.replace(',', '.')) * 100) || 0;
  const STATUS_TONE = { approved: 'text-ok', pending: 'text-warn', rejected: 'text-danger', expired: 'text-ink-3' } as const;
  const flow = cashFlow?.month === month ? cashFlow : null;
  const dayFormatter = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });

  return (
    <div>
      <Section icon={Receipt} title={t('billing.summary')}>
        <Field label={t('billing.cashMonth')} className="mb-3 max-w-[220px]">
          <input className="input" type="month" value={month} onChange={(e) => { if (/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(e.target.value)) setMonth(e.target.value); }} />
        </Field>
        <dl className="grid divide-y divide-line rounded-xl border border-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="px-4 py-3">
            <dt className="text-[13px] text-ink-2">{t('billing.activeAdmins')}</dt>
            <dd className="num mt-1 text-xl font-semibold">{accounts.length.toLocaleString(locale)}</dd>
          </div>
          <div className="px-4 py-3">
            <dt className="text-[13px] text-ink-2">{t('billing.cashReceived')}</dt>
            <dd className="num mt-1 text-xl font-semibold">{flow ? money(flow.receivedCents, locale) : '—'}</dd>
          </div>
          <div className="px-4 py-3">
            <dt className="text-[13px] text-ink-2">{t('billing.recentApproved')}</dt>
            <dd className="num mt-1 text-xl font-semibold">{flow ? flow.payments.toLocaleString(locale) : '—'}</dd>
          </div>
        </dl>
        {cashFlowFailed ? <p className="mt-2 text-danger" role="alert">{t('common.failed')}</p>
          : !flow ? <p className="mt-2 text-ink-2" role="status">{t('app.loading')}</p>
          : flow.days.length ? (
            <ul className="mt-3 divide-y divide-line">
              {flow.days.map((entry) => (
                <li key={entry.day} className="flex justify-between gap-3 py-2 text-sm">
                  <time dateTime={entry.day}>{dayFormatter.format(new Date(entry.day))}</time>
                  <span className="num font-medium">{money(entry.receivedCents, locale)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="mt-2 text-ink-2">{t('billing.noPayments')}</p>}
      </Section>
      <p className="mb-4 rounded-xl border border-line px-4 py-3 text-[13px] text-ink-2">
        {t(`billing.provider.${provider === 'mercadopago' ? 'mercadopago' : provider === 'fake' ? 'fake' : 'disabled'}`)}
      </p>

      <Section icon={Gift} title={t('billing.trial')}>
        <label className="flex items-center gap-2.5 text-[13.5px]">
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={s.trial.enabled} onChange={(e) => setS({ ...s, trial: { ...s.trial, enabled: e.target.checked } })} />
          {t('billing.trialAuto')}
        </label>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Field label={t('billing.trialDays')}>
            <input className="input num" type="number" min={1} max={90} value={s.trial.days} disabled={!s.trial.enabled} onChange={(e) => setS({ ...s, trial: { ...s.trial, days: Number(e.target.value) } })} />
          </Field>
          <Field label={t('billing.trialPlan')}>
            <select className="input" value={s.trial.plan} disabled={!s.trial.enabled} onChange={(e) => setS({ ...s, trial: { ...s.trial, plan: e.target.value as PaidPlan } })}>
              {(['PRO', 'ENTERPRISE'] as const).map((p) => <option key={p} value={p}>{t(`plan.${p}`)}</option>)}
            </select>
          </Field>
        </div>
      </Section>

      <Section icon={Wallet} title={t('billing.prices')} aside={t('billing.perMonth')}>
        <div className="grid grid-cols-2 gap-3">
          {(['PRO', 'ENTERPRISE'] as const).map((p) => (
            <Field key={p} label={t(`plan.${p}`)} hint={money(s.prices[p], locale)}>
              <input className="input num" inputMode="decimal" defaultValue={reais(s.prices[p])} onChange={(e) => setS({ ...s, prices: { ...s.prices, [p]: cents(e.target.value) } })} />
            </Field>
          ))}
        </div>
        <div className="mt-3 flex justify-end">
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={save}>{t('common.save')}</button>
        </div>
      </Section>

      <Section icon={Gift} title={t('billing.grant')}>
        {accounts.length === 0 ? (
          <p className="text-ink-2">{t('billing.noAccounts')}</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
            <Field label={t('billing.account')}>
              <select className="input" value={grant.userId} onChange={(e) => setGrant({ ...grant, userId: e.target.value })}>
                <option value="">{t('billing.pickAccount')}</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} · {t(`plan.${a.plan}`)}{a.trialEndsAt && new Date(a.trialEndsAt) > new Date() ? ` · ${t('billing.inTrial')}` : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('billing.trialPlan')}>
              <select className="input" value={grant.plan} onChange={(e) => setGrant({ ...grant, plan: e.target.value as PaidPlan })}>
                {(['PRO', 'ENTERPRISE'] as const).map((p) => <option key={p} value={p}>{t(`plan.${p}`)}</option>)}
              </select>
            </Field>
            <Field label={t('billing.trialDays')}>
              <input className="input num w-24" type="number" min={1} max={90} value={grant.days} onChange={(e) => setGrant({ ...grant, days: Number(e.target.value) })} />
            </Field>
            <button className="btn btn-ghost" disabled={!grant.userId} onClick={grantTrial}>{t('billing.grantAction')}</button>
          </div>
        )}
      </Section>

      <Section icon={Receipt} title={t('billing.payments')}>
        {payments.length === 0 ? (
          <p className="text-ink-2">{t('billing.noPayments')}</p>
        ) : (
          <ul className="grid gap-2">
            {payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border border-line px-4 py-2.5 text-[13px]">
                <span className="min-w-0">
                  <span className="font-medium">{nameOf(p.accountId)}</span>
                  <span className="text-ink-3"> · {t(`plan.${p.plan}`)} · {t(`upgrade.method.${p.method}`)}</span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="num">{money(p.amountCents, locale)}</span>
                  <span className={`font-medium ${STATUS_TONE[p.status]}`}>{t(`billing.status.${p.status}`)}</span>
                  <span className="num text-[12px] text-ink-3">{new Date(p.createdAt).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

const PERCENTS = [0, 10, 25, 50, 100];
const RING_NEXT: Record<Channel, Channel | null> = { canary: 'default', default: 'stable', stable: null };
const RING_PREV: Record<Channel, Channel | null> = { canary: null, default: 'canary', stable: 'default' };
const STAGE_TONE: Record<Channel, string> = { canary: 'bg-warn-soft text-warn', default: 'bg-brand-soft text-brand-ink', stable: 'bg-ok-soft text-ok' };

function ReleasesTab({ toast }: { toast: (text: string, tone?: 'ok' | 'error') => void }) {
  const { t } = useT();
  const [flags, setFlags] = useState<FlagInfo[] | null>(null);
  const [accounts, setAccounts] = useState<Awaited<ReturnType<typeof api.users>>>([]);
  const load = useCallback(async () => {
    const [f, u] = await Promise.all([api.flags(), api.users()]);
    setFlags(f);
    setAccounts(u.filter((x) => x.role === 'ADMIN' && x.active));
  }, []);
  useEffect(() => {
    load().catch(() => toast(t('common.failed'), 'error'));
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  async function channel(id: string, c: Channel) {
    try {
      await api.setChannel(id, c);
      setAccounts((as) => as.map((a) => (a.id === id ? { ...a, releaseChannel: c } : a)));
      toast(t(`channel.saved.${c}`));
    } catch (e) {
      toast(e instanceof Error ? e.message : t('common.failed'), 'error');
    }
  }

  async function rollout(key: string, stage: Channel, percent: number, kind: 'promoted' | 'demoted' | 'saved' = 'saved') {
    try {
      setFlags(await api.setRollout(key, stage, percent));
      toast(t(`rollout.${kind}`, { stage: t(`channel.${stage}`) }));
    } catch (e) {
      toast(e instanceof Error ? e.message : t('common.failed'), 'error');
    }
  }

  if (!flags) return <LoaderCircle className="animate-spin text-ink-3" />;
  const editable = flags[0]?.editable ?? true;
  return (
    <div>
      <p className="mb-4 rounded-xl border border-line px-4 py-3 text-[13px] text-ink-2">{t('releases.intro')}</p>

      <Section icon={Users} title={t('releases.accounts')}>
        {accounts.length === 0 ? (
          <p className="text-ink-2">{t('billing.noAccounts')}</p>
        ) : (
          <ul className="grid gap-2">
            {accounts.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-4 py-2.5">
                <span className="text-[13px]">
                  <span className="font-medium">{a.name}</span> <span className="text-ink-3">· {t(`plan.${a.plan}`)}</span>
                </span>
                <ChannelPicker value={a.releaseChannel} onChange={(c) => channel(a.id, c)} label={t('channel.of', { name: a.name })} />
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-[12px] text-ink-3">{t('releases.channelHelp')}</p>
      </Section>

      <Section icon={Rocket} title={t('releases.features')}>
        {!editable && <p className="mb-3 text-[13px] text-ink-2">{t('flags.providerExternal', { provider: flags[0]?.provider ?? '' })}</p>}
        <ul className="grid gap-3">
          {flags.map((f) => (
            <li key={f.key} className="rounded-xl border border-line px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="flex items-center gap-2 font-medium">
                    {t(`flags.desc.${f.key}` as MessageKey)}
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STAGE_TONE[f.stage]}`}>{t(`channel.${f.stage}`)}</span>
                  </p>
                  <p className="code mt-0.5 text-[12px] text-ink-3">{f.key}</p>
                </div>
                {editable && (
                  <div className="flex flex-wrap gap-2">
                    {RING_PREV[f.stage] && (
                      <button className="btn btn-ghost btn-sm" onClick={() => rollout(f.key, RING_PREV[f.stage]!, 0, 'demoted')}>
                        <Undo2 size={14} /> {t('rollout.demote', { stage: t(`channel.${RING_PREV[f.stage]!}`) })}
                      </button>
                    )}
                    {RING_NEXT[f.stage] && (
                      <button className="btn btn-ghost btn-sm" onClick={() => rollout(f.key, RING_NEXT[f.stage]!, 0, 'promoted')}>
                        <Rocket size={14} /> {t('rollout.promote', { stage: t(`channel.${RING_NEXT[f.stage]!}`) })}
                      </button>
                    )}
                  </div>
                )}
              </div>
              {RING_NEXT[f.stage] && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-ink-2">
                  {t('rollout.percentLabel', { stage: t(`channel.${RING_NEXT[f.stage]!}`) })}
                  <div className="inline-flex rounded-lg border border-line-strong p-0.5" role="radiogroup" aria-label={t('rollout.percentOf', { key: f.key })}>
                    {PERCENTS.map((p) => (
                      <button
                        key={p}
                        role="radio"
                        aria-checked={f.percent === p}
                        disabled={!editable}
                        onClick={() => f.percent !== p && rollout(f.key, f.stage, p)}
                        className={`num rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors ${f.percent === p ? 'bg-brand-soft text-brand-ink' : 'text-ink-3 hover:text-ink-2'}`}
                      >
                        {t('rollout.percent', { value: p })}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

function ChannelPicker({ value, onChange, label }: { value: Channel; onChange: (c: Channel) => void; label: string }) {
  const { t } = useT();
  const tone: Record<Channel, string> = { stable: 'bg-ok-soft text-ok', default: 'bg-idle-soft text-ink', canary: 'bg-warn-soft text-warn' };
  return (
    <div className="inline-flex rounded-lg border border-line-strong p-0.5" role="radiogroup" aria-label={label}>
      {CHANNELS.map((c) => (
        <button
          key={c}
          role="radio"
          aria-checked={value === c}
          onClick={() => value !== c && onChange(c)}
          className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors ${value === c ? tone[c] : 'text-ink-3 hover:text-ink-2'}`}
        >
          {c === 'stable' && <Shield size={12} />}
          {c === 'canary' && <FlaskConical size={12} />}
          {t(`channel.${c}`)}
        </button>
      ))}
    </div>
  );
}

type MfaStatus = Awaited<ReturnType<typeof api.mfaStatus>>;
type MfaEnroll = Awaited<ReturnType<typeof api.mfaEnroll>>;

function SecurityTab({ toast }: { toast: (text: string, tone?: 'ok' | 'error') => void }) {
  const { t, locale } = useT();
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [enroll, setEnroll] = useState<MfaEnroll | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.mfaStatus().then(setStatus).catch(() => toast(t('common.failed'), 'error')), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void load();
  }, [load]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast(e instanceof Error ? e.message : t('common.failed'), 'error');
    } finally {
      setBusy(false);
      setCode('');
    }
  };

  if (!status) return <LoaderCircle className="animate-spin text-ink-3" />;
  return (
    <div>
      <Section icon={KeyRound} title={t('mfa.title')} aside={status.enabled ? t('mfa.on') : t('mfa.off')}>
        {codes ? (
          <div className="grid gap-3">
            <p className="font-medium">{t('mfa.recoveryTitle')}</p>
            <p className="text-[13px] text-ink-2">{t('mfa.recoveryHint')}</p>
            <ul className="code grid grid-cols-2 gap-2 rounded-xl border border-line p-4 text-[13px]">
              {codes.map((c) => <li key={c}>{c}</li>)}
            </ul>
            <div className="flex gap-2">
              <button className="btn btn-ghost btn-sm" onClick={() => navigator.clipboard?.writeText(codes.join('\n')).then(() => toast(t('upgrade.copied')))}>
                <Copy size={14} /> {t('upgrade.copy')}
              </button>
              <button className="btn btn-primary btn-sm" onClick={() => { setCodes(null); void load(); }}>{t('mfa.saved')}</button>
            </div>
          </div>
        ) : status.enabled ? (
          <div className="grid gap-3">
            <p className="flex items-center gap-2 text-[13.5px]">
              <span className="size-2 rounded-full bg-ok" aria-hidden />
              {t('mfa.activeSince', { date: new Date(status.enabledAt!).toLocaleDateString(locale), count: status.recoveryCodesLeft })}
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <Field label={t('mfa.codeToDisable')}>
                <input className="input num w-44 tracking-[0.2em]" autoComplete="one-time-code" maxLength={11} value={code} onChange={(e) => setCode(e.target.value.trim())} />
              </Field>
              <button className="btn btn-danger" disabled={busy || code.length < 6} onClick={() => run(async () => { await api.mfaDisable(code); toast(t('mfa.disabled')); await load(); })}>
                {t('mfa.disable')}
              </button>
            </div>
          </div>
        ) : enroll ? (
          <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-start">
            <img src={enroll.qr} alt={t('mfa.qrAlt')} className="size-44 rounded-xl border border-line bg-white p-2" />
            <div className="grid gap-3">
              <ol className="list-decimal space-y-1 pl-5 text-[13px] text-ink-2">
                <li>{t('mfa.step1')}</li>
                <li>{t('mfa.step2')}</li>
              </ol>
              <p className="text-[12px] text-ink-3">{t('mfa.manual')} <span className="code break-all text-ink-2">{enroll.secret}</span></p>
              <div className="flex flex-wrap items-end gap-2">
                <Field label={t('mfa.code')}>
                  <input className="input num w-36 tracking-[0.2em]" autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
                </Field>
                <button className="btn btn-primary" disabled={busy || code.length !== 6} onClick={() => run(async () => { const r = await api.mfaConfirm(code); setEnroll(null); setCodes(r.recoveryCodes); toast(t('mfa.enabled')); })}>
                  {t('mfa.confirm')}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => setEnroll(await api.mfaEnroll()))}>
            <ShieldCheck size={15} /> {t('mfa.enable')}
          </button>
        )}
      </Section>
    </div>
  );
}
