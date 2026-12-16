import { DomainError } from '../../Shared/Domain/DomainError';

export class Cpf {
  private constructor(readonly value: string) {}

  static create(raw: string): Cpf {
    const digits = (raw ?? '').replace(/\D/g, '');
    if (digits.length !== 11 || /[^\d.\-\s]/.test(raw) || !Cpf.isValid(digits)) {
      throw new DomainError('CPF inválido', 'cpf');
    }
    return new Cpf(digits);
  }

  static isValid(d: string): boolean {
    if (/^(\d)\1{10}$/.test(d)) return false;
    const check = (len: number) => {
      let sum = 0;
      for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
      const r = (sum * 10) % 11;
      return r === 10 ? 0 : r;
    };
    return check(9) === Number(d[9]) && check(10) === Number(d[10]);
  }

  get formatted(): string {
    return this.value.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  }

  /** Mostra só os dígitos do meio (padrão LGPD para perfis de leitura). */
  get masked(): string {
    return `***.${this.value.slice(3, 6)}.${this.value.slice(6, 9)}-**`;
  }
}
