import type { Customer } from './Customer';
import type { CustomerStatus } from './CustomerStatus';

export interface CustomerFilter {
  name?: string;
  /** Dígitos do CPF (parcial ou completo). */
  cpf?: string;
  status?: CustomerStatus;
  includeInactive?: boolean;
  page?: number;
  pageSize?: number;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** Porta do repositório (implementações: Drizzle/Postgres e memória para testes). */
export interface CustomerRepository {
  findById(id: string): Promise<Customer | null>;
  findByCpf(cpf: string): Promise<Customer | null>;
  save(customer: Customer): Promise<void>;
  delete(id: string): Promise<void>;
  list(filter: CustomerFilter): Promise<Page<Customer>>;
  countByStatus(): Promise<Record<CustomerStatus, number>>;
}

/** Normaliza nomes para busca: sem acento, minúsculo. */
export const foldName = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
