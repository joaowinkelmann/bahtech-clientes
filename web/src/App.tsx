import { History, LoaderCircle, LogOut, Pencil, Plus, Power, RotateCcw, Search, ShieldCheck, Pause, Play, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CustomerForm } from './components/CustomerForm';
import { Dialog, Field, StatusPill, Toasts } from './components/ui';
import { api, ApiError, STATUS_LABEL, type Action, type AuditEntry, type Customer, type Session, type Status } from './lib/api';
import { maskCpf } from './lib/masks';

declare const __APP_VERSION__: string;

const PAGE_SIZE = 20;
const TABS: { key: Status | 'ALL'; label: string }[] = [
  { key: 'ALL', label: 'Em carteira' },
  { key: 'PENDING', label: 'Pendentes' },
  { key: 'ACTIVE', label: 'Ativos' },
  { key: 'SUSPENDED', label: 'Suspensos' },
  { key: 'INACTIVE', label: 'Inativos' },
];

const ACTION_COPY: Record<Action, { label: string; verb: string; needsReason: boolean; perm: string; icon: typeof Play }> = {
  activate: { label: 'Ativar', verb: 'ativado', needsReason: false, perm: 'customers:activate', icon: Play },
  suspend: { label: 'Suspender', verb: 'suspenso', needsReason: true, perm: 'customers:suspend', icon: Pause },
  inactivate: { label: 'Inativar', verb: 'inativado', needsReason: true, perm: 'customers:inactivate', icon: Power },
  reactivate: { label: 'Reativar', verb: 'reativado', needsReason: false, perm: 'customers:reactivate', icon: RotateCcw },
};

const AVAILABLE: Record<Status, Action[]> = {
  PENDING: ['activate', 'inactivate'],
  ACTIVE: ['suspend', 'inactivate'],
  SUSPENDED: ['activate', 'inactivate'],
  INACTIVE: ['reactivate'],
};

const EVENT_LABEL: Record<string, string> = {
  'customer.created': 'Cadastro',
  'customer.updated': 'Edição',
  'customer.activated': 'Ativação',
  'customer.suspended': 'Suspensão',
  'customer.inactivated': 'Inativação',
  'customer.reactivated': 'Reativação',
};

const FIELD_LABEL: Record<string, string> = {
  name: 'nome', cpf: 'CPF', phone: 'telefone', cep: 'CEP', city: 'cidade', state: 'estado',
  street: 'endereço', district: 'bairro', number: 'número', complement: 'complemento', status: 'status', statusReason: 'motivo',
};

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    api.me().then(setSession).catch(() => setSession(null));
  }, []);
  if (session === undefined) return <div className="grid min-h-dvh place-items-center text-ink-3"><LoaderCircle className="animate-spin" /></div>;
  return (
    <>
      {session ? <Backoffice session={session} onLogout={() => setSession(null)} /> : <Login onLogin={setSession} />}
      <VersionBadge />
    </>
  );
}

function Login({ onLogin }: { onLogin: (s: Session) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <main className="grid min-h-[calc(100dvh-56px)] place-items-center px-4">
      <form
        className="w-full max-w-[360px]"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            onLogin(await api.login(username, password));
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Falha no login');
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="mb-7 flex items-center gap-2.5">
          <img src="/icon.svg" alt="" className="size-8" />
          <span className="text-[15px] font-semibold tracking-[-0.01em]">Clientes</span>
        </div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Entrar no back-office</h1>
        <p className="mt-1 text-ink-2">Use o usuário criado pelo administrador.</p>
        <div className="mt-6 grid gap-4">
          <Field label="Usuário">
            <input className="input" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
          </Field>
          <Field label="Senha">
            <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          {error && <p className="text-[13px] text-danger" role="alert">{error}</p>}
          <button className="btn btn-primary h-10" disabled={busy || !username || !password}>
            {busy && <LoaderCircle size={15} className="animate-spin" />} Entrar
          </button>
        </div>
      </form>
    </main>
  );
}

