import { Customer, type CustomerProps } from '../Domain/Customer';
import { foldName, type CustomerFilter, type CustomerRepository, type Page } from '../Domain/CustomerRepository';
import { CustomerStatus } from '../Domain/CustomerStatus';

export class InMemoryCustomerRepository implements CustomerRepository {
  private rows = new Map<string, CustomerProps>();

  async findById(id: string, workspace?: string | null) {
    const r = this.rows.get(id);
    return r && (workspace === undefined || r.workspace === workspace) ? Customer.restore(r) : null;
  }

  async findByCpf(cpf: string, workspace?: string | null) {
    for (const r of this.rows.values()) if (r.cpf === cpf && (workspace === undefined || r.workspace === workspace)) return Customer.restore(r);
    return null;
  }

  async save(c: Customer) {
    this.rows.set(c.id, c.toSnapshot());
  }

  async delete(id: string) {
    this.rows.delete(id);
  }

  async list(f: CustomerFilter, workspace?: string | null): Promise<Page<Customer>> {
    const page = Math.max(1, f.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, f.pageSize ?? 20));
    const name = f.name ? foldName(f.name) : '';
    const key = f.sortBy === 'address' ? 'street' : f.sortBy ?? 'name';
    const direction = f.sortDirection === 'desc' ? -1 : 1;
    const all = [...this.rows.values()]
      .filter((r) => workspace === undefined || r.workspace === workspace)
      .filter((r) => !name || foldName(r.name).includes(name))
      .filter((r) => !f.cpf || r.cpf.includes(f.cpf))
      .filter((r) => (f.status ? r.status === f.status : f.includeInactive || r.status !== CustomerStatus.Inactive))
      .sort((a, b) => direction * foldName(a[key]).localeCompare(foldName(b[key]), 'pt-BR') || a.id.localeCompare(b.id));
    return {
      items: all.slice((page - 1) * pageSize, page * pageSize).map((r) => Customer.restore(r)),
      total: all.length,
      page,
      pageSize,
    };
  }

  async countByStatus(workspace?: string | null) {
    const out = Object.fromEntries(Object.values(CustomerStatus).map((s) => [s, 0])) as Record<CustomerStatus, number>;
    for (const r of this.rows.values()) if (workspace === undefined || r.workspace === workspace) out[r.status]++;
    return out;
  }
}
