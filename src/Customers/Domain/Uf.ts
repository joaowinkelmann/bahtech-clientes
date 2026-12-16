import { DomainError } from '../../Shared/Domain/DomainError';

export const UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const;
export type UfCode = (typeof UFS)[number];

export class Uf {
  private constructor(readonly value: UfCode) {}

  static create(raw: string): Uf {
    const v = (raw ?? '').trim().toUpperCase();
    if (!(UFS as readonly string[]).includes(v)) throw new DomainError('Estado inválido', 'address.state');
    return new Uf(v as UfCode);
  }
}