function Backoffice({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const can = useCallback((p: string) => session.permissions.includes(p), [session]);
  const [name, setName] = useState('');
  const [cpf, setCpf] = useState('');
  const [tab, setTab] = useState<Status | 'ALL'>('ALL');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: Customer[]; total: number } | null>(null);
  const [stats, setStats] = useState<Record<Status, number> | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [pending, setPending] = useState<{ c: Customer; action: Action } | null>(null);
  const [historyOf, setHistoryOf] = useState<Customer | null>(null);
  const [toasts, setToasts] = useState<{ id: number; text: string; tone: 'ok' | 'error' }[]>([]);
  const seq = useRef(0);

  const toast = useCallback((text: string, tone: 'ok' | 'error' = 'ok') => {
    const id = ++seq.current;
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3600);
  }, []);

  const qName = useDebounced(name);
  const qCpf = useDebounced(cpf.replace(/\D/g, ''));

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [list, s] = await Promise.all([
        api.list({ name: qName, cpf: qCpf, status: tab === 'ALL' ? undefined : tab, page, pageSize: PAGE_SIZE }),
        api.stats(),
      ]);
      setData(list);
      setStats(s);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onLogout();
      setLoadError(e instanceof Error ? e.message : 'Erro ao carregar');
    } finally {
      setLoading(false);
    }
  }, [qName, qCpf, tab, page, onLogout]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setPage(1), [qName, qCpf, tab]);

  const count = (k: Status | 'ALL') => {
    if (!stats) return null;
    return k === 'ALL' ? stats.PENDING + stats.ACTIVE + stats.SUSPENDED : stats[k];
  };

  async function runAction(c: Customer, action: Action, reason?: string) {
    try {
      await api.status(c.id, action, reason);
      toast(`${c.name} ${ACTION_COPY[action].verb}`);
      setPending(null);
      void load();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Falha', 'error');
    }
  }

  const filtered = !!(name || cpf);
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-56px)] max-w-[1240px] flex-col px-4 pb-6 sm:px-6">
      <header className="flex items-center justify-between gap-3 py-4">
        <div className="flex items-center gap-2.5">
          <img src="/icon.svg" alt="" className="size-7" />
          <span className="text-[15px] font-semibold tracking-[-0.01em]">Clientes</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden text-right leading-tight sm:block">
            <span className="block text-[13px] font-medium">{session.actor.name}</span>
            <span className="inline-flex items-center gap-1 text-[12px] text-ink-3">
              {session.actor.role === 'SUPERADMIN' && <ShieldCheck size={12} />} {session.roleLabel}
            </span>
          </span>
          <button
            className="btn btn-ghost btn-sm"
            onClick={async () => {
              await api.logout().catch(() => {});
              onLogout();
            }}
            aria-label="Sair"
          >
            <LogOut size={15} /> <span className="hidden sm:inline">Sair</span>
          </button>
        </div>
      </header>

      <section className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-[-0.025em]">Carteira de clientes</h1>
          <p className="mt-0.5 text-ink-2">Cadastre, acompanhe o status e mantenha os dados em dia.</p>
        </div>
        {can('customers:create') && (
          <button
            className="btn btn-primary"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus size={16} /> Novo cliente
          </button>
        )}
      </section>

      <nav className="-mx-4 mt-6 flex gap-1 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0" aria-label="Filtrar por status">
        {TABS.map((t) => {
          const active = tab === t.key;
          const n = count(t.key);
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              aria-current={active}
              className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-[13.5px] font-medium transition-colors ${
                active ? 'border-brand text-ink' : 'border-transparent text-ink-3 hover:text-ink-2'
              }`}
            >
              {t.label}
              {n !== null && <span className={`num rounded-md px-1.5 text-[12px] ${active ? 'bg-brand-soft text-brand-ink' : 'bg-idle-soft'}`}>{n}</span>}
            </button>
          );
        })}
      </nav>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_220px_auto]">
        <div className="relative">
          <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
          <input className="input pl-9" placeholder="Filtrar por nome" value={name} onChange={(e) => setName(e.target.value)} aria-label="Filtrar por nome" />
        </div>
        {can('customers:read_pii') && (
          <input
            className="input num"
            placeholder="Filtrar por CPF"
            inputMode="numeric"
            value={cpf}
            onChange={(e) => setCpf(maskCpf(e.target.value))}
            aria-label="Filtrar por CPF"
          />
        )}
        {filtered && (
          <button className="btn btn-ghost" onClick={() => { setName(''); setCpf(''); }}>
            <X size={15} /> Limpar
          </button>
        )}
      </div>

      <section className="mt-4 overflow-hidden rounded-2xl border border-line bg-surface" aria-busy={loading}>
        {loadError ? (
          <Empty title="Não foi possível carregar os clientes" body={loadError} action={<button className="btn btn-ghost" onClick={load}>Tentar de novo</button>} />
        ) : !data ? (
          <SkeletonRows />
        ) : data.items.length === 0 ? (
          filtered ? (
            <Empty title="Nenhum cliente encontrado" body="Revise o nome ou o CPF digitado." />
          ) : (
            <Empty
              title={tab === 'ALL' ? 'Nenhum cliente cadastrado ainda' : `Nenhum cliente ${STATUS_LABEL[tab as Status].toLowerCase()}`}
              body={tab === 'ALL' && can('customers:create') ? 'Comece pelo primeiro cadastro. O CEP preenche o endereço para você.' : ''}
            />
          )
        ) : (
          <>
            <table className="hidden w-full text-left md:table">
              <thead className="border-b border-line text-[12.5px] text-ink-3">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Nome do cliente</th>
                  <th className="px-4 py-2.5 font-medium">CPF</th>
                  <th className="px-4 py-2.5 font-medium">Telefone</th>
                  <th className="px-4 py-2.5 font-medium">Endereço completo</th>
                  <th className="px-4 py-2.5"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody className={`divide-y divide-line transition-opacity ${loading ? 'opacity-60' : ''}`}>
                {data.items.map((c) => (
                  <tr key={c.id} className="align-top hover:bg-canvas/60">
                    <td className="px-4 py-3">
                      <div className="font-medium">{c.name}</div>
                      <div className="mt-1 flex items-center gap-2">
                        <StatusPill status={c.status} />
                        {c.statusReason && <span className="truncate text-[12px] text-ink-3" title={c.statusReason}>{c.statusReason}</span>}
                      </div>
                    </td>
                    <td className="num px-4 py-3 whitespace-nowrap">{c.cpf}</td>
                    <td className="num px-4 py-3 whitespace-nowrap">{c.phone}</td>
                    <td className="min-w-[240px] px-4 py-3 text-ink-2">{c.fullAddress}</td>
                    <td className="w-px px-4 py-3">
                      <RowActions c={c} can={can} onEdit={() => { setEditing(c); setFormOpen(true); }} onAction={(a) => setPending({ c, action: a })} onHistory={() => setHistoryOf(c)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <ul className={`divide-y divide-line md:hidden ${loading ? 'opacity-60' : ''}`}>
              {data.items.map((c) => (
                <li key={c.id} className="px-4 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium">{c.name}</div>
                      <div className="num mt-0.5 text-ink-2">{c.cpf} · {c.phone}</div>
                    </div>
                    <StatusPill status={c.status} />
                  </div>
                  <p className="mt-2 text-[13px] text-ink-2">{c.fullAddress}</p>
                  <div className="mt-3">
                    <RowActions c={c} can={can} onEdit={() => { setEditing(c); setFormOpen(true); }} onAction={(a) => setPending({ c, action: a })} onHistory={() => setHistoryOf(c)} />
                  </div>
                </li>
              ))}
            </ul>

            {pages > 1 && (
              <div className="flex items-center justify-between border-t border-line px-4 py-3 text-[13px] text-ink-2">
                <span className="num">{data.total} clientes</span>
                <div className="flex items-center gap-2">
                  <button className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Anterior</button>
                  <span className="num">{page}/{pages}</span>
                  <button className="btn btn-ghost btn-sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Próxima</button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      <CustomerForm
        open={formOpen}
        editing={editing}
        onClose={() => setFormOpen(false)}
        onSaved={(c, created) => {
          setFormOpen(false);
          toast(created ? `${c.name} cadastrado como pendente` : 'Alterações salvas');
          void load();
        }}
      />
      <ReasonDialog pending={pending} onClose={() => setPending(null)} onConfirm={runAction} />
      <HistorySheet customer={historyOf} onClose={() => setHistoryOf(null)} />
      <Toasts items={toasts} />
    </div>
  );
}

function RowActions(props: { c: Customer; can: (p: string) => boolean; onEdit: () => void; onAction: (a: Action) => void; onHistory: () => void }) {
  const { c, can } = props;
  // Inativar fica sempre por último (é a ação destrutiva da linha).
  const actions = AVAILABLE[c.status].filter((a) => can(ACTION_COPY[a].perm));
  return (
    <div className="flex flex-wrap gap-1.5 md:flex-nowrap md:justify-end">
      {can('customers:update') && c.status !== 'INACTIVE' && (
        <button className="btn btn-ghost btn-sm" onClick={props.onEdit}><Pencil size={14} /> Editar</button>
      )}
      {actions.map((a) => {
        const Icon = ACTION_COPY[a].icon;
        return (
          <button key={a} className={`btn btn-sm ${a === 'inactivate' ? 'btn-danger' : 'btn-ghost'}`} onClick={() => props.onAction(a)}>
            <Icon size={14} className="hidden lg:block" /> {ACTION_COPY[a].label}
          </button>
        );
      })}
      {can('audit:read') && (
        <button className="btn btn-ghost btn-sm" onClick={props.onHistory} aria-label={`Histórico de ${c.name}`} title="Histórico">
          <History size={14} />
        </button>
      )}
    </div>
  );
}

function ReasonDialog(props: { pending: { c: Customer; action: Action } | null; onClose: () => void; onConfirm: (c: Customer, a: Action, reason?: string) => Promise<void> }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => setReason(''), [props.pending]);
  const p = props.pending;
  const copy = p ? ACTION_COPY[p.action] : null;
  const invalid = !!copy?.needsReason && reason.trim().length < 3;
  return (
    <Dialog
      open={!!p}
      onClose={props.onClose}
      title={p && copy ? `${copy.label} ${p.c.name}?` : ''}
      description={
        p?.action === 'inactivate'
          ? 'O cliente sai da carteira e não pode ser editado até ser reativado. Nada é apagado.'
          : p?.action === 'suspend'
            ? 'O cadastro continua visível, marcado como suspenso.'
            : 'O cliente passa a constar como ativo.'
      }
      footer={
        <>
          <button className="btn btn-ghost" onClick={props.onClose}>Cancelar</button>
          <button
            className={`btn ${p?.action === 'inactivate' || p?.action === 'suspend' ? 'btn-danger' : 'btn-primary'}`}
            disabled={busy || invalid}
            onClick={async () => {
              if (!p) return;
              setBusy(true);
              await props.onConfirm(p.c, p.action, reason || undefined);
              setBusy(false);
            }}
          >
            {busy && <LoaderCircle size={15} className="animate-spin" />} {copy?.label}
          </button>
        </>
      }
    >
      {copy?.needsReason ? (
        <Field label="Motivo" hint="Fica registrado no histórico do cliente.">
          <textarea className="input h-24 resize-none py-2" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={280} autoFocus />
        </Field>
      ) : (
        <p className="text-ink-2">A alteração fica registrada no histórico.</p>
      )}
    </Dialog>
  );
}

function HistorySheet({ customer, onClose }: { customer: Customer | null; onClose: () => void }) {
  const [items, setItems] = useState<AuditEntry[] | null>(null);
  useEffect(() => {
    setItems(null);
    if (customer) api.history(customer.id).then(setItems).catch(() => setItems([]));
  }, [customer]);
  const fmt = useMemo(() => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }), []);
  return (
    <Dialog open={!!customer} onClose={onClose} side title="Histórico" description={customer?.name}>
      {!items ? (
        <LoaderCircle className="animate-spin text-ink-3" />
      ) : (
        <ol className="relative grid gap-5 border-l border-line pl-5">
          {[...items].reverse().map((e) => (
            <li key={e.id} className="relative">
              <span className="absolute top-1.5 -left-[25px] size-2 rounded-full bg-brand ring-4 ring-surface" />
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-medium">{EVENT_LABEL[e.action] ?? e.action}</span>
                <time className="num text-[12px] text-ink-3">{fmt.format(new Date(e.at))}</time>
              </div>
              <p className="text-[13px] text-ink-2">
                {e.actor.name} · via {e.via.toUpperCase()}
              </p>
              {e.changes.length > 0 && (
                <p className="mt-1 text-[13px] text-ink-2">Alterou {e.changes.map((c) => FIELD_LABEL[c] ?? c).join(', ')}</p>
              )}
              {e.reason && <p className="mt-1 text-[13px] text-ink">“{e.reason}”</p>}
            </li>
          ))}
        </ol>
      )}
    </Dialog>
  );
}

function Empty({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="px-6 py-16 text-center">
      <p className="font-medium">{title}</p>
      {body && <p className="mx-auto mt-1 max-w-sm text-ink-2">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

function SkeletonRows() {
  return (
    <div className="divide-y divide-line" aria-hidden>
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="flex gap-6 px-4 py-4">
          <div className="h-4 w-40 animate-pulse rounded bg-idle-soft" />
          <div className="h-4 w-28 animate-pulse rounded bg-idle-soft" />
          <div className="h-4 flex-1 animate-pulse rounded bg-idle-soft" />
        </div>
      ))}
    </div>
  );
}

/** Versão e build no canto: o que está rodando, de qual commit e em qual ambiente. */
function VersionBadge() {
  const [v, setV] = useState<{ version: string; commit: string; builtAt: string; environment: string } | null>(null);
  useEffect(() => {
    api.version().then(setV).catch(() => {});
  }, []);
  const mismatch = v && v.version !== __APP_VERSION__;
  return (
    <footer
      className="code mx-auto w-full max-w-[1240px] px-4 pt-6 pb-5 text-[11.5px] text-ink-3 sm:px-6"
      title={v ? `API ${v.version} · commit ${v.commit} · build ${new Date(v.builtAt).toLocaleString('pt-BR')}` : undefined}
    >
      v{__APP_VERSION__}
      {v && <> · {v.commit} · {v.environment === 'production' ? 'prod' : v.environment}</>}
      {mismatch && <span className="ml-1 text-warn">· nova versão, recarregue</span>}
    </footer>
  );
}
