import type { Customer } from './Customer';
import type { CustomerStatus } from './CustomerStatus';

export interface CustomerFilter {
  sortBy?: 'name' | 'cpf' | 'phone' | 'address';
  sortDirection?: 'asc' | 'desc';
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
  findById(id: string, workspace?: string | null): Promise<Customer | null>;
  findByCpf(cpf: string, workspace?: string | null): Promise<Customer | null>;
  save(customer: Customer): Promise<void>;
  delete(id: string): Promise<void>;
  list(filter: CustomerFilter, workspace?: string | null): Promise<Page<Customer>>;
  countByStatus(workspace?: string | null): Promise<Record<CustomerStatus, number>>;
}

/** Normaliza nomes para busca: sem acento, minúsculo. */
export const foldName = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
