import { ChevronDown, ChevronUp, ChevronsUpDown, Download, Eye, EyeOff, Lock, LogOut, Mail, MailCheck, Sparkles, Moon, Sun, History, LoaderCircle, Pause, Pencil, Play, Plus, Power, Search, ShieldCheck, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Console } from './components/Console';
import { UpgradeDialog } from './components/Upgrade';
import { OAuthConsent } from './components/ConnectAi';
import { AccountSettings, Avatar } from './components/AccountSettings';
import { CustomerForm } from './components/CustomerForm';
import { I18nProvider, useT, type MessageKey } from './i18n';
import { Dialog, Field, StatusPill, Toasts } from './components/ui';
import { api, ApiError, url, type Action, type AuditEntry, type Customer, type Session, type Status } from './lib/api';
import { maskCpf } from './lib/masks';
import { useTheme } from './lib/theme';

declare const __APP_VERSION__: string;

const PAGE_SIZE = 20;
const SORT_COLUMNS = ['name', 'cpf', 'phone', 'address'] as const;
const TABS: (Status | 'ALL')[] = ['ALL', 'PENDING', 'ACTIVE', 'SUSPENDED', 'INACTIVE'];

type Permission = Session['permissions'][number];

const ACTION_COPY: Record<Action, { needsReason: boolean; perm: Permission; icon: typeof Play }> = {
  activate: { needsReason: false, perm: 'customers:activate', icon: Play },
  suspend: { needsReason: true, perm: 'customers:suspend', icon: Pause },
  inactivate: { needsReason: true, perm: 'customers:inactivate', icon: Power },
};

const AVAILABLE: Record<Status, Action[]> = {
  PENDING: ['activate', 'inactivate'],
  ACTIVE: ['suspend', 'inactivate'],
  SUSPENDED: ['inactivate'],
  INACTIVE: [],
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
  return (
    <I18nProvider>
      <Root />
    </I18nProvider>
  );
}

