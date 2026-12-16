import { and, asc, count, eq, ne, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../../Shared/Infrastructure/Database';
import { customers } from '../../Shared/Infrastructure/Schema';
import { Customer } from '../Domain/Customer';
import { foldName, type CustomerFilter, type CustomerRepository, type Page } from '../Domain/CustomerRepository';
import { CustomerStatus } from '../Domain/CustomerStatus';

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

export class DrizzleCustomerRepository implements CustomerRepository {
  constructor(private readonly db: Db) {}

  private restore = (r: typeof customers.$inferSelect) => Customer.restore({ ...r, status: r.status as CustomerStatus });

  async findById(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const [r] = await this.db.select().from(customers).where(eq(customers.id, id));
    return r ? this.restore(r) : null;
  }

  async findByCpf(cpf: string) {
    const [r] = await this.db.select().from(customers).where(eq(customers.cpf, cpf));
    return r ? this.restore(r) : null;
  }

  async save(c: Customer) {
    const s = c.toSnapshot();
    await this.db.insert(customers).values(s).onConflictDoUpdate({ target: customers.id, set: { ...s, id: undefined } });
  }

  async delete(id: string) {
    await this.db.delete(customers).where(eq(customers.id, id));
  }

  async list(f: CustomerFilter): Promise<Page<Customer>> {
    const page = Math.max(1, f.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, f.pageSize ?? 20));
    const where: SQL[] = [];
    if (f.name) where.push(sql`lower(f_unaccent(${customers.name})) LIKE ${`%${escapeLike(foldName(f.name))}%`}`);
    if (f.cpf) where.push(sql`${customers.cpf} LIKE ${`%${escapeLike(f.cpf)}%`}`);
    if (f.status) where.push(eq(customers.status, f.status));
    else if (!f.includeInactive) where.push(ne(customers.status, CustomerStatus.Inactive));
    const cond = where.length ? and(...where) : undefined;
    const [rows, [{ total }]] = await Promise.all([
      this.db.select().from(customers).where(cond).orderBy(asc(customers.name)).limit(pageSize).offset((page - 1) * pageSize),
      this.db.select({ total: count() }).from(customers).where(cond),
    ]);
    return { items: rows.map(this.restore), total, page, pageSize };
  }

  async countByStatus() {
    const out = Object.fromEntries(Object.values(CustomerStatus).map((s) => [s, 0])) as Record<CustomerStatus, number>;
    const rows = await this.db.select({ status: customers.status, n: count() }).from(customers).groupBy(customers.status);
    for (const r of rows) out[r.status as CustomerStatus] = r.n;
    return out;
  }
}
