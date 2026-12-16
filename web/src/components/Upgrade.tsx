import { Check, Copy, CreditCard, LoaderCircle, QrCode, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT, type MessageKey } from '../i18n';
import { api, money, type BillingOverview, type CheckoutResult, type PaidPlan, type Plan } from '../lib/api';
import { mountCardBrick } from '../lib/mercadopago';
import { Dialog, Field } from './ui';

const RANK: Record<Plan, number> = { FREE: 0, PRO: 1, ENTERPRISE: 2 };
const PERKS: Record<PaidPlan, MessageKey[]> = {
  PRO: ['upgrade.perk.dark', 'upgrade.perk.csv'],
  ENTERPRISE: ['upgrade.perk.dark', 'upgrade.perk.csv', 'upgrade.perk.mcp'],
};

type Step = { kind: 'plans' } | { kind: 'pay'; plan: PaidPlan } | { kind: 'pix'; plan: PaidPlan; result: CheckoutResult } | { kind: 'done'; plan: PaidPlan };

export function UpgradeDialog(props: { open: boolean; onClose: () => void; onUpgraded: () => void; toast: (text: string, tone?: 'ok' | 'error') => void }) {
  const { t } = useT();
  const [info, setInfo] = useState<BillingOverview | null>(null);
  const [step, setStep] = useState<Step>({ kind: 'plans' });

  useEffect(() => {
    if (!props.open) return;
    setStep({ kind: 'plans' });
    api.billing().then(setInfo).catch(() => props.toast(t('common.failed'), 'error'));
  }, [props.open]); // eslint-disable-line react-hooks/exhaustive-deps

  const done = (plan: PaidPlan) => {
    setStep({ kind: 'done', plan });
    props.onUpgraded();
  };

  return (
    <Dialog open={props.open} onClose={props.onClose} wide title={t('upgrade.title')} description={t('upgrade.subtitle')}>
      {!info ? (
        <LoaderCircle className="animate-spin text-ink-3" />
      ) : step.kind === 'plans' ? (
        <Plans info={info} onPick={(plan) => setStep({ kind: 'pay', plan })} />
      ) : step.kind === 'pay' ? (
        <Pay info={info} plan={step.plan} onBack={() => setStep({ kind: 'plans' })} onPix={(result) => setStep({ kind: 'pix', plan: step.plan, result })} onApproved={() => done(step.plan)} toast={props.toast} />
      ) : step.kind === 'pix' ? (
        <Pix info={info} result={step.result} onApproved={() => done(step.plan)} toast={props.toast} />
      ) : (
        <div className="grid justify-items-center gap-3 py-6 text-center">
          <span className="grid size-12 place-items-center rounded-full bg-ok-soft text-ok"><Check size={24} /></span>
          <p className="text-[16px] font-semibold">{t('upgrade.done', { plan: t(`plan.${step.plan}`) })}</p>
          <p className="max-w-sm text-ink-2">{t('upgrade.doneHint')}</p>
          <button className="btn btn-primary mt-2" onClick={props.onClose}>{t('common.close')}</button>
        </div>
      )}
    </Dialog>
  );
}

