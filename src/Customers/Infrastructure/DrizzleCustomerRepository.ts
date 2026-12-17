import { and, asc, count, desc, eq, isNull, ne, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../../Shared/Infrastructure/Database';
import { customers } from '../../Shared/Infrastructure/Schema';
import { Customer } from '../Domain/Customer';
import { foldName, type CustomerFilter, type CustomerRepository, type Page } from '../Domain/CustomerRepository';
import { CustomerStatus } from '../Domain/CustomerStatus';

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);
const scope = (workspace?: string | null) => workspace === undefined ? undefined
  : workspace === null ? isNull(customers.workspace) : eq(customers.workspace, workspace);

export class DrizzleCustomerRepository implements CustomerRepository {
  constructor(private readonly db: Db) {}

  private restore = (r: typeof customers.$inferSelect) => Customer.restore({ ...r, status: r.status as CustomerStatus });

  async findById(id: string, workspace?: string | null) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const [r] = await this.db.select().from(customers).where(and(eq(customers.id, id), scope(workspace)));
    return r ? this.restore(r) : null;
  }

  async findByCpf(cpf: string, workspace?: string | null) {
    const [r] = await this.db.select().from(customers).where(and(eq(customers.cpf, cpf), scope(workspace)));
    return r ? this.restore(r) : null;
  }

  async save(c: Customer) {
    const s = c.toSnapshot();
    await this.db.insert(customers).values(s).onConflictDoUpdate({ target: customers.id, set: { ...s, id: undefined } });
  }

  async delete(id: string) {
    await this.db.delete(customers).where(eq(customers.id, id));
  }

  async list(f: CustomerFilter, workspace?: string | null): Promise<Page<Customer>> {
    const page = Math.max(1, f.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, f.pageSize ?? 20));
    const column = { name: customers.name, cpf: customers.cpf, phone: customers.phone, address: customers.street }[f.sortBy ?? 'name'];
    const order = f.sortDirection === 'desc' ? desc : asc;
    const where: SQL[] = [];
    if (f.name) where.push(sql`lower(f_unaccent(${customers.name})) LIKE ${`%${escapeLike(foldName(f.name))}%`}`);
    if (f.cpf) where.push(sql`${customers.cpf} LIKE ${`%${escapeLike(f.cpf)}%`}`);
    if (f.status) where.push(eq(customers.status, f.status));
    else if (!f.includeInactive) where.push(ne(customers.status, CustomerStatus.Inactive));
    const cond = and(scope(workspace), ...where);
    const [rows, [{ total }]] = await Promise.all([
      this.db.select().from(customers).where(cond).orderBy(order(sql`lower(unaccent(${column}))`), asc(customers.id)).limit(pageSize).offset((page - 1) * pageSize),
      this.db.select({ total: count() }).from(customers).where(cond),
    ]);
    return { items: rows.map(this.restore), total, page, pageSize };
  }

  async countByStatus(workspace?: string | null) {
    const out = Object.fromEntries(Object.values(CustomerStatus).map((s) => [s, 0])) as Record<CustomerStatus, number>;
    const rows = await this.db.select({ status: customers.status, n: count() }).from(customers).where(scope(workspace)).groupBy(customers.status);
    for (const r of rows) out[r.status as CustomerStatus] = r.n;
    return out;
  }
}
