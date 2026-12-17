import { buildContainer } from '../../container';
import { Role } from '../../Identity/Domain/Role';
import { loadConfig } from './Config';
import { migrate } from './Migrate';

/** Gera CPF válido a partir de 9 dígitos (para dados de demonstração). */
export function cpfFrom(base9: string) {
  const d = base9.split('').map(Number);
  for (const len of [9, 10]) {
    const sum = d.slice(0, len).reduce((s, n, i) => s + n * (len + 1 - i), 0);
    const r = (sum * 10) % 11;
    d.push(r === 10 ? 0 : r);
  }
  return d.join('');
}

const DEMO = [
  ['Ana Paula Ferreira', '51991234567', '90010150', 'Porto Alegre', 'RS', 'Rua dos Andradas', 'Centro Histórico', '1234', 'Sala 502'],
  ['Bruno Henrique Costa', '51984561230', '90570020', 'Porto Alegre', 'RS', 'Rua Padre Chagas', 'Moinhos de Vento', '300', null],
  ['Camila Rocha Lima', '5133224455', '93510000', 'Novo Hamburgo', 'RS', 'Avenida Pedro Adams Filho', 'Centro', '5000', 'Loja 2'],
  ['Diego Martins Souza', '48999887766', '88010400', 'Florianópolis', 'SC', 'Rua Felipe Schmidt', 'Centro', '58', null],
  ['Eduarda Winck', '51993332211', '95020472', 'Caxias do Sul', 'RS', 'Rua Sinimbu', 'Centro', '1890', 'Apto 81'],
  ['Felipe Araújo', '11987654321', '01310100', 'São Paulo', 'SP', 'Avenida Paulista', 'Bela Vista', '1578', null],
  ['Gabriela Nunes', '41996543210', '80020310', 'Curitiba', 'PR', 'Rua XV de Novembro', 'Centro', '700', null],
  ['Henrique Bastos', '51981112233', '96010000', 'Pelotas', 'RS', 'Rua XV de Novembro', 'Centro', '412', null],
] as const;

if (import.meta.main) {
  const config = loadConfig();
  if (config.persistence === 'postgres') await migrate(config.databaseUrl);
  const c = await buildContainer(config);
  const root = { id: 'superadmin', name: 'seed', role: Role.SuperAdmin };
  const existing = await c.customers.list(root, { includeInactive: true, pageSize: 1 });
  if (existing.total > 0) {
    console.log('seed: já existem clientes, nada a fazer');
  } else {
    const ids: string[] = [];
    for (const [i, [name, phone, cep, city, state, street, district, number, complement]] of DEMO.entries()) {
      const v = await c.customers.register(
        root,
        { name, cpf: cpfFrom(String(123456780 + i * 7919).slice(0, 9)), phone, address: { cep, city, state, street, district, number, complement } },
        { via: 'system' },
      );
      ids.push(v.id);
    }
    for (const id of ids.slice(0, 5)) await c.customers.changeStatus(root, id, 'activate', null, { via: 'system' });
    await c.customers.changeStatus(root, ids[3], 'suspend', 'Pagamento em atraso há 60 dias', { via: 'system' });
    await c.customers.changeStatus(root, ids[4], 'inactivate', 'Encerrou o contrato', { via: 'system' });
    console.log(`seed: ${ids.length} clientes de demonstração`);
  }
  // Uma conta (admin) por plano, para ver as diferenças na tela. Moderador e leitor pertencem à conta Enterprise.
  const password = process.env.DEMO_PASSWORD ?? 'demo-senha-123';
  const list = async () => c.users.list(root);
  const accounts = [
    ['admin.demo', 'Admin Demo', 'FREE'],
    ['free.demo', 'Conta Free', 'FREE'],
    ['pro.demo', 'Conta Pro', 'PRO'],
    ['enterprise.demo', 'Conta Enterprise', 'ENTERPRISE'],
    ['trial.demo', 'Conta em Trial', 'FREE'],
  ] as const;
  for (const [username, name, plan] of accounts) {
    await c.users.create(root, { username, name, role: Role.Admin, password, plan }).catch(() => {});
  }
  const byName = (u: string) => list().then((all) => all.find((x) => x.username === u));
  const trial = await byName('trial.demo');
  if (trial && !trial.trialPlan) await c.billing.grantTrial(root, trial.id, 'PRO', 14);
  const ent = await byName('enterprise.demo');
  if (ent) {
    if (ent.releaseChannel === 'default') await c.users.setChannel(root, ent.id, 'canary');
    const owner = { id: ent.id, name: ent.name, role: Role.Admin };
    for (const [username, name, role] of [['moderador.demo', 'Moderador Demo', Role.Moderator], ['leitor.demo', 'Leitor Demo', Role.Viewer]] as const) {
      await c.users.create(owner, { username, name, role, password }).catch(() => {});
    }
  }
  // E-mail de demonstração para o link mágico (domínio .test: com MAIL_PROVIDER=log o link aparece no log do container).
  for (const u of await list()) {
    if (!u.username.endsWith('.demo') || (await c.users.emailOf(u.id))) continue;
    await c.users.setOwnEmail({ id: u.id, name: u.name, role: u.role }, `${u.username}@bahtech.test`).catch(() => {});
  }
  console.log('seed: contas free.demo, pro.demo, enterprise.demo (canal canary), trial.demo (Pro por 14 dias), moderador.demo e leitor.demo');
  await c.close();
}
