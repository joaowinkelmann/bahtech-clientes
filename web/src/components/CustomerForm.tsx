import { LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError, UFS, type Customer, type FieldIssue } from '../lib/api';
import { digits, maskCep, maskCpf, maskPhone } from '../lib/masks';
import { Dialog, Field } from './ui';

const empty = { name: '', cpf: '', phone: '', cep: '', city: '', state: '', street: '', district: '', number: '', complement: '' };
type Form = typeof empty;

function fromCustomer(c: Customer): Form {
  return {
    name: c.name,
    cpf: c.cpf,
    phone: c.phone,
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
function localErrors(f: Form): Record<string, string> {
  const e: Record<string, string> = {};
  if (f.name.trim().length < 2) e.name = 'Informe o nome do cliente';
  if (digits(f.cpf).length !== 11) e.cpf = 'CPF deve ter 11 dígitos';
  if (![10, 11].includes(digits(f.phone).length)) e.phone = 'Telefone com DDD';
  if (digits(f.cep).length !== 8) e['address.cep'] = 'CEP deve ter 8 dígitos';
  if (!f.city.trim()) e['address.city'] = 'Informe a cidade';
  if (!f.state) e['address.state'] = 'Selecione o estado';
  if (!f.street.trim()) e['address.street'] = 'Informe o endereço';
  if (!f.district.trim()) e['address.district'] = 'Informe o bairro';
  if (!f.number.trim()) e['address.number'] = 'Informe o número';
  return e;
}

export function CustomerForm(props: { open: boolean; editing: Customer | null; onClose: () => void; onSaved: (c: Customer, created: boolean) => void }) {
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
    const key = ['name', 'cpf', 'phone'].includes(k) ? k : `address.${k}`;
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
    const local = localErrors(f);
    setErrors(local);
    if (Object.keys(local).length) return;
    setSaving(true);
    setFormError('');
    const body = {
      name: f.name,
      cpf: f.cpf,
      phone: f.phone,
      address: { cep: f.cep, city: f.city, state: f.state, street: f.street, district: f.district, number: f.number, complement: f.complement || null },
    };
    try {
      const saved = props.editing ? await api.update(props.editing.id, body) : await api.create(body);
      props.onSaved(saved, !props.editing);
    } catch (err) {
      if (err instanceof ApiError && err.details.length) {
        setErrors(Object.fromEntries(err.details.map((d: FieldIssue) => [d.field, d.message])));
      } else setFormError(err instanceof Error ? err.message : 'Não foi possível salvar');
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
      <span className="inline-flex items-center gap-1.5"><LoaderCircle size={13} className="animate-spin" /> Buscando endereço…</span>
    ) : cepState === 'found' ? (
      'Endereço preenchido pelo CEP. Confira e complete.'
    ) : cepState === 'missing' ? (
      'CEP não encontrado. Preencha o endereço manualmente.'
    ) : (
      'Cidade, estado e endereço são preenchidos automaticamente.'
    );

  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      wide
      title={props.editing ? 'Editar cliente' : 'Novo cliente'}
      description={props.editing ? props.editing.name : 'O cliente entra como Pendente até ser ativado.'}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={props.onClose}>Cancelar</button>
          <button type="submit" form="customer-form" className="btn btn-primary" disabled={saving}>
            {saving && <LoaderCircle size={15} className="animate-spin" />} Salvar
          </button>
        </>
      }
    >
      <form id="customer-form" onSubmit={submit} noValidate className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-6">
        <Field label="Nome do cliente" error={errors.name} className="sm:col-span-6">
          {input('name', 'name', { autoComplete: 'off', maxLength: 120, autoFocus: true })}
        </Field>
        <Field label="CPF" error={errors.cpf} className="sm:col-span-3">
          {input('cpf', 'cpf', { inputMode: 'numeric', placeholder: '000.000.000-00', className: 'input num' }, maskCpf)}
        </Field>
        <Field label="Telefone" error={errors.phone} className="sm:col-span-3">
          {input('phone', 'phone', { inputMode: 'tel', placeholder: '(51) 90000-0000', className: 'input num' }, maskPhone)}
        </Field>

        <div className="mt-1 border-t border-line pt-4 sm:col-span-6">
          <p className="text-[13px] font-semibold">Endereço</p>
        </div>
        <Field label="CEP" error={errors['address.cep']} hint={cepHint} className="sm:col-span-6">
          <div className="sm:max-w-[180px]">
            {input('cep', 'address.cep', { inputMode: 'numeric', placeholder: '00000-000', className: 'input num' }, maskCep)}
          </div>
        </Field>
        <Field label="Cidade" error={errors['address.city']} className="sm:col-span-4">
          {input('city', 'address.city', { maxLength: 80 })}
        </Field>
        <Field label="Estado" error={errors['address.state']} className="sm:col-span-2">
          <select className="input" value={f.state} onChange={(e) => set('state')(e.target.value)} aria-invalid={!!errors['address.state']}>
            <option value="">UF</option>
            {UFS.map((uf) => <option key={uf}>{uf}</option>)}
          </select>
        </Field>
        <Field label="Endereço" error={errors['address.street']} className="sm:col-span-4">
          {input('street', 'address.street', { maxLength: 160, placeholder: 'Rua, avenida…' })}
        </Field>
        <Field label="Número" error={errors['address.number']} className="sm:col-span-2">
          <input
            ref={numberRef}
            className="input num"
            value={f.number}
            maxLength={10}
            onChange={(e) => set('number')(e.target.value)}
            aria-invalid={!!errors['address.number']}
          />
        </Field>
        <Field label="Bairro" error={errors['address.district']} className="sm:col-span-3">
          {input('district', 'address.district', { maxLength: 80 })}
        </Field>
        <Field label="Complemento" optional className="sm:col-span-3">
          {input('complement', 'address.complement', { maxLength: 80, placeholder: 'Apto, sala, bloco' })}
        </Field>
        {formError && <p className="text-[13px] text-danger sm:col-span-6" role="alert">{formError}</p>}
      </form>
    </Dialog>
  );
}
