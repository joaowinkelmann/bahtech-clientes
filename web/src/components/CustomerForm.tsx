import { Cpf } from '../../../src/Customers/Domain/Cpf';
import { LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError, UFS, type Customer, type FieldIssue } from '../lib/api';
import { digits, maskCep, maskCpf, maskPhone } from '../lib/masks';
import { useT, type MessageKey } from '../i18n';
import { Dialog, Field } from './ui';

const empty = { name: '', cpf: '', phone: '', email: '', cep: '', city: '', state: '', street: '', district: '', number: '', complement: '' };
type Form = typeof empty;

function fromCustomer(c: Customer): Form {
  return {
    name: c.name,
    cpf: c.cpf,
    phone: c.phone,
    email: c.email ?? '',
    cep: c.address.cep,
    city: c.address.city,
    state: c.address.state,
    street: c.address.street,
    district: c.address.district,
    number: c.address.number,
    complement: c.address.complement ?? '',
  };
}

/** Validação rápida no cliente; a regra de verdade é a do domínio no servidor. */
function localErrors(f: Form): Record<string, MessageKey> {
  const e: Record<string, MessageKey> = {};
  if (f.name.trim().length < 2) e.name = 'form.err.name';
  if (!Cpf.isValid(f.cpf)) e.cpf = 'form.err.cpf';
  if (![10, 11].includes(digits(f.phone).length)) e.phone = 'form.err.phone';
  if (digits(f.cep).length !== 8) e['address.cep'] = 'form.err.cep';
  if (!f.city.trim()) e['address.city'] = 'form.err.city';
  if (!f.state) e['address.state'] = 'form.err.state';
  if (!f.street.trim()) e['address.street'] = 'form.err.street';
  if (!f.district.trim()) e['address.district'] = 'form.err.district';
  if (!f.number.trim()) e['address.number'] = 'form.err.number';
  return e;
}