function Root() {
  const { t } = useT();
  const platform = location.pathname === url('/admin');
  const [magicToken, setMagicToken] = useState(() => platform ? null : magicFromHash());
  const [emailChangeToken, setEmailChangeToken] = useState<string | null>(null);
  const [emailChangeBusy, setEmailChangeBusy] = useState(false);
  const [emailChangeResult, setEmailChangeResult] = useState<{ text: string; ok: boolean } | null>(null);
  useEffect(() => {
    const read = () => {
      const match = location.hash.match(/^#email-change=([A-Za-z0-9_-]{43})$/);
      if (!match) return;
      history.replaceState(history.state, '', location.pathname + location.search);
      setEmailChangeToken(match[1]!);
      setEmailChangeResult(null);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    const readMagicLink = () => {
      if (!location.hash.startsWith('#magic=')) return false;
      const token = platform ? null : magicFromHash();
      history.replaceState(history.state, '', location.pathname + location.search);
      if (!token) return false;
      active = false;
      setMagicToken(token);
      setSession(null);
      return true;
    };
    const hasMagicLink = readMagicLink();
    if (magicToken || hasMagicLink) setSession(null);
    else api.me().then((result) => { if (active) setSession(result); }).catch(() => { if (active) setSession(null); });
    window.addEventListener('hashchange', readMagicLink);
    return () => {
      active = false;
      window.removeEventListener('hashchange', readMagicLink);
    };
  }, []);
  // Tempo real: flags, rollouts, canal e plano mudam sem novo login (SSE + reavaliação da sessão).
  const loggedIn = !!session;
  const redirectToPlatform = session?.actor.role === 'SUPERADMIN' && !platform;
  useEffect(() => {
    if (redirectToPlatform) location.replace(url('/admin'));
  }, [redirectToPlatform]);
  useEffect(() => {
    if (!loggedIn) return;
    const es = new EventSource(url('/api/events'));
    let timer: ReturnType<typeof setTimeout> | undefined;
    es.addEventListener('flags', () => {
      clearTimeout(timer);
      // jitter: milhares de telas não batem no /me no mesmo milissegundo
      timer = setTimeout(() => api.me().then(setSession).catch(() => {}), Math.random() * 800);
    });
    return () => {
      clearTimeout(timer);
      es.close();
    };
  }, [loggedIn]);
  if (session === undefined || redirectToPlatform) return <div className="grid min-h-dvh place-items-center text-ink-3" role="status" aria-label={t('app.loading')}><LoaderCircle className="animate-spin" /></div>;
  if (!session || (platform && session.actor.role !== 'SUPERADMIN')) return <Login key={magicToken} platform={platform} magicToken={magicToken} emailChangePending={!!emailChangeToken} onLogin={(result) => { setMagicToken(null); setSession(result); }} />;
  return (
    <>
      {platform ? <Platform onLogout={() => setSession(null)} /> : <Backoffice session={session} onLogout={() => setSession(null)} onRefresh={() => api.me().then(setSession).catch(() => {})} />}
      {!platform && <Dialog
        open={Boolean(emailChangeToken || emailChangeResult)}
        onClose={() => {
          if (emailChangeBusy) return;
          setEmailChangeToken(null);
          setEmailChangeResult(null);
        }}
        title={t('settings.emailConfirm')}
        footer={!emailChangeResult && <button type="button" className="btn btn-primary" disabled={emailChangeBusy} onClick={async () => {
          if (!emailChangeToken) return;
          setEmailChangeBusy(true);
          try {
            const { email } = await api.confirmEmailChange(emailChangeToken);
            setSession((current) => current && { ...current, email });
            setEmailChangeResult({ text: t('settings.emailSaved'), ok: true });
          } catch (error) {
            setEmailChangeResult({ text: error instanceof Error ? error.message : t('common.failed'), ok: false });
          } finally {
            setEmailChangeBusy(false);
          }
        }}>{t('settings.emailConfirm')}</button>}
      >
        {emailChangeResult
          ? <p role={emailChangeResult.ok ? 'status' : 'alert'}>{emailChangeResult.text}</p>
          : <p>{t('settings.emailConfirmPrompt')}</p>}
      </Dialog>}
      <VersionBadge />
    </>
  );
}

function Platform({ onLogout }: { onLogout: () => void }) {
  const { t } = useT();
  const [toasts, setToasts] = useState<{ id: number; text: string; tone: 'ok' | 'error' }[]>([]);
  const nextToast = useRef(0);
  function toast(text: string, tone: 'ok' | 'error' = 'ok') {
    const id = nextToast.current++;
    setToasts((items) => [...items, { id, text, tone }]);
    setTimeout(() => setToasts((items) => items.filter((item) => item.id !== id)), 3600);
  }

  return (
    <main className="mx-auto min-h-[calc(100dvh-56px)] max-w-6xl px-4 pb-8 sm:px-6">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-line py-5">
        <div className="flex items-center gap-3">
          <ShieldCheck className="size-6 text-brand-ink" aria-hidden />
          <h1 className="text-xl font-semibold tracking-tight">{t('console.title')}</h1>
        </div>
        <button className="btn btn-ghost min-h-11" onClick={() => void api.logout().then(onLogout).catch(() => toast(t('common.failed'), 'error'))}>
          <LogOut size={16} /> {t('header.logout')}
        </button>
      </header>
      <Console toast={toast} />
      <Toasts items={toasts} />
    </main>
  );
}

// Token do link mágico vem no fragmento (#magic=...): não vai para log de servidor nem para Referer.
const magicFromHash = () => location.hash.match(/^#magic=([A-Za-z0-9_-]{20,128})$/)?.[1] ?? null;
const trialFromHash = () => location.hash.match(/^#trial=([A-Za-z0-9_-]{43})$/)?.[1] ?? null;

function Login({ platform, magicToken, emailChangePending, onLogin }: { platform: boolean; magicToken: string | null; emailChangePending: boolean; onLogin: (s: Session) => void }) {
  const { t } = useT();
  const [selectedMode, setMode] = useState<'password' | 'email' | null>(null);
  const [magicEnabled, setMagicEnabled] = useState(false);
  const [trialAvailable, setTrialAvailable] = useState(false);
  const [trialToken] = useState(() => platform ? null : trialFromHash());
  const [trialStep, setTrialStep] = useState<'request' | 'sent' | 'complete' | null>(() => trialToken ? 'complete' : null);
  const [trialEmail, setTrialEmail] = useState('');
  const [trialName, setTrialName] = useState('');
  const mode = selectedMode ?? (magicEnabled ? 'email' : 'password');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(!!magicToken);
  const magicVerification = useRef<ReturnType<typeof api.verifyMagicLink> | null>(null);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (challenge || sentTo) formRef.current?.focus();
  }, [challenge, sentTo, checking]);

  useEffect(() => {
    if (!trialToken) return;
    let active = true;
    api.trialInvitation(trialToken)
      .then(({ email }) => { if (active) setTrialEmail(email); })
      .catch(() => { if (active) setError(t('login.linkInvalid')); });
    return () => { active = false; };
  }, [trialToken, t]);

  useEffect(() => {
    if (platform) return;
    api.authOptions().then((o) => { setMagicEnabled(o.magicLink); setTrialAvailable(o.trialSignup); }).catch(() => {});
    if (trialToken) history.replaceState(null, '', location.pathname + location.search);
    if (!magicToken) return;
    let active = true;
    magicVerification.current ??= api.verifyMagicLink(magicToken);
    magicVerification.current
      .then((r) => { if (active) 'mfaRequired' in r ? setChallenge(r.challenge) : onLogin(r); })
      .catch(() => {
        if (!active) return;
        setMode('email');
        setError(t('login.linkInvalid'));
      })
      .finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, []);

  const toggle = () => {
    setMode(mode === 'password' ? 'email' : 'password');
    setPasswordVisible(false);
    setError('');
    setSentTo(null);
  };

  if (checking) {
    return (
      <main className="grid min-h-dvh place-items-center px-4">
        <p className="flex items-center gap-2 text-ink-2" role="status"><LoaderCircle size={16} className="animate-spin" /> {t('login.linkChecking')}</p>
      </main>
    );
  }

  return (
    <main className="login-screen">
      <section className="login-section" data-enter>
        <div className="wrap login-wrap">
          <a className="skip-link" href="#login-form">{t('login.skipToForm')}</a>
          <form
            id="login-form"
            ref={formRef}
            tabIndex={-1}
            className="w-full max-w-[360px]"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError('');
              try {
                if (trialStep === 'request') {
                  await api.requestTrial(email.trim());
                  setTrialStep('sent');
                  return;
                }
                if (trialStep === 'complete' && trialToken) {
                  if (!trialEmail) return;
                  if (!passwordVisible && password !== confirmPassword) {
                    setError(t('trial.passwordMismatch'));
                    return;
                  }
                  return onLogin(await api.completeTrial({ token: trialToken, name: trialName, password }));
                }
                if (challenge) return onLogin(await api.mfaLogin(challenge, code));
                if (mode === 'email') {
                  await api.requestMagicLink(email.trim());
                  return setSentTo(email.trim());
                }
                const r = await api.login(email, password, platform ? 'platform' : 'workspace');
                if ('mfaRequired' in r) {
                  setChallenge(r.challenge);
                  return;
                }
                onLogin(r);
              } catch (err) {
                setError(err instanceof Error ? err.message : t('login.failed'));
              } finally {
                setBusy(false);
              }
            }}
          >
            <img src="./icon.svg" alt="" width={32} height={32} className="mb-5 size-8" />
            {trialStep ? (
              <div className="grid gap-4">
                <h1 className="text-[22px] font-semibold tracking-[-0.02em]">{t(trialStep === 'complete' ? 'trial.complete' : 'trial.start')}</h1>
                {trialStep === 'sent' ? <p role="status" className="text-ink-2">{t('trial.sent')}</p> : (
                  <>
                    {trialStep === 'request' ? (
                      <Field label={t('login.email')}>
                        <input className="input" type="email" autoComplete="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} required />
                      </Field>
                    ) : trialEmail ? (
                      <>
                        <Field label={t('trial.name')}>
                          <input className="input" type="text" autoComplete="name" minLength={2} maxLength={80} value={trialName} onChange={(e) => setTrialName(e.target.value)} required />
                        </Field>
                        <Field label={t('login.email')}>
                          <input className="input bg-idle-soft text-ink-2" type="email" name="email" autoComplete="username" value={trialEmail} readOnly />
                        </Field>
                        <div className="relative">
                          <Field label={t('login.password')}>
                            <input id="trial-password" name="password" className="input pr-12" type={passwordVisible ? 'text' : 'password'} autoComplete="new-password" minLength={12} maxLength={256} value={password} onChange={(e) => setPassword(e.target.value)} required />
                          </Field>
                          <button type="button" className="btn btn-ghost absolute right-0 bottom-0 size-11 p-0" aria-label={t('login.showPassword')} aria-pressed={passwordVisible} aria-controls="trial-password" onClick={() => { setPasswordVisible((visible) => !visible); setError(''); }}>
                            {passwordVisible ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
                          </button>
                        </div>
                        {!passwordVisible && <Field label={t('trial.confirmPassword')}>
                          <input className="input" type="password" autoComplete="new-password" maxLength={256} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required />
                        </Field>}
                      </>
                    ) : !error ? <p role="status" className="text-ink-2">{t('app.loading')}</p> : null}
                    {error && <p className="text-[13px] text-danger" role="alert">{error}</p>}
                    <button className="btn btn-primary" disabled={busy || (trialStep === 'complete' && !trialEmail)}>{t(trialStep === 'complete' ? 'trial.start' : 'login.sendLink')}</button>
                  </>
                )}
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => { setTrialStep(null); setError(''); }}>{t('common.back')}</button>
              </div>
            ) : challenge ? (
              <>
                <h1 className="text-[22px] font-semibold tracking-[-0.02em]">{t('mfa.loginTitle')}</h1>
                <p className="mt-1 text-ink-2">{t('mfa.loginSubtitle')}</p>
                <div className="mt-6 grid gap-4">
                  <Field label={t('mfa.code')} hint={t('mfa.codeHint')}>
                    <input className="input num tracking-[0.2em]" type="text" autoComplete="one-time-code" inputMode="text" maxLength={11} minLength={6} value={code} onChange={(e) => setCode(e.target.value.trim())} required />
                  </Field>
                  {error && <p className="text-[13px] text-danger" role="alert">{error}</p>}
                  <button className="btn btn-primary" disabled={busy}>
                    {busy && <LoaderCircle size={15} className="animate-spin" />} {t('mfa.verify')}
                  </button>
                  <button type="button" className="btn btn-ghost h-10" onClick={() => { setChallenge(null); setCode(''); setError(''); }}>{t('common.back')}</button>
                </div>
              </>
            ) : sentTo ? (
              <div className="grid gap-4" role="status">
                <span className="grid size-11 place-items-center rounded-full bg-brand-soft text-brand-ink"><MailCheck size={20} /></span>
                <h1 className="text-[22px] font-semibold tracking-[-0.02em]">{t('login.linkSentTitle')}</h1>
                <p className="text-ink-2">{t('login.linkSent', { email: sentTo })}</p>
                <button type="button" className="btn btn-ghost h-10" onClick={() => setSentTo(null)}>{t('common.back')}</button>
              </div>
            ) : (
              <>
                <h1 className="text-[22px] font-semibold tracking-[-0.02em]">{t(platform ? 'console.title' : 'login.title')}</h1>
                {emailChangePending && <p className="mt-1 text-ink-2">{t('settings.emailConfirmLogin')}</p>}
                {!emailChangePending && !platform && <p className="mt-1 text-ink-2">{mode === 'email' ? t('login.emailSubtitle') : t('login.subtitle')}</p>}
                <div className="mt-6 grid gap-4">
                  {mode === 'email' ? (
                    <Field label={t('login.email')}>
                      <input className="input" type="email" inputMode="email" autoComplete="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} required />
                    </Field>
                  ) : (
                    <>
                      <Field label={t('login.email')}>
                        <input className="input" type="email" inputMode="email" autoComplete="username" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} required />
                      </Field>
                      <div className="relative">
                        <Field label={t('login.password')}>
                          <input id="login-password" className="input pr-12" type={passwordVisible ? 'text' : 'password'} inputMode="text" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
                        </Field>
                        <button type="button" className="btn btn-ghost absolute right-0 bottom-0 size-11 p-0" aria-label={t('login.showPassword')} aria-pressed={passwordVisible} aria-controls="login-password" onClick={() => setPasswordVisible((visible) => !visible)}>
                          {passwordVisible ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
                        </button>
                      </div>
                    </>
                  )}
                  {error && <p className="text-[13px] text-danger" role="alert">{error}</p>}
                  <button className="btn btn-primary" disabled={busy}>
                    {busy && <LoaderCircle size={15} className="animate-spin" />} {t(mode === 'email' ? 'login.sendLink' : 'login.submit')}
                  </button>
                  {(magicEnabled || mode === 'email') && (
                    <>
                      <div className="flex items-center gap-3 text-[12px] text-ink-3" aria-hidden><span className="h-px flex-1 bg-line" />{t('login.or')}<span className="h-px flex-1 bg-line" /></div>
                      <button type="button" className="btn btn-ghost" disabled={busy} onClick={toggle}>
                        {mode === 'password' ? <><Mail size={15} /> {t('login.withEmail')}</> : <><Lock size={15} /> {t('login.withPassword')}</>}
                      </button>
                    </>
                  )}
                  {trialAvailable && (
                    <div className="border-t border-line pt-3 text-center">
                      <p className="text-[13px] text-ink-2">{t('trial.noAccount')}</p>
                      <button type="button" className="btn text-brand-ink" disabled={busy} onClick={() => { setError(''); setTrialStep('request'); }}>{t('trial.start')}</button>
                    </div>
                  )}
                </div>
              </>
            )}
            <span className="sr-only" role="status">{busy ? t('app.loading') : ''}</span>
          </form>
          <VersionBadge inline />
        </div>
      </section>
    </main>
  );
}

function Backoffice({ session, onLogout, onRefresh }: { session: Session; onLogout: () => void; onRefresh: () => void }) {
  const { t } = useT();
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Volta do /oauth/authorize: a SPA mostra o consentimento (depois do login, se precisou).
  const [consentId, setConsentId] = useState(() => location.hash.match(/^#authorize=([\w-]{16,80})$/)?.[1] ?? null);
  const isAccount = session.actor.role === 'ADMIN';
  // Feature canary: tabela mais densa. Some na hora se a conta for fixada no canal estável.
  const compact = !!session.flags['ui.compact_table'];
  const pad = compact ? 'py-2' : 'py-3';
  const darkAllowed = !!session.flags['ui.dark_mode'];
  const { theme, toggle } = useTheme(darkAllowed);
  const can = useCallback((p: Permission) => session.permissions.includes(p), [session]);
  const [name, setName] = useState('');
  const [cpf, setCpf] = useState('');
  const [tab, setTab] = useState<Status | 'ALL'>('ALL');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<{ sortBy: typeof SORT_COLUMNS[number]; sortDirection: 'asc' | 'desc' }>({ sortBy: 'name', sortDirection: 'asc' });
  const listRequest = useRef(0);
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
    const request = ++listRequest.current;
    setLoading(true);
    setLoadError('');
    try {
      const [list, s] = await Promise.all([
        api.list({ name: qName, cpf: qCpf, status: tab === 'ALL' ? undefined : tab, page, pageSize: PAGE_SIZE, ...sort }),
        api.stats(),
      ]);
      if (request !== listRequest.current) return;
      setData(list);
      setStats(s);
    } catch (e) {
      if (request !== listRequest.current) return;
      if (e instanceof ApiError && e.status === 401) return onLogout();
      setLoadError(e instanceof Error ? e.message : t('common.failed'));
    } finally {
      if (request === listRequest.current) setLoading(false);
    }
  }, [qName, qCpf, tab, page, sort, onLogout]);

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
      toast(t(`action.done.${action}`, { name: c.name }));
      setPending(null);
      void load();
    } catch (e) {
      toast(e instanceof Error ? e.message : t('common.failed'), 'error');
    }
  }

  const filtered = !!(name || cpf);
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-56px)] max-w-[1240px] flex-col px-4 pb-6 sm:px-6">
      <header className="flex items-center justify-between gap-3 py-4">
        <div className="flex items-center gap-2.5">
          <img src="./icon.svg" alt="" className="size-7" />
          <span className="text-[15px] font-semibold tracking-[-0.01em]">{t('app.name')}</span>
        </div>
        <div className="flex items-center gap-2">
          {isAccount && (session.actor.contractedPlan ?? session.plan) !== 'ENTERPRISE' && (
            <button className="btn btn-ghost btn-sm text-brand-ink" onClick={() => setUpgradeOpen(true)} aria-label={t('header.upgrade')}>
              <Sparkles size={15} /> <span className="hidden sm:inline">{t('header.upgrade')}</span>
            </button>
          )}
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => (darkAllowed ? toggle() : isAccount ? setUpgradeOpen(true) : toast(t('theme.locked')))}
            aria-label={darkAllowed ? t(theme === 'dark' ? 'theme.toLight' : 'theme.toDark') : t('theme.locked')}
            title={darkAllowed ? t(theme === 'dark' ? 'theme.toLight' : 'theme.toDark') : t('theme.locked')}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            {!darkAllowed && <Lock size={11} className="-ml-1 text-ink-3" />}
          </button>
          <button
            className="ml-1 flex items-center gap-2.5 rounded-full py-0.5 pr-0.5 pl-0.5 text-left transition-colors hover:bg-idle-soft sm:pl-3"
            onClick={() => setSettingsOpen(true)}
            aria-label={t('settings.open')}
            aria-haspopup="dialog"
          >
            <span className="hidden text-right leading-tight sm:block">
              <span className="block text-[13px] font-medium">{session.actor.name}</span>
              <span className="inline-flex items-center gap-1 text-[12px] text-ink-3">
                {t(`role.${session.actor.role}`)} · <span className="font-medium text-brand-ink">{t(`plan.${session.actor.contractedPlan ?? session.plan}`)}</span>
                {session.actor.channel === 'canary' && <> · <span className="font-medium text-warn">{t('channel.badge.canary')}</span></>}
              </span>
            </span>
            <Avatar session={session} size={34} />
          </button>
        </div>
      </header>

      {session.actor.readOnly && <p className="mt-2 rounded-xl border border-line bg-surface px-4 py-3 text-ink-2" role="status">{t('trial.expired')}</p>}

      <section className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-[-0.025em]">{t('page.title')}</h1>
          <p className="mt-0.5 text-ink-2">{t('page.subtitle')}</p>
        </div>
        <div className="flex gap-2">
        {session.flags['customers.export_csv'] && (
          <a className="btn btn-ghost" href={api.exportUrl} download>
            <Download size={16} /> {t('page.export')}
          </a>
        )}
        {can('customers:create') && (
          <button
            className="btn btn-primary"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus size={16} /> {t('page.new')}
          </button>
        )}
        </div>
      </section>

      <nav className="-mx-4 mt-6 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line px-4 sm:mx-0 sm:px-0" aria-label={t('tabs.aria')}>
        {TABS.map((key) => {
          const active = tab === key;
          const n = count(key);
          return (
            <button
              key={key}
              onClick={() => setTab(key)}
              aria-current={active}
              className={`flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-[13.5px] font-medium transition-colors ${
                active ? 'border-brand text-ink' : 'border-transparent text-ink-3 hover:text-ink-2'
              }`}
            >
              {t(`tabs.${key}`)}
              {n !== null && <span className={`num rounded-md px-1.5 text-[12px] ${active ? 'bg-brand-soft text-brand-ink' : 'bg-idle-soft'}`}>{n}</span>}
            </button>
          );
        })}
      </nav>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_220px_auto]">
        <div className="relative">
          <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
          <input className="input pl-9" placeholder={t('filter.name')} value={name} onChange={(e) => setName(e.target.value)} aria-label={t('filter.name')} />
        </div>
        {can('customers:read_pii') && (
          <input
            className="input num"
            placeholder={t('filter.cpf')}
            inputMode="numeric"
            value={cpf}
            onChange={(e) => setCpf(maskCpf(e.target.value))}
            aria-label={t('filter.cpf')}
          />
        )}
        {filtered && (
          <button className="btn btn-ghost" onClick={() => { setName(''); setCpf(''); }}>
            <X size={15} /> {t('filter.clear')}
          </button>
        )}
      </div>

      <section className="mt-4 overflow-hidden rounded-2xl border border-line bg-surface" aria-busy={loading}>
        {loadError ? (
          <Empty title={t('empty.loadError')} body={loadError} action={<button className="btn btn-ghost" onClick={load}>{t('empty.retry')}</button>} />
        ) : !data ? (
          <SkeletonRows />
        ) : data.items.length === 0 ? (
          filtered ? (
            <Empty title={t('empty.noMatch')} body={t('empty.noMatchHint')} />
          ) : (
            <Empty
              title={tab === 'ALL' ? t('empty.none') : t('empty.noneInStatus')}
              body={tab === 'ALL' && can('customers:create') ? t('empty.noneHint') : ''}
            />
          )
        ) : (
          <>
            {/* Rolagem horizontal em vez de cortar as ações quando o idioma tem rótulos longos. */}
            <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left">
              <thead className="border-b border-line text-[12.5px] text-ink-3">
                <tr>
                  {SORT_COLUMNS.map((column) => {
                    const selected = sort.sortBy === column;
                    const Icon = !selected ? ChevronsUpDown : sort.sortDirection === 'asc' ? ChevronUp : ChevronDown;
                    return (
                      <th key={column} scope="col" className="px-4 py-2.5 font-medium" aria-sort={selected ? (sort.sortDirection === 'asc' ? 'ascending' : 'descending') : undefined}>
                        {column === 'cpf' && !can('customers:read_pii') ? t('table.cpf') : (
                          <button type="button" className="inline-flex items-center gap-1 rounded-sm hover:text-ink focus-visible:outline" onClick={() => {
                            setSort({ sortBy: column, sortDirection: selected && sort.sortDirection === 'asc' ? 'desc' : 'asc' });
                            setPage(1);
                          }}>
                            {t(`table.${column}`)} <Icon size={14} aria-hidden />
                          </button>
                        )}
                      </th>
                    );
                  })}
                  <th className="px-4 py-2.5"><span className="sr-only">{t('table.actions')}</span></th>
                </tr>
              </thead>
              <tbody className={`divide-y divide-line transition-opacity ${loading ? 'opacity-60' : ''}`}>
                {data.items.map((c) => (
                  <tr key={c.id} className={`hover:bg-canvas/60 ${compact ? 'align-middle' : 'align-top'}`}>
                    <td className={`px-4 ${pad}`}>
                      {compact ? (
                        <div className="flex items-center gap-2">
                          <span className="font-medium whitespace-nowrap">{c.name}</span>
                          <StatusPill status={c.status} />
                        </div>
                      ) : (
                        <>
                          <div className="font-medium">{c.name}</div>
                          <div className="mt-1 flex items-center gap-2">
                            <StatusPill status={c.status} />
                            {c.statusReason && <span className="truncate text-[12px] text-ink-3" title={c.statusReason}>{c.statusReason}</span>}
                          </div>
                        </>
                      )}
                    </td>
                    <td className={`num px-4 whitespace-nowrap ${pad}`}>{c.cpf}</td>
                    <td className={`num px-4 whitespace-nowrap ${pad}`}>{c.phone}</td>
                    <td className={`px-4 text-ink-2 ${pad} ${compact ? 'w-full max-w-0 min-w-[160px] truncate' : 'min-w-[240px]'}`} title={compact ? c.fullAddress : undefined}>{c.fullAddress}</td>
                    <td className={`w-px px-4 ${pad}`}>
                      <RowActions c={c} can={can} history={session.flags['customers.history']} onEdit={() => { setEditing(c); setFormOpen(true); }} onAction={(a) => setPending({ c, action: a })} onHistory={() => setHistoryOf(c)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>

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
                    <RowActions c={c} can={can} history={session.flags['customers.history']} onEdit={() => { setEditing(c); setFormOpen(true); }} onAction={(a) => setPending({ c, action: a })} onHistory={() => setHistoryOf(c)} />
                  </div>
                </li>
              ))}
            </ul>

            {pages > 1 && (
              <div className="flex items-center justify-between border-t border-line px-4 py-3 text-[13px] text-ink-2">
                <span className="num">{t('table.total', { count: data.total })}</span>
                <div className="flex items-center gap-2">
                  <button className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{t('table.prev')}</button>
                  <span className="num">{page}/{pages}</span>
                  <button className="btn btn-ghost btn-sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>{t('table.next')}</button>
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
          toast(created ? t('form.created', { name: c.name }) : t('form.saved'));
          void load();
        }}
      />
      <ReasonDialog pending={pending} onClose={() => setPending(null)} onConfirm={runAction} />
      <HistorySheet customer={historyOf} onClose={() => setHistoryOf(null)} />
      {isAccount && <UpgradeDialog open={upgradeOpen} onClose={() => setUpgradeOpen(false)} onUpgraded={onRefresh} toast={toast} />}
      <AccountSettings open={settingsOpen} onClose={() => setSettingsOpen(false)} session={session} onRefresh={onRefresh} onLogout={onLogout} toast={toast} />
      {consentId && <OAuthConsent id={consentId} onDone={() => setConsentId(null)} toast={toast} />}
      <Toasts items={toasts} />
    </div>
  );
}

function RowActions(props: { c: Customer; can: (p: Permission) => boolean; history: boolean; onEdit: () => void; onAction: (a: Action) => void; onHistory: () => void }) {
  const { t } = useT();
  const { c, can } = props;
  // Inativar fica sempre por último (é a ação destrutiva da linha).
  const actions = AVAILABLE[c.status].filter((a) => can(ACTION_COPY[a].perm));
  return (
    <div className="flex flex-wrap gap-1.5 md:flex-nowrap md:justify-end">
      {can('customers:update') && c.status !== 'INACTIVE' && (
        <button className="btn btn-ghost btn-sm" onClick={props.onEdit}><Pencil size={14} /> {t('row.edit')}</button>
      )}
      {actions.map((a) => {
        const Icon = ACTION_COPY[a].icon;
        return (
          <button key={a} className={`btn btn-sm ${a === 'inactivate' ? 'btn-danger' : 'btn-ghost'}`} onClick={() => props.onAction(a)}>
            <Icon size={14} className="hidden lg:block" /> {t(`action.${a}`)}
          </button>
        );
      })}
      {can('audit:read') && props.history && (
        <button className="btn btn-ghost btn-sm" onClick={props.onHistory} aria-label={t('row.history', { name: c.name })} title={t('history.title')}>
          <History size={14} />
        </button>
      )}
    </div>
  );
}

function ReasonDialog(props: { pending: { c: Customer; action: Action } | null; onClose: () => void; onConfirm: (c: Customer, a: Action, reason?: string) => Promise<void> }) {
  const { t } = useT();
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
      title={p ? t('action.confirm', { action: t(`action.${p.action}`), name: p.c.name }) : ''}
      description={
        p?.action === 'inactivate' ? t('action.desc.inactivate') : p?.action === 'suspend' ? t('action.desc.suspend') : t('action.desc.activate')
      }
      footer={
        <>
          <button className="btn btn-ghost" onClick={props.onClose}>{t('common.cancel')}</button>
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
            {busy && <LoaderCircle size={15} className="animate-spin" />} {p && t(`action.${p.action}`)}
          </button>
        </>
      }
    >
      {copy?.needsReason ? (
        <Field label={t('action.reason')} hint={t('action.reasonHint')}>
          <textarea className="input h-24 resize-none py-2" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={280} autoFocus />
        </Field>
      ) : (
        <p className="text-ink-2">{t('action.logged')}</p>
      )}
    </Dialog>
  );
}

