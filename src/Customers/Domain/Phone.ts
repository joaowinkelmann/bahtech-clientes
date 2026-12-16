import { DomainError } from '../../Shared/Domain/DomainError';

export class Phone {
  private constructor(readonly value: string) {}

  static create(raw: string): Phone {
    const d = (raw ?? '').replace(/\D/g, '');
    const ddd = Number(d.slice(0, 2));
    const validDdd = ddd >= 11 && ddd <= 99 && d[0] !== '0' && d[1] !== '0';
    const mobile = d.length === 11 && d[2] === '9';
    const landline = d.length === 10 && /[2-5]/.test(d[2] ?? '');
    if (!validDdd || !(mobile || landline)) throw new DomainError('Telefone inválido', 'phone');
    return new Phone(d);
  }

  get formatted(): string {
    return this.value.length === 11
      ? this.value.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3')
      : this.value.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
  }
}
