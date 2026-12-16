import { DomainError } from '../../Shared/Domain/DomainError';

export class Cep {
  private constructor(readonly value: string) {}

  static create(raw: string): Cep {
    const s = (raw ?? '').trim();
    if (!/^\d{5}-?\d{3}$/.test(s) || /^0{5}-?0{3}$/.test(s)) throw new DomainError('CEP inválido', 'address.cep');
    return new Cep(s.replace('-', ''));
  }

  get formatted(): string {
    return `${this.value.slice(0, 5)}-${this.value.slice(5)}`;
  }
}
