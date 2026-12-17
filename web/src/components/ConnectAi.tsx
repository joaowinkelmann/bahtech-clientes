import { Bot, Check, Copy, KeyRound, LoaderCircle, Lock, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useT, type MessageKey } from '../i18n';
import { api, type AccessKey } from '../lib/api';
import { CLIENTS, KEY_PLACEHOLDER, snippet, type ClientId, type Mode } from '../lib/mcpClients';
import { Dialog, Field } from './ui';

type Info = Awaited<ReturnType<typeof api.accessInfo>>;
const EXPIRY = [30, 90, 365, null] as const;

/**
 * "Conectar IA" (seção das configurações da conta): escolhe o cliente (Claude, Gemini, Codex, Cursor, VS Code),
 * o modo (OAuth ou API key) e copia o comando. Carrega os dados quando a seção fica ativa.
 */
export function ConnectAiPanel(props: { active: boolean; toast: (text: string, tone?: 'ok' | 'error') => void }) {
  const { t } = useT();
  const [info, setInfo] = useState<Info | null>(null);
  const [client, setClient] = useState<ClientId>('claude-code');
  const [mode, setMode] = useState<Mode>('oauth');
  const [keys, setKeys] = useState<AccessKey[]>([]);
  const [newToken, setNewToken] = useState<string | null>(null);

  const loadKeys = useCallback(() => api.accessKeys().then(setKeys).catch(() => {}), []);
  useEffect(() => {
    if (!props.active) return;
    setNewToken(null);
    api.accessInfo().then(setInfo).catch(() => props.toast(t('common.failed'), 'error'));
    void loadKeys();
  }, [props.active]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <p className="text-[13px] text-ink">{t('connect.subtitle')}</p>
      {!info ? (
        <LoaderCircle className="animate-spin text-ink-3" />
      ) : !info.allowed ? (
        <div className="grid justify-items-start gap-3 rounded-xl border border-line px-4 py-4">
          <span className="flex items-center gap-2 font-medium"><Lock size={15} className="text-ink-3" /> {t('connect.locked')}</span>
          <p className="text-[13px] text-ink-2">{t('connect.lockedHint')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
          <div className="@container grid grid-cols-[minmax(0,1fr)] gap-4">
            <Field label={t('connect.client')}>
              <select className="input min-h-11" value={client} onChange={(e) => setClient(e.target.value as ClientId)}>
                {CLIENTS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('connect.mode')}>
              {(['oauth', 'key'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  onClick={() => setMode(m)}
                  className={`btn min-h-11 border ${mode === m ? 'border-brand bg-brand-soft text-brand-ink' : 'border-line text-ink-2 hover:bg-idle-soft'}`}
                >
                  {t(`connect.mode.${m}`)}
                </button>
              ))}
            </div>
            {mode === 'key' && !newToken && <CreateKey defaultName={CLIENTS.find((c) => c.id === client)!.name} onCreated={(tok) => { setNewToken(tok); void loadKeys(); }} toast={props.toast} />}
            {mode === 'key' && newToken && <p className="rounded-xl bg-warn-soft px-3 py-2 text-[13px] text-warn" role="status">{t('connect.keyOnce')}</p>}
            <Snippet info={info} client={client} mode={mode} token={newToken} />
            <Steps client={client} mode={mode} />
            <p className="text-[12px] text-ink-2">{t(mode === 'oauth' ? 'connect.oauthNote' : 'connect.keyNote')}</p>
          </div>
          <KeyList keys={keys} onRevoke={async (k) => {
            try {
              await api.revokeKey(k.id);
              props.toast(t('connect.revoked'));
              void loadKeys();
            } catch (e) {
              props.toast(e instanceof Error ? e.message : t('common.failed'), 'error');
            }
          }} />
        </div>
      )}
    </div>
  );
}

function Snippet({ info, client, mode, token }: { info: Info; client: ClientId; mode: Mode; token: string | null }) {
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  const s = snippet(client, mode, info.mcpUrl, info.serverName, token ?? KEY_PLACEHOLDER);
  useEffect(() => setCopied(false), [s.code]);
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-xl border border-line bg-surface px-3 py-1">
        <span className="min-w-0 text-[13px] font-medium [overflow-wrap:anywhere]">
          {s.where === 'file' ? t('connect.where.file', { file: s.file ?? '' }) : t(`connect.where.${s.where}`)}
        </span>
        <button
          className="btn btn-ghost min-h-11"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(s.code);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />} {t(copied ? 'upgrade.copied' : 'upgrade.copy')}
        </button>
      </div>
      <pre className="code rounded-b-xl border border-t-0 border-line bg-idle-soft px-3 py-3 text-[12.5px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{s.code}</pre>
    </div>
  );
}

const STEPS: Record<ClientId, Record<Mode, number>> = {
  'claude-code': { oauth: 2, key: 1 },
  'claude-desktop': { oauth: 2, key: 2 },
  gemini: { oauth: 2, key: 1 },
  codex: { oauth: 1, key: 1 },
  cursor: { oauth: 2, key: 1 },
  vscode: { oauth: 2, key: 2 },
};

function Steps({ client, mode }: { client: ClientId; mode: Mode }) {
  const { t } = useT();
  const name = CLIENTS.find((c) => c.id === client)!.name;
  return (
    <div>
      <p className="mb-1.5 text-[13px] font-medium">{t('connect.then', { client: name })}</p>
      <ol className="list-inside list-decimal space-y-1 text-[13px] text-ink">
        {Array.from({ length: STEPS[client][mode] }, (_, i) => (
          <li key={i}>{t(`connect.steps.${client}.${mode}.${i + 1}` as MessageKey)}</li>
        ))}
      </ol>
    </div>
  );
}