function HistorySheet({ customer, onClose }: { customer: Customer | null; onClose: () => void }) {
  const { t, locale } = useT();
  const [items, setItems] = useState<AuditEntry[] | null>(null);
  useEffect(() => {
    setItems(null);
    if (customer) api.history(customer.id).then(setItems).catch(() => setItems([]));
  }, [customer]);
  const fmt = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }), [locale]);
  return (
    <Dialog open={!!customer} onClose={onClose} side title={t('history.title')} description={customer?.name}>
      {!items ? (
        <LoaderCircle className="animate-spin text-ink-3" />
      ) : (
        <ol className="relative grid gap-5 border-l border-line pl-5">
          {[...items].reverse().map((e) => (
            <li key={e.id} className="relative">
              <span className="absolute top-1.5 -left-[25px] size-2 rounded-full bg-brand ring-4 ring-surface" />
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-medium">{t(`event.${e.action}` as MessageKey)}</span>
                <time className="num text-[12px] text-ink-3">{fmt.format(new Date(e.at))}</time>
              </div>
              <p className="text-[13px] text-ink-2">{t('history.via', { actor: e.actor.name, via: e.via.toUpperCase() })}</p>
              {e.changes.length > 0 && (
                <p className="mt-1 text-[13px] text-ink-2">{t('history.changed', { fields: e.changes.map((c) => t(`field.${c}` as MessageKey)).join(', ') })}</p>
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
function VersionBadge({ inline = false }: { inline?: boolean }) {
  const { t, locale } = useT();
  const [v, setV] = useState<{ version: string; commit: string; builtAt: string; environment: string } | null>(null);
  useEffect(() => {
    api.version().then(setV).catch(() => {});
  }, []);
  const mismatch = v && v.version !== __APP_VERSION__;
  const Tag = inline ? 'p' : 'footer';
  return (
    <Tag
      className={inline ? 'code login-version text-[11.5px] text-ink-2' : 'code mx-auto w-full max-w-[1240px] px-4 pt-6 pb-5 text-[11.5px] text-ink-3 sm:px-6'}
      title={v ? t('version.title', { api: v.version, commit: v.commit, built: new Date(v.builtAt).toLocaleString(locale) }) : undefined}
    >
      v{__APP_VERSION__}
      {v && <> · {v.commit} · {v.environment === 'production' ? 'prod' : v.environment}</>}
      {mismatch && <span className="ml-1 text-warn">· {t('version.stale')}</span>}
    </Tag>
  );
}