export function CustomerForm(props: { open: boolean; editing: Customer | null; onClose: () => void; onSaved: (c: Customer, created: boolean) => void }) {
  const { t } = useT();
  const [f, setF] = useState<Form>(empty);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [cepState, setCepState] = useState<'idle' | 'loading' | 'found' | 'missing'>('idle');
  const [formError, setFormError] = useState('');
  const numberRef = useRef<HTMLInputElement>(null);
  const lastCep = useRef('');

  useEffect(() => {
    if (!props.open) return;
    setF(props.editing ? fromCustomer(props.editing) : empty);
    setErrors({});
    setFormError('');
    setCepState('idle');
    lastCep.current = props.editing ? digits(props.editing.address.cep) : '';
  }, [props.open, props.editing]);

  const set = (k: keyof Form) => (v: string) => {
    setF((s) => ({ ...s, [k]: v }));
    const key = ['name', 'cpf', 'phone', 'email'].includes(k) ? k : `address.${k}`;
    if (errors[key]) setErrors(({ [key]: _, ...rest }) => rest);
  };

  // Diferencial: CEP completo -> busca cidade/UF/logradouro/bairro e leva o foco ao número.
  useEffect(() => {
    const cep = digits(f.cep);
    if (cep.length !== 8 || cep === lastCep.current) return;
    lastCep.current = cep;
    let alive = true;
    setCepState('loading');
    api
      .cep(cep)
      .then((r) => {
        if (!alive) return;
        setF((s) => ({ ...s, city: r.city, state: r.state, street: r.street || s.street, district: r.district || s.district }));
        setErrors(({ 'address.city': _a, 'address.state': _b, 'address.street': _c, 'address.district': _d, ...rest }) => rest);
        setCepState('found');
        numberRef.current?.focus();
      })
      .catch(() => alive && setCepState('missing'));
    return () => {
      alive = false;
    };
  }, [f.cep]);

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    const local = Object.fromEntries(Object.entries(localErrors(f)).map(([k, v]) => [k, t(v)]));
    setErrors(local);
    if (Object.keys(local).length) return;
    setSaving(true);
    setFormError('');
    const body = {
      name: f.name,
      cpf: f.cpf,
      phone: f.phone,
      email: f.email.trim() || null,
      address: { cep: f.cep, city: f.city, state: f.state, street: f.street, district: f.district, number: f.number, complement: f.complement || null },
    };
    try {
      const saved = props.editing ? await api.update(props.editing.id, body) : await api.create(body);
      props.onSaved(saved, !props.editing);
    } catch (err) {
      if (err instanceof ApiError && err.details.length) {
        setErrors(Object.fromEntries(err.details.map((d: FieldIssue) => [d.field, d.message])));
      } else setFormError(err instanceof Error ? err.message : t('form.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  const input = (k: keyof Form, key: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}, mask?: (s: string) => string) => (
    <input
      className="input"
      value={f[k]}
      onChange={(e) => set(k)(mask ? mask(e.target.value) : e.target.value)}
      aria-invalid={!!errors[key]}
      {...extra}
    />
  );

  const cepHint =
    cepState === 'loading' ? (
      <span className="inline-flex items-center gap-1.5"><LoaderCircle size={13} className="animate-spin" /> {t('form.cepLoading')}</span>
    ) : cepState === 'found' ? (
      t('form.cepFound')
    ) : cepState === 'missing' ? (
      t('form.cepMissing')
    ) : (
      t('form.cepIdle')
    );

  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      wide
      title={props.editing ? t('form.editTitle') : t('form.newTitle')}
      description={props.editing ? props.editing.name : t('form.newHint')}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={props.onClose}>{t('common.cancel')}</button>
          <button type="submit" form="customer-form" className="btn btn-primary" disabled={saving}>
            {saving && <LoaderCircle size={15} className="animate-spin" />} {t('common.save')}
          </button>
        </>
      }
    >
      <form id="customer-form" onSubmit={submit} noValidate className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-6">
        <Field label={t('form.name')} error={errors.name} className="sm:col-span-6">
          {input('name', 'name', { autoComplete: 'off', maxLength: 120, autoFocus: true })}
        </Field>
        <Field label={t('form.cpf')} error={errors.cpf} className="sm:col-span-3">
          {input('cpf', 'cpf', {
            inputMode: 'numeric',
            placeholder: '000.000.000-00',
            className: 'input num',
            onBlur: (event) => {
              const value = event.currentTarget.value;
              if (value && !Cpf.isValid(value)) {
                setErrors((current) => ({ ...current, cpf: t('form.err.cpf') }));
              }
            },
          }, maskCpf)}
        </Field>
        <Field label={t('form.phone')} error={errors.phone} className="sm:col-span-3">
          {input('phone', 'phone', { inputMode: 'tel', placeholder: '(51) 90000-0000', className: 'input num' }, maskPhone)}
        </Field>
        <Field label={t('login.email')} error={errors.email} className="sm:col-span-6">
          {input('email', 'email', { type: 'email', autoComplete: 'email', maxLength: 254 })}
        </Field>

        <div className="mt-1 border-t border-line pt-4 sm:col-span-6">
          <p className="text-[13px] font-semibold">{t('form.address')}</p>
        </div>
        <Field label={t('form.cep')} error={errors['address.cep']} hint={cepHint} className="sm:col-span-6">
          <div className="sm:max-w-[180px]">
            {input('cep', 'address.cep', { inputMode: 'numeric', placeholder: '00000-000', className: 'input num' }, maskCep)}
          </div>
        </Field>
        <Field label={t('form.city')} error={errors['address.city']} className="sm:col-span-4">
          {input('city', 'address.city', { maxLength: 80 })}
        </Field>
        <Field label={t('form.state')} error={errors['address.state']} className="sm:col-span-2">
          <select className="input" value={f.state} onChange={(e) => set('state')(e.target.value)} aria-invalid={!!errors['address.state']}>
            <option value="">{t('form.statePlaceholder')}</option>
            {UFS.map((uf) => <option key={uf}>{uf}</option>)}
          </select>
        </Field>
        <Field label={t('form.street')} error={errors['address.street']} className="sm:col-span-4">
          {input('street', 'address.street', { maxLength: 160, placeholder: t('form.streetPlaceholder') })}
        </Field>
        <Field label={t('form.number')} error={errors['address.number']} className="sm:col-span-2">
          <input
            ref={numberRef}
            className="input num"
            value={f.number}
            maxLength={10}
            onChange={(e) => set('number')(e.target.value)}
            aria-invalid={!!errors['address.number']}
          />
        </Field>
        <Field label={t('form.district')} error={errors['address.district']} className="sm:col-span-3">
          {input('district', 'address.district', { maxLength: 80 })}
        </Field>
        <Field label={t('form.complement')} optional className="sm:col-span-3">
          {input('complement', 'address.complement', { maxLength: 80, placeholder: t('form.complementPlaceholder') })}
        </Field>
        {formError && <p className="text-[13px] text-danger sm:col-span-6" role="alert">{formError}</p>}
      </form>
    </Dialog>
  );
}
