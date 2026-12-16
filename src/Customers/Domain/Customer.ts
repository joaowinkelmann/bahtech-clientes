import { collect, DomainError } from '../../Shared/Domain/DomainError';
import { Cep } from './Cep';
import { Cpf } from './Cpf';
import { CustomerStatus, STATUS_LABEL, TRANSITIONS, type StatusAction } from './CustomerStatus';
import { Phone } from './Phone';
import { Uf } from './Uf';

export interface AddressInput {
  cep: string;
  city: string;
  state: string;
  street: string;
  district: string;
  number: string;
  complement?: string | null;
}

export interface CustomerInput {
  name: string;
  cpf: string;
  phone: string;
  address: AddressInput;
}

export interface Address {
  cep: Cep;
  city: string;
  state: Uf;
  street: string;
  district: string;
  number: string;
  complement: string | null;
}

/** Forma plana usada para persistência e auditoria. */
export interface CustomerProps {
  id: string;
  name: string;
  cpf: string;
  phone: string;
  cep: string;
  city: string;
  state: string;
  street: string;
  district: string;
  number: string;
  complement: string | null;
  status: CustomerStatus;
  statusReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

function required(value: string | null | undefined, field: string, label: string, min = 1, max = 160): string {
  const v = clean(value);
  if (v.length < min) throw new DomainError(`${label} é obrigatório`, field);
  if (v.length > max) throw new DomainError(`${label} deve ter no máximo ${max} caracteres`, field);
  return v;
}

function parse(input: CustomerInput) {
  const a = input.address ?? ({} as AddressInput);
  return collect({
    name: () => required(input.name, 'name', 'Nome', 2, 120),
    cpf: () => Cpf.create(input.cpf),
    phone: () => Phone.create(input.phone),
    cep: () => Cep.create(a.cep),
    city: () => required(a.city, 'address.city', 'Cidade', 1, 80),
    state: () => Uf.create(a.state),
    street: () => required(a.street, 'address.street', 'Endereço', 1, 160),
    district: () => required(a.district, 'address.district', 'Bairro', 1, 80),
    number: () => required(a.number, 'address.number', 'Número', 1, 10),
    complement: () => clean(a.complement).slice(0, 80) || null,
  });
}

export class Customer {
  private constructor(
    readonly id: string,
    private _name: string,
    private _cpf: Cpf,
    private _phone: Phone,
    private _address: Address,
    private _status: CustomerStatus,
    private _statusReason: string | null,
    readonly createdAt: Date,
    private _updatedAt: Date,
  ) {}

  static register(input: CustomerInput, ctx: { id: string; now: Date }): Customer {
    const p = parse(input);
    const { name, cpf, phone, ...addr } = p;
    return new Customer(ctx.id, name, cpf, phone, addr, CustomerStatus.Pending, null, ctx.now, ctx.now);
  }

  static restore(p: CustomerProps): Customer {
    return new Customer(
      p.id,
      p.name,
      Cpf.create(p.cpf),
      Phone.create(p.phone),
      {
        cep: Cep.create(p.cep),
        city: p.city,
        state: Uf.create(p.state),
        street: p.street,
        district: p.district,
        number: p.number,
        complement: p.complement,
      },
      p.status,
      p.statusReason,
      p.createdAt,
      p.updatedAt,
    );
  }

  get name() { return this._name; }
  get cpf() { return this._cpf; }
  get phone() { return this._phone; }
  get address() { return this._address; }
  get status() { return this._status; }
  get statusReason() { return this._statusReason; }
  get updatedAt() { return this._updatedAt; }
  get isInactive() { return this._status === CustomerStatus.Inactive; }

  get fullAddress(): string {
    const a = this._address;
    const line = `${a.street}, ${a.number}${a.complement ? ` - ${a.complement}` : ''}`;
    return `${line}, ${a.district}, ${a.city}/${a.state.value}, ${a.cep.formatted}`;
  }

  update(input: CustomerInput, now: Date): void {
    if (this.isInactive) throw new DomainError('Cliente inativo não pode ser editado; reative antes', 'status');
    const { name, cpf, phone, ...addr } = parse(input);
    this._name = name;
    this._cpf = cpf;
    this._phone = phone;
    this._address = addr;
    this._updatedAt = now;
  }

  activate(now: Date) { this.transition('activate', null, now); }
  suspend(reason: string, now: Date) { this.transition('suspend', reason, now); }
  inactivate(reason: string, now: Date) { this.transition('inactivate', reason, now); }
  reactivate(now: Date) { this.transition('reactivate', null, now); }

  apply(action: StatusAction, reason: string | null, now: Date) { this.transition(action, reason, now); }

  private transition(action: StatusAction, reason: string | null, now: Date) {
    const rule = TRANSITIONS[action];
    if (!rule.from.includes(this._status)) {
      throw new DomainError(
        `Transição inválida: cliente ${STATUS_LABEL[this._status].toLowerCase()} não pode ir para ${STATUS_LABEL[rule.to].toLowerCase()}`,
        'status',
      );
    }
    const r = clean(reason);
    if (rule.needsReason && r.length < 3) throw new DomainError('Informe o motivo', 'reason');
    this._status = rule.to;
    this._statusReason = rule.needsReason ? r.slice(0, 280) : null;
    this._updatedAt = now;
  }

  toSnapshot(): CustomerProps {
    const a = this._address;
    return {
      id: this.id,
      name: this._name,
      cpf: this._cpf.value,
      phone: this._phone.value,
      cep: a.cep.value,
      city: a.city,
      state: a.state.value,
      street: a.street,
      district: a.district,
      number: a.number,
      complement: a.complement,
      status: this._status,
      statusReason: this._statusReason,
      createdAt: this.createdAt,
      updatedAt: this._updatedAt,
    };
  }
}