function CreateKey({ defaultName, onCreated, toast }: { defaultName: string; onCreated: (token: string) => void; toast: (text: string, tone?: 'ok' | 'error') => void }) {
  const { t } = useT();
  const [name, setName] = useState(defaultName);
  const [write, setWrite] = useState(false);
  const [days, setDays] = useState<number | null>(90);
  const [busy, setBusy] = useState(false);
  useEffect(() => setName(defaultName), [defaultName]);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 py-2 @min-[380px]:grid-cols-2">
      <Field label={t('connect.keyName')} className="col-span-full min-w-0">
        <input className="input min-h-11" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label={t('connect.access')} className="min-w-0">
        <select className="input min-h-11" value={write ? 'rw' : 'r'} onChange={(e) => setWrite(e.target.value === 'rw')}>
          <option value="r">{t('connect.scope.read')}</option>
          <option value="rw">{t('connect.scope.write')}</option>
        </select>
      </Field>
      <Field label={t('connect.expires')} className="min-w-0">
        <select className="input min-h-11" value={days ?? 'never'} onChange={(e) => setDays(e.target.value === 'never' ? null : Number(e.target.value))}>
          {EXPIRY.map((d) => <option key={d ?? 'never'} value={d ?? 'never'}>{d ? t('connect.days', { count: d }) : t('connect.never')}</option>)}
        </select>
      </Field>
      <button
        className="btn btn-primary col-span-full min-h-11 @min-[380px]:justify-self-end"
        disabled={busy || !name.trim()}
        onClick={async () => {
          setBusy(true);
          try {
            const r = await api.createKey(name.trim(), write ? ['customers.read', 'customers.write'] : ['customers.read'], days);
            onCreated(r.token);
          } catch (e) {
            toast(e instanceof Error ? e.message : t('common.failed'), 'error');
          } finally {
            setBusy(false);
          }
        }}
      >
        <KeyRound size={15} /> {t('connect.createKey')}
      </button>
    </div>
  );
}

function KeyList({ keys, onRevoke }: { keys: AccessKey[]; onRevoke: (k: AccessKey) => void }) {
  const { t, locale } = useT();
  const date = (d: string) => new Date(d).toLocaleDateString(locale, { dateStyle: 'medium' });
  return (
    <section>
      <h3 className="mb-2 flex items-center gap-2 text-[13px] font-semibold"><Bot size={15} className="text-ink-3" /> {t('connect.keys')}</h3>
      {keys.length === 0 ? (
        <p className="text-[13px] text-ink-2">{t('connect.noKeys')}</p>
      ) : (
        <ul className="grid gap-2">
          {keys.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border border-line px-4 py-2.5 text-[13px]">
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <span className="font-medium">{k.kind === 'oauth' ? k.clientName ?? k.name : k.name}</span>
                <span className="text-ink-3"> · {t(`connect.kind.${k.kind}`)} · {t(k.scopes.includes('customers.write') ? 'connect.scope.write' : 'connect.scope.read')}</span>
                <span className="code block text-[12px] text-ink-3">{k.prefix}…</span>
              </span>
              <span className="flex flex-wrap items-center gap-3 text-[12px] text-ink-3">
                <span>{k.lastUsedAt ? t('connect.lastUsed', { date: date(k.lastUsedAt) }) : t('connect.neverUsed')}</span>
                {k.expiresAt && <span>{t('connect.expiresOn', { date: date(k.expiresAt) })}</span>}
                <button className="btn btn-danger btn-sm" onClick={() => onRevoke(k)} aria-label={t('connect.revokeOf', { name: k.clientName ?? k.name })}>
                  <Trash2 size={14} /> {t('connect.revoke')}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Tela de consentimento do OAuth: aparece quando um cliente MCP manda o usuário para /oauth/authorize. */
export function OAuthConsent({ id, onDone, toast }: { id: string; onDone: () => void; toast: (text: string, tone?: 'ok' | 'error') => void }) {
  const { t } = useT();
  const [req, setReq] = useState<Awaited<ReturnType<typeof api.oauthPending>> | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.oauthPending(id).then(setReq).catch((e) => setError(e instanceof Error ? e.message : t('common.failed')));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function answer(approve: boolean) {
    setBusy(true);
    try {
      const { redirectTo } = await api.oauthConsent(id, approve);
      history.replaceState(null, '', location.pathname);
      window.location.assign(redirectTo);
    } catch (e) {
      toast(e instanceof Error ? e.message : t('common.failed'), 'error');
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={() => { history.replaceState(null, '', location.pathname); onDone(); }}
      title={t('consent.title')}
      footer={req && (
        <>
          <button className="btn btn-ghost" disabled={busy} onClick={() => answer(false)}>{t('consent.deny')}</button>
          <button className="btn btn-primary" disabled={busy} onClick={() => answer(true)}>{busy && <LoaderCircle size={15} className="animate-spin" />} {t('consent.allow')}</button>
        </>
      )}
    >
      {error ? (
        <p className="text-danger">{error}</p>
      ) : !req ? (
        <LoaderCircle className="animate-spin text-ink-3" />
      ) : (
        <div className="grid gap-3">
          <p>{t('consent.wants', { client: req.clientName })}</p>
          <ul className="grid gap-1.5 text-[13px] text-ink-2">
            {req.scopes.map((s) => <li key={s} className="flex items-center gap-2"><Check size={14} className="text-ok" /> {t(`consent.scope.${s}` as MessageKey)}</li>)}
          </ul>
          <p className="text-[12px] text-ink-3">{t('consent.redirect', { host: req.redirectHost })}</p>
          <p className="text-[12px] text-ink-3">{t('consent.revoke')}</p>
        </div>
      )}
    </Dialog>
  );
}