function Plans({ info, onPick }: { info: BillingOverview; onPick: (p: PaidPlan) => void }) {
  const { t, locale } = useT();
  return (
    <>
      {info.trial && (
        <p className="mb-4 rounded-xl border border-line bg-brand-soft/40 px-4 py-3 text-[13px] text-ink-2">
          {t('upgrade.trialActive', { plan: t(`plan.${info.trial.plan}`), date: new Date(info.trial.endsAt).toLocaleDateString(locale) })}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {(['PRO', 'ENTERPRISE'] as const).map((p) => {
          const owned = RANK[info.plan] >= RANK[p];
          return (
            <div key={p} className={`flex flex-col rounded-2xl border p-4 ${p === 'PRO' ? 'border-brand' : 'border-line'}`}>
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-semibold">{t(`plan.${p}`)}</h3>
                {p === 'PRO' && <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-brand-ink">{t('upgrade.popular')}</span>}
              </div>
              <p className="mt-2">
                <span className="num text-[24px] font-semibold tracking-[-0.02em]">{money(info.prices[p], locale)}</span>
                <span className="text-[13px] text-ink-3"> {t('upgrade.perMonth')}</span>
              </p>
              <ul className="mt-3 grid flex-1 gap-1.5 text-[13px] text-ink-2">
                {PERKS[p].map((k) => (
                  <li key={k} className="flex items-start gap-2"><Check size={14} className="mt-0.5 shrink-0 text-ok" /> {t(k)}</li>
                ))}
              </ul>
              <button className={`btn mt-4 ${owned ? 'btn-ghost' : 'btn-primary'}`} disabled={owned || !info.canPurchase || info.provider === 'disabled'} onClick={() => onPick(p)}>
                {owned ? t('upgrade.current') : t('upgrade.choose', { plan: t(`plan.${p}`) })}
              </button>
            </div>
          );
        })}
      </div>
      {!info.canPurchase && <p className="mt-4 text-[13px] text-ink-3">{t('upgrade.onlyAdmin')}</p>}
      {info.provider === 'disabled' && <p className="mt-4 text-[13px] text-ink-3">{t('upgrade.disabled')}</p>}
      {info.provider === 'fake' && <p className="mt-4 text-[12px] text-ink-3">{t('upgrade.testMode')}</p>}
    </>
  );
}

function Pay(props: {
  info: BillingOverview;
  plan: PaidPlan;
  onBack: () => void;
  onPix: (r: CheckoutResult) => void;
  onApproved: () => void;
  toast: (text: string, tone?: 'ok' | 'error') => void;
}) {
  const { t, locale } = useT();
  const [method, setMethod] = useState<'pix' | 'card'>('pix');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  const amount = props.info.prices[props.plan];

  const handle = (r: CheckoutResult) => {
    if (r.status === 'approved') return props.onApproved();
    if (r.status === 'rejected') return props.toast(t('upgrade.rejected'), 'error');
    if (r.challengeUrl) {
      window.open(r.challengeUrl, '_blank', 'noopener');
      return props.toast(t('upgrade.challenge'));
    }
    if (r.pix) return props.onPix(r);
    props.toast(t('upgrade.processing'));
  };

  async function pay(card?: Parameters<typeof api.checkout>[0]['card']) {
    setBusy(true);
    try {
      handle(await api.checkout({ plan: props.plan, method, payerEmail: email, card }));
    } catch (e) {
      props.toast(e instanceof Error ? e.message : t('common.failed'), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4">
      <div className="flex items-baseline justify-between rounded-xl border border-line px-4 py-3">
        <span>{t('upgrade.summary', { plan: t(`plan.${props.plan}`) })}</span>
        <span className="num font-semibold">{money(amount, locale)}</span>
      </div>
      <Field label={t('upgrade.email')} hint={t('upgrade.emailHint')}>
        <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value.trim())} placeholder={t('upgrade.emailPlaceholder')} />
      </Field>
      <div className="flex gap-1 rounded-xl bg-idle-soft p-1" role="tablist" aria-label={t('upgrade.method')}>
        {(['pix', 'card'] as const).map((m) => (
          <button
            key={m}
            role="tab"
            aria-selected={method === m}
            onClick={() => setMethod(m)}
            className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-1.5 text-[13px] font-medium transition-colors ${method === m ? 'bg-surface text-ink shadow-[0_1px_2px_oklch(0.2_0.03_265/0.12)]' : 'text-ink-3 hover:text-ink-2'}`}
          >
            {m === 'pix' ? <QrCode size={14} /> : <CreditCard size={14} />} {t(`upgrade.method.${m}`)}
          </button>
        ))}
      </div>
      {method === 'pix' ? (
        <p className="text-[13px] text-ink-2">{t('upgrade.pixHint')}</p>
      ) : props.info.publicKey ? (
        emailOk ? <CardBrick publicKey={props.info.publicKey} amount={amount} email={email} onToken={(card) => pay(card)} /> : <p className="text-[13px] text-ink-3">{t('upgrade.emailFirst')}</p>
      ) : (
        <div className="rounded-xl border border-dashed border-line-strong px-4 py-3 text-[13px] text-ink-2">
          {t('upgrade.cardTest')}
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn btn-ghost btn-sm" disabled={!emailOk || busy} onClick={() => pay({ token: 'tok_test', paymentMethodId: 'master', installments: 1 })}>{t('upgrade.cardTestApprove')}</button>
            <button className="btn btn-ghost btn-sm" disabled={!emailOk || busy} onClick={() => pay({ token: 'tok_reject', paymentMethodId: 'master', installments: 1 })}>{t('upgrade.cardTestReject')}</button>
          </div>
        </div>
      )}
      <div className="flex justify-between gap-2 border-t border-line pt-4">
        <button className="btn btn-ghost" onClick={props.onBack}>{t('common.back')}</button>
        {method === 'pix' && (
          <button className="btn btn-primary" disabled={!emailOk || busy} onClick={() => pay()}>
            {busy ? <LoaderCircle size={16} className="animate-spin" /> : <QrCode size={16} />} {t('upgrade.pixGenerate')}
          </button>
        )}
      </div>
    </div>
  );
}

function CardBrick(props: { publicKey: string; amount: number; email: string; onToken: (card: { token: string; paymentMethodId: string; installments: number; paymentTypeId: 'credit_card' | 'debit_card' }) => Promise<void> }) {
  const { t, locale } = useT();
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const onToken = useRef(props.onToken);
  onToken.current = props.onToken;
  useEffect(() => {
    let brick: { unmount: () => void } | null = null;
    let alive = true;
    mountCardBrick({
      publicKey: props.publicKey,
      containerId: 'mp-card-brick',
      amount: props.amount / 100,
      email: props.email,
      locale,
      onSubmit: (d, type) => onToken.current({ token: d.token, paymentMethodId: d.payment_method_id, installments: d.installments, paymentTypeId: type }),
      onError: () => alive && setState('error'),
    })
      .then((b) => (alive ? ((brick = b), setState('ready')) : b.unmount()))
      .catch(() => alive && setState('error'));
    return () => {
      alive = false;
      brick?.unmount();
    };
  }, [props.publicKey, props.amount, props.email, locale]);
  return (
    <div>
      {state === 'loading' && <LoaderCircle className="animate-spin text-ink-3" />}
      {state === 'error' && <p className="text-[13px] text-danger">{t('upgrade.brickError')}</p>}
      <div id="mp-card-brick" />
    </div>
  );
}

function Pix(props: { info: BillingOverview; result: CheckoutResult; onApproved: () => void; toast: (text: string, tone?: 'ok' | 'error') => void }) {
  const { t } = useT();
  const pix = props.result.pix!;
  const [copied, setCopied] = useState(false);
  const approved = useRef(props.onApproved);
  approved.current = props.onApproved;

  // Polling enquanto o Pix não é pago: o servidor reconsulta o pedido no provedor.
  useEffect(() => {
    const id = setInterval(async () => {
      const s = await api.payment(props.result.paymentId).catch(() => null);
      if (s?.status === 'approved') approved.current();
      if (s && s.status !== 'pending') clearInterval(id);
      if (s?.status === 'expired' || s?.status === 'rejected') props.toast(t('upgrade.pixExpired'), 'error');
    }, 3000);
    return () => clearInterval(id);
  }, [props.result.paymentId]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="grid justify-items-center gap-4 text-center">
      {pix.qrCodeBase64 ? (
        <img src={`data:image/png;base64,${pix.qrCodeBase64}`} alt={t('upgrade.pixQr')} className="size-52 rounded-xl border border-line bg-white p-2" />
      ) : (
        <div className="grid size-52 place-items-center rounded-xl border border-dashed border-line-strong text-ink-3">
          <QrCode size={64} strokeWidth={1.2} />
        </div>
      )}
      <p className="max-w-sm text-[13px] text-ink-2">{t('upgrade.pixScan')}</p>
      <div className="flex w-full max-w-md items-center gap-2">
        <input className="input code min-w-0 flex-1 text-[12px]" readOnly value={pix.qrCode} aria-label={t('upgrade.pixCode')} onFocus={(e) => e.target.select()} />
        <button
          className="btn btn-ghost btn-sm shrink-0"
          onClick={async () => {
            await navigator.clipboard?.writeText(pix.qrCode).catch(() => {});
            setCopied(true);
          }}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />} {t(copied ? 'upgrade.copied' : 'upgrade.copy')}
        </button>
      </div>
      <p className="flex items-center gap-2 text-[13px] text-ink-3"><LoaderCircle size={14} className="animate-spin" /> {t('upgrade.pixWaiting')}</p>
      {pix.ticketUrl && <a className="text-[13px] text-brand-ink underline" href={pix.ticketUrl} target="_blank" rel="noopener noreferrer">{t('upgrade.pixTicket')}</a>}
      {props.info.provider === 'fake' && (
        <button className="btn btn-ghost btn-sm" onClick={() => api.simulatePayment(props.result.paymentId).then((r) => r.status === 'approved' && approved.current())}>
          <Sparkles size={14} /> {t('upgrade.simulate')}
        </button>
      )}
    </div>
  );
}
