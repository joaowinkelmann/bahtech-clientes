# Bahtech · Back-office de Clientes

Desafio técnico Bahtech: CRUD de clientes em tela única, ampliado para um back-office com ciclo de vida do cliente, RBAC, trilha de auditoria, API REST documentada e servidor MCP.

## Requisitos do desafio → onde estão

| Requisito | Implementação |
|---|---|
| Botão **Novo cliente** com modal (campos obrigatórios + complemento opcional, Salvar/Cancelar) | `web/src/components/CustomerForm.tsx` (`<dialog>` nativo) |
| **Filtros** por nome e CPF | Busca sem acento/caixa (`pg_trgm` + `unaccent`), CPF parcial |
| **Tabela** com Nome, CPF, Telefone, Endereço completo e botões **Editar** / **Inativar** | `web/src/App.tsx` |
| Diferencial: **responsivo** | Tabela vira lista de cards no mobile; PWA instalável |
| Diferencial: **CEP preenche cidade e estado** | ViaCEP via backend (cache + validação), preenche também logradouro/bairro e foca o número |
| **Scripts de criação das tabelas** | `db/migrations/0001_init.sql` |

## Além do básico

- **Ciclo de vida:** `Pendente → Ativo ⇄ Suspenso → Inativo → (reativar) Ativo`. Suspender e inativar exigem motivo. Inativo não é editável. Nada é apagado, exceto via anonimização LGPD.
- **RBAC** (`src/Identity/Domain/Role.ts`):

  | Papel | Pode |
  |---|---|
  | Leitor | listar e ver (CPF mascarado `***.982.247-**`, sem busca por CPF) |
  | Moderador | + cadastrar, editar, ativar, suspender |
  | Admin | + inativar, reativar, ver histórico, gerenciar moderadores/leitores |
  | Superadmin | + anonimizar (LGPD), gerenciar admins. **Existe só no `.env`**, não no banco |

- **Auditoria:** cada mudança grava antes/depois, campos alterados, motivo, canal (`web`/`api`/`mcp`) e IP. A tabela é **append-only por trigger** no Postgres. A anonimização apaga só os dados pessoais da trilha.
- **Segurança:** argon2id (`Bun.password`), JWT em cookie `HttpOnly; SameSite=Strict`, CSRF por origem, bloqueio por usuário após 5 falhas + limite por IP, mensagem de erro genérica (com hash fictício contra enumeração por tempo), papel relido a cada request (desativar vale na hora), CSP estrita, HSTS, `X-Frame-Options`, constraints no banco que repetem as regras do domínio.
- **MCP** (`src/Mcp`): `buscar_clientes`, `obter_cliente`, `resumo_clientes`, `consultar_cep`, `cadastrar_cliente`, `atualizar_cliente`, `alterar_status_cliente`, `historico_cliente`. As ferramentas aparecem **conforme o papel** do token e passam pelos mesmos casos de uso (RBAC + auditoria `via=mcp`).
- **Versão visível:** rodapé com `vX.Y.Z · commit · ambiente`. Avisa se o front está desatualizado em relação à API. Também em `GET /api/version` e no header `X-App-Version`.

## Arquitetura (DDD)

```
src/
  Customers/   Domain (Customer, Cpf, Phone, Cep, Uf, CustomerStatus, CustomerRepository)
               Application (CustomerService, CepLookup)  Infrastructure (Drizzle, InMemory, ViaCep)  Interfaces (rotas)
  Identity/    Domain (Role/permissões, User)  Application (AuthService, UserService)  Infrastructure  Interfaces
  Audit/       Domain (AuditEntry, porta AuditLog)  Infrastructure (Drizzle, InMemory)
  Mcp/         Interfaces (Streamable HTTP em /mcp e stdio)
  Shared/      DomainError, Authorize, Config, Schema, Migrate, Seed
  container.ts composition root: portas → adaptadores
web/           React + Vite + Tailwind 4 (tela única)
db/migrations/ SQL versionado
```

O domínio não conhece Elysia, Drizzle nem HTTP. Os repositórios têm duas implementações, verificadas pela **mesma suíte de contrato** (`tests/integration`).

## TDD

O histórico de commits mostra o ciclo: `test(...) (red)` → `feat(...)` (green).

```bash
bun test tests                                   # unitários + API + MCP (memória)
TEST_DATABASE_URL=postgresql://... bun test tests # + contrato e trigger no Postgres
bun test tests --coverage
```

## Rodando localmente

```bash
bun install
docker run -d --name bahtech-dev-db -e POSTGRES_USER=bahtech -e POSTGRES_PASSWORD=bahtech \
  -e POSTGRES_DB=bahtech -p 127.0.0.1:55432:5432 postgres:18-alpine
cp .env.template .env   # ajuste DATABASE_URL, JWT_SECRET, SUPERADMIN_PASSWORD (16+)
bun run db:seed         # migra + 8 clientes + admin.demo / moderador.demo / leitor.demo
bun run build:web && bun run dev
```

Sem banco: `PERSISTENCE=memory bun run dev`.

API: `/api/docs` (OpenAPI). MCP no Claude Code:

```bash
claude mcp add --transport http bahtech http://localhost:8080/mcp --header "Authorization: Bearer <token>"
# token: POST /api/auth/login {"username","password","issueToken":true}
```

## Deploy e CI/CD

`.github/workflows/ci-cd.yml`:

1. **security:** gitleaks (segredos no histórico), `bun audit`, Trivy fs (vulns, segredos, misconfig).
2. **test:** typecheck, testes com Postgres descartável, cobertura mínima de 80%, build.
3. **release** (só na `main`): semver calculado dos commits convencionais, build da imagem, Trivy na imagem, SBOM CycloneDX, tag e GitHub Release.
4. **deploy** (runner self-hosted, environment `production` com aprovação): rsync + `.scripts/run.sh`.

O `run.sh` recusa `.env` com segredos vazios ou de exemplo, faz backup da imagem anterior, builda com N-1 CPUs, sobe e só considera saudável quando `/api/version` responde **a versão nova**. Se não, faz rollback.

Imagem: multi-stage, roda como `bun` (não-root), sem código-fonte nem `node_modules` (~180 MB). No compose: `read_only`, `cap_drop: ALL`, `no-new-privileges`, banco em rede interna sem porta publicada, app só em loopback.
