import { Bot, Camera, Languages, LoaderCircle, LogOut, Mail, Trash2, UserRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { browserLocale, LOCALES, useT, type LocalePreference } from '../i18n';
import { api, type Session } from '../lib/api';
import { ConnectAiPanel } from './ConnectAi';
import { Dialog } from './ui';

type Section = 'profile' | 'preferences' | 'ai';
type Toast = (text: string, tone?: 'ok' | 'error') => void;

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';

/** Foto de perfil ou iniciais. */
export function Avatar({ session, size = 32 }: { session: Session; size?: number }) {
  return session.avatar ? (
    <img src={session.avatar} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-full bg-brand-soft font-semibold text-brand-ink"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
    >
      {initials(session.actor.name)}
    </span>
  );
}

/** E-mail usado para entrar na conta. */
function EmailField({ session, toast }: { session: Session; toast: Toast }) {
  const { t } = useT();
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState(session.email ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => setEmail(session.email ?? ''), [session.email]);
  const dirty = email.trim().toLowerCase() !== (session.email ?? '');
  return (
    <form
      className="grid max-w-sm gap-1.5 border-t border-line pt-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await api.requestEmailChange(email.trim(), password);
          setPassword('');
          setEmail(session.email ?? '');
          toast(t('settings.emailConfirmationSent'));
        } catch (err) {
          toast(err instanceof Error ? err.message : t('common.failed'), 'error');
        } finally {
          setBusy(false);
        }
      }}
    >
      <label htmlFor="settings-email" className="text-[13px] font-medium">{t('settings.email')}</label>
      <div className="flex gap-2">
        <input id="settings-email" className="input min-w-0 flex-1" type="email" autoComplete="email" maxLength={254} required value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      {dirty && <>
        <label htmlFor="settings-email-password" className="text-[13px] font-medium">{t('login.password')}</label>
        <input id="settings-email-password" className="input" type="password" autoComplete="current-password" maxLength={256} required value={password} onChange={(e) => setPassword(e.target.value)} />
        <button className="btn btn-ghost justify-self-start" disabled={busy || !password}>
          {busy ? <LoaderCircle size={14} className="animate-spin" /> : <Mail size={14} />} {t('login.sendLink')}
        </button>
      </>}
      <span className="text-[12.5px] text-ink-3">{t('settings.emailHint')}</span>
    </form>
  );
}

/** Reduz no navegador para 256 px (corte central) e converte para WebP; cai para JPEG se o navegador não gerar WebP. */
async function toAvatarBlob(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  canvas.getContext('2d')!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 256, 256);
  bmp.close();
  const encode = (type: string) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.85));
  const webp = await encode('image/webp');
  return webp?.type === 'image/webp' ? webp : (await encode('image/jpeg'))!;
}

/** Configurações da conta: foto, idioma e Conectar IA, num só lugar (abre pelo avatar no topo). */
export function AccountSettings(props: {
  open: boolean;
  onClose: () => void;
  session: Session;
  onRefresh: () => void;
  onLogout: () => void;
  toast: Toast;
  initial?: Section;
}) {
  const { t, preference, setLocale } = useT();
  const [section, setSection] = useState<Section>(props.initial ?? 'profile');
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const hasAi = props.session.actor.role !== 'SUPERADMIN';
  useEffect(() => {
    if (props.open) setSection(props.initial ?? 'profile');
  }, [props.open, props.initial]);

  const nav: { id: Section; icon: typeof Bot; label: string }[] = [
    { id: 'profile', icon: UserRound, label: t('settings.profile') },
    { id: 'preferences', icon: Languages, label: t('settings.preferences') },
    ...(hasAi ? [{ id: 'ai' as const, icon: Bot, label: t('connect.title') }] : []),
  ];

  async function logout() {
    await api.logout().catch(() => {});
    props.onLogout();
  }

  async function upload(f: File) {
    setBusy(true);
    try {
      await api.setAvatar(await toAvatarBlob(f));
      props.onRefresh();
      props.toast(t('settings.photoSaved'));
    } catch (e) {
      props.toast(e instanceof Error ? e.message : t('common.failed'), 'error');
    } finally {
      setBusy(false);
      if (file.current) file.current.value = '';
    }
  }

  return (
    <Dialog open={props.open} onClose={props.onClose} wide title={t('settings.title')}>
      <div className="grid gap-5 md:grid-cols-[168px_minmax(0,1fr)]">
        <nav className="-mx-1 flex gap-1 overflow-x-auto md:mx-0 md:flex-col" aria-label={t('settings.title')}>
          {nav.map(({ id, icon: Icon, label }) => (
            <button
              key={id}
              className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-[13.5px] transition-colors ${section === id ? 'bg-idle-soft font-medium text-ink' : 'text-ink-2 hover:bg-idle-soft/60'}`}
              aria-current={section === id ? 'page' : undefined}
              onClick={() => setSection(id)}
            >
              <Icon size={15} /> {label}
            </button>
          ))}
          <button
            className="hidden shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-[13.5px] text-ink-2 hover:bg-idle-soft/60 md:mt-auto md:flex"
            onClick={logout}
          >
            <LogOut size={15} /> {t('header.logout')}
          </button>
        </nav>

        <div className="min-h-[280px] min-w-0">
          {section === 'profile' && (
            <div className="grid gap-5">
              <div className="flex items-center gap-4">
                <Avatar session={props.session} size={72} />
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-semibold">{props.session.actor.name}</div>
                  <div className="text-[13px] text-ink-3">
                    {t(`role.${props.session.actor.role}`)}
                    {props.session.actor.role !== 'SUPERADMIN' && <> · {t(`plan.${props.session.plan}`)}</>}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label={t('settings.photoChange')} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
                <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => file.current?.click()}>
                  {busy ? <LoaderCircle size={14} className="animate-spin" /> : <Camera size={14} />} {t('settings.photoChange')}
                </button>
                {props.session.avatar && (
                  <button
                    className="btn btn-ghost btn-sm"
                    disabled={busy}
                    onClick={async () => {
                      await api.removeAvatar().catch(() => props.toast(t('common.failed'), 'error'));
                      props.onRefresh();
                    }}
                  >
                    <Trash2 size={14} /> {t('settings.photoRemove')}
                  </button>
                )}
              </div>
              {props.session.actor.role !== 'SUPERADMIN' && <EmailField session={props.session} toast={props.toast} />}
            </div>
          )}

          {section === 'preferences' && (
            <label className="grid max-w-sm gap-1.5">
              <span className="text-[13px] font-medium">{t('lang.switch')}</span>
              <select className="input" value={preference} onChange={(e) => setLocale(e.target.value as LocalePreference)}>
                <option value="auto">{t('settings.languageAuto', { name: LOCALES[browserLocale()] })}</option>
                {Object.entries(LOCALES).map(([code, name]) => (
                  <option key={code} value={code} lang={code}>{name}</option>
                ))}
              </select>
              <span className="text-[12.5px] text-ink-3">{t('settings.languageHint')}</span>
            </label>
          )}

          {section === 'ai' && hasAi && <ConnectAiPanel active={props.open && section === 'ai'} toast={props.toast} />}
        </div>
        {/* No celular o menu vira abas no topo; sair fica no fim, sempre visível. */}
        <button className="btn btn-ghost w-full md:hidden" onClick={logout}>
          <LogOut size={15} /> {t('header.logout')}
        </button>
      </div>
    </Dialog>
  );
}
