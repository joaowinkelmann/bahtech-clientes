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

- **Ciclo de vida:** clientes começam como pendentes, podem ser ativados e depois suspensos. O admin pode inativar clientes pendentes, ativos ou suspensos. Suspender e inativar exigem motivo. Cadastros inativos ficam disponíveis no filtro de inativos e são somente leitura.
- **RBAC** (`src/Identity/Domain/Role.ts`):

  | Papel | Pode |
  |---|---|
  | Leitor | listar e ver (CPF mascarado `***.982.247-**`, sem busca por CPF) |
  | Moderador | + cadastrar, editar, ativar, suspender |
  | Admin | + inativar, ver histórico, gerenciar moderadores/leitores |
  | Superadmin | + anonimizar (LGPD), gerenciar admins. **Existe só no `.env`**, não no banco |

- **Auditoria:** cada mudança grava antes/depois, campos alterados, motivo, canal (`web`/`api`/`mcp`) e IP. A tabela é **append-only por trigger** no Postgres. A anonimização apaga só os dados pessoais da trilha.
- **Segurança:** argon2id (`Bun.password`), JWT em cookie `HttpOnly; SameSite=Strict`, CSRF por origem, bloqueio por usuário após 5 falhas + limite por IP, mensagem de erro genérica (com hash fictício contra enumeração por tempo), papel relido a cada request (desativar vale na hora), CSP estrita, HSTS, `X-Frame-Options`, constraints no banco que repetem as regras do domínio.
- **MCP** (`src/Mcp`): `buscar_clientes`, `obter_cliente`, `resumo_clientes`, `consultar_cep`, `cadastrar_cliente`, `atualizar_cliente`, `alterar_status_cliente`, `historico_cliente`. As ferramentas aparecem **conforme o papel** do token e passam pelos mesmos casos de uso (RBAC + auditoria `via=mcp`).
- **Versão visível:** rodapé com `vX.Y.Z · commit · ambiente`. Avisa se o front está desatualizado em relação à API. Também em `GET /api/version` e no header `X-App-Version`.

## No ar

**https://joaowinkelmann.com/bahtech/** (minuano, atrás do nginx e da Cloudflare). Uma conta por plano:
`free.demo`, `pro.demo`, `enterprise.demo` (canal Canary), `trial.demo` (Free com 14 dias de Pro),
`moderador.demo` e `leitor.demo`, criadas por `bun run db:seed` com a senha `DEMO_PASSWORD`.

## Conectar IA (MCP com OAuth 2.1 e API keys)

Botão **Conectar IA**: escolha o cliente (Claude Code, Claude Desktop, Gemini CLI, Codex CLI, Cursor, VS Code)
e copie o comando pronto, por login ou por API key.

- **OAuth 2.1:** metadados RFC 8414 e RFC 9728, registro dinâmico de cliente (RFC 7591), PKCE S256 obrigatório,
  código de uso único (2 min), access token de 1 h e refresh de 30 dias com rotação; reuso de refresh revoga o acesso.
  O consentimento acontece na própria tela do app.
- **API keys:** escopo leitura ou leitura e escrita, validade, revogação na hora. Só o hash SHA-256 fica no banco
  e o token `bt_…` só vale em `/mcp`.
- As ferramentas do MCP aparecem conforme o papel do usuário **e** o escopo concedido.

## MFA do superadmin

Opcional, em Console → Segurança: TOTP (RFC 6238) com QR, 10 códigos de recuperação de uso único,
segredo cifrado com AES-256-GCM, anti-replay e bloqueio após 5 erros. Perdeu o celular e os códigos?
`SUPERADMIN_MFA_RESET=true` no `.env` desliga o MFA no próximo start.

## Login por link mágico (e-mail)

Na tela de login, "Entrar com link por e-mail" manda um link de uso único (15 min) para o e-mail que o
usuário cadastrou em Configurações da conta → Perfil. Só o hash SHA-256 do token fica no banco, o token
vai no fragmento da URL (`#magic=`, fora de logs e do Referer) e é trocado por sessão num POST, para
scanners de link de antivírus não gastarem o token. A resposta é a mesma com ou sem conta (sem
enumeração), há limite por e-mail e por IP, e quem tem MFA ainda passa pelo segundo fator.

O envio passa por uma fila transacional (`email_outbox`) com retry (1, 5, 30 e 120 min) e provedor
plugável (`MAIL_PROVIDER`). O estudo de provedores (Resend, Cloudflare Email Service, Postmark, SES)
está em [docs/mensageria.md](docs/mensageria.md).

## Avaliação gratuita e financeiro da plataforma

Com mensageria habilitada, o superadmin ativa a avaliação no Console → Cobrança. A tela de login oferece cadastro por e-mail com um link de uso único. Cada avaliação pública começa com uma carteira de clientes vazia. Quando expira, o administrador e sua equipe continuam consultando a carteira e o administrador pode contratar um plano.

O Console → Cobrança mostra admins ativos e os recebimentos aprovados dos planos Bahtech por mês e dia (UTC). Pagamentos simulados ficam fora dos valores.

## Segurança do front

Trusted Types obrigatório, CSP sem script inline, COOP/CORP, `no-store` na API e `Clear-Site-Data` no logout.
A análise de SSR (não compensa para um back-office logado) está em [docs/seguranca.md](docs/seguranca.md).

## Console do superadmin (DevOps)

O superadmin entra em `/admin/` com a credencial configurada no ambiente e passa pelo MFA quando habilitado. O painel reúne usuários ativos, configurações, faturamento e métricas com atualização a cada 5 s. O login principal continua voltado aos operadores, admins e avaliações gratuitas.

- **Container:** CPU % e memória lidos do **cgroup v2** do próprio container (os mesmos números do `docker stats`, respeitando os limites do compose). Fora de container, usa as métricas do processo.
- **Bancos:** o primário e cada réplica de `DATABASE_REPLICA_URLS`, com latência, conexões/máximo, tamanho, versão, atraso de replicação (`pg_last_xact_replay_timestamp`) e réplicas conectadas (`pg_stat_replication`, com o lag em bytes). Credenciais nunca saem da API.
- **HTTP:** requisições, 5xx, p50/p95 e rotas mais chamadas nos últimos 5 min.
- **`GET /metrics`:** formato Prometheus, protegido por `METRICS_TOKEN` (sem token responde 404).

## Feature flags (OpenFeature)

A avaliação usa o **[OpenFeature](https://openfeature.dev)** (padrão CNCF), então o fornecedor de flags é uma peça trocável e o código da aplicação não muda:

| `FLAG_PROVIDER` | Onde ficam as regras | Console |
|---|---|---|
| `database` (padrão) | Provider próprio (`DatabaseFlagProvider`): catálogo no código e overrides global/por usuário no Postgres | Editável, com auditoria (`flag.set` / `flag.cleared`) |
| `flagd` | **Flags como código** em `flags/flags.flagd.json` (versionado no git, com targeting por papel), servidas pelo [flagd](https://flagd.dev) (`docker compose --profile flagd up -d`) | Somente leitura |

Trocar por Unleash, LaunchDarkly, Flagsmith etc. é instanciar o provider OpenFeature correspondente em `src/container.ts`.

- Precedência no provider do banco: **override do usuário > override global > padrão do catálogo**. O superadmin sempre tem tudo ligado, para não se trancar para fora.
- Flags atuais: `customers.export_csv` (exportação CSV com proteção contra injeção de fórmula), `customers.history` e `mcp.access`. O bloqueio é aplicado **na API**, não só na tela.
- Testes de drift garantem que o catálogo, o `flags.flagd.json` e as traduções têm exatamente as mesmas flags. No CI, um flagd real (imagem fixada por digest) roda a suíte de integração.

## Planos (Free / Pro / Enterprise)

Cada conta tem um plano (`db/migrations/0003_plans.sql`). Os usuários que uma conta cria herdam o plano dela, e só o superadmin troca planos, pelo console, com auditoria (`user.plan_changed`).

O catálogo de flags declara o **plano mínimo** de cada funcionalidade:

| Flag | Plano |
|---|---|
| `customers.history` | todos |
| `ui.dark_mode` (tema escuro) | Pro+ |
| `customers.export_csv` | Pro+ |
| `mcp.access` | Enterprise |

Avaliação no provider do banco: **override do usuário** (cortesia ou trial, vale mesmo abaixo do plano) **> plano mínimo > override global** (serve de kill switch: desliga para todos, mas nunca dá Pro a quem é Free) **> padrão**. O plano também vai no contexto OpenFeature, então o `flags.flagd.json` aplica as mesmas regras com `$evaluators` (por exemplo, `proOrAbove`).

Na tela: o plano aparece ao lado do papel, e o botão de tema aparece com cadeado no Free (ao clicar, explica que o recurso é do Pro). O tema escuro só troca os tokens de cor (`html[data-theme='dark']`), então todos os componentes funcionam nele sem código extra.

## Releases em anéis: Canary → Padrão → Estável (dinâmico, sem deploy)

Toda feature nova nasce no anel **Canary** e avança para **Padrão** e depois **Estável**. Cada conta escolhe um canal com o mesmo vocabulário. Tudo é editável no console (aba **Releases**) e vale na hora:

| Canal da conta | Recebe a feature quando ela está em… |
|---|---|
| **Canary** | Canary, Padrão ou Estável: recebe tudo primeiro |
| **Padrão** | Padrão ou Estável. Se ela ainda estiver em Canary, recebe conforme o % de rollout |
| **Estável** | só Estável. Se ela estiver em Padrão, recebe conforme o %. É o "o cliente X não gostou, volta para o estável" |

O % de rollout libera a feature para parte do **anel seguinte**. O sorteio é estável por conta (hash FNV-1a de conta + flag), então subir o % nunca tira quem já estava. "Voltar para…" desfaz uma promoção. O canal vale para a conta inteira (o admin e os usuários que ele criou).

Precedência completa: override do usuário > plano mínimo > kill switch global > anel/canal/rollout > global ligado > padrão. No flagd, o mesmo vem do contexto (`channel`, `account`) com `$evaluators.canaryChannel` e `fractional`.

**Instantâneo de verdade:**

- As flags são avaliadas no servidor a cada requisição, e o JWT carrega só o id do usuário. Por isso a mudança vale na hora para a API e o MCP.
- As telas abertas recebem um evento por **SSE** (`GET /api/events`) e reavaliam a sessão sem novo login. No teste com duas sessões abertas, a tela do cliente mudou em cerca de 0,6 s.
- Com várias réplicas da API, a réplica que recebeu a mudança avisa as outras via **Postgres `LISTEN/NOTIFY`**. Com flagd, o evento `ConfigurationChanged` do OpenFeature faz o mesmo papel.

Toda mudança fica no audit log: `flag.rollout_changed` e `user.channel_changed`. A feature de exemplo em canary é `ui.compact_table`, uma tabela mais densa.

## Cobrança: checkout transparente Mercado Pago e free trial

O admin da conta faz upgrade na própria tela (botão **Fazer upgrade**, ou clicando no tema escuro bloqueado), pagando com **Pix** (QR Code + copia e cola, com acompanhamento automático) ou **cartão** pelo [Card Payment Brick](https://www.mercadopago.com.br/developers/en/docs/checkout-api-orders/payment-integration/websites/cards). Os dados do cartão ficam em iframes do Mercado Pago, o backend só recebe o token (fora do escopo PCI).

Integração pela [Orders API](https://www.mercadopago.com.br/developers/en/docs/checkout-api-orders/integration-model) (`POST /v1/orders`), a recomendada para integrações novas:

- **O valor vem do servidor**, das configurações do superadmin; o navegador só escolhe o plano.
- **Idempotência:** `X-Idempotency-Key` = id do pagamento local.
- **O plano só sobe com confirmação.** O webhook `POST /api/webhooks/mercadopago` valida o `x-signature` (HMAC-SHA256 do manifest `id:…;request-id:…;ts:…;`, comparação em tempo constante, janela de 15 min contra replay) e, mesmo assim, **reconsulta o pedido na API** antes de aplicar. Notificação repetida não aplica duas vezes.
- O upgrade vale para a conta e para todos os usuários criados por ela, nunca rebaixa, e fica no audit log (`billing.upgraded`).
- **CSP** liberada só para o SDK e os iframes do Mercado Pago.

**Free trial** (console → aba Cobrança): liga o trial automático para contas novas (dias e plano), edita os preços, concede trial manual a uma conta e lista os pagamentos. Durante o trial o plano efetivo é o do trial; quando vence, volta ao contratado sem nenhum job (calculado no login).

| `PAYMENTS_PROVIDER` | Uso |
|---|---|
| `mercadopago` | produção/sandbox: `MP_ACCESS_TOKEN`, `MP_PUBLIC_KEY`, `MP_WEBHOOK_SECRET` |
| `fake` | dev e demo: nada é cobrado, Pix com botão "simular pagamento". **Bloqueado em produção.** |
| `disabled` | padrão em produção sem credenciais |

Para usar o sandbox: crie uma aplicação em *Suas integrações*, copie as credenciais de teste para o `.env`, cadastre a URL `https://<domínio>/api/webhooks/mercadopago` com o evento **Order** e copie a assinatura secreta para `MP_WEBHOOK_SECRET`.

## i18n

- 10 idiomas em `web/src/i18n/`: pt-BR, en, es, fr, de, it, nl, pl, ja e zh-CN. `t('chave', vars)` tipado (`MessageKey` derivado do pt-BR) e seletor com o nome nativo de cada idioma.
- Só o pt-BR vai no bundle principal; os outros viram chunks carregados antes da primeira pintura, escolhidos por `navigator.languages`.
- `bun run i18n:check` (roda no CI) falha com: chave faltando ou sobrando entre idiomas, `{placeholders}` divergentes, tradução vazia, `t('x')` sem chave, chave sem uso e **texto literal visível em JSX** (texto entre tags e atributos `placeholder`/`title`/`aria-label`/`alt`/`label`). Escape consciente: `i18n-ignore` na linha.

## Arquitetura (DDD)

```
src/
  Customers/   Domain (Customer, Cpf, Phone, Cep, Uf, CustomerStatus, CustomerRepository)
               Application (CustomerService, CepLookup)  Infrastructure (Drizzle, InMemory, ViaCep)  Interfaces (rotas)
  Identity/    Domain (Role/permissões, User)  Application (AuthService, UserService)  Infrastructure  Interfaces
  Audit/       Domain (AuditEntry, porta AuditLog)  Infrastructure (Drizzle, InMemory)
  Flags/       Domain (catálogo, precedência)  Application (FlagService)  Infrastructure
  System/      Application (SystemService, RequestMetrics)  Infrastructure (CgroupProbe, PostgresProbe)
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

A [documentação interativa da API](https://joaowinkelmann.com/bahtech/api/docs) é gerada pelo Elysia a partir das rotas. A [especificação OpenAPI em JSON](https://joaowinkelmann.com/bahtech/api/docs/json) pode ser importada em clientes HTTP. Localmente, use `/api/docs` e `/api/docs/json`, precedidos pelo `BASE_PATH` se houver proxy com prefixo.

MCP no Claude Code:

```bash
claude mcp add --transport http bahtech http://localhost:8080/mcp --header "Authorization: Bearer <token>"
# token: POST /api/auth/login {"username","password","issueToken":true}
# superadmin: inclua "portal":"platform" no corpo
```

## Deploy e CI/CD

`.github/workflows/ci-cd.yml`:

1. **security:** gitleaks (segredos no histórico), `bun audit`, Trivy fs (vulns, segredos, misconfig).
2. **test:** typecheck, `i18n:check`, testes com Postgres descartável, cobertura mínima de 80%, build.
3. **release** (só na `main`): semver calculado dos commits convencionais, build da imagem, Trivy na imagem, SBOM CycloneDX, tag e GitHub Release.
4. **deploy** (runner self-hosted com rótulo `bahtech`, environment `production` com aprovação): rsync para `~/projects/bahtech-app` + `.scripts/run.sh`. Como ligar: [docs/github.md](docs/github.md).

O `run.sh` recusa `.env` com segredos vazios ou de exemplo, faz backup da imagem anterior, builda com N-1 CPUs, sobe e só considera saudável quando `/api/version` responde **a versão nova**. Se não, faz rollback.

Imagem: multi-stage, roda como `bun` (não-root), sem código-fonte nem `node_modules` (~180 MB). No compose: `read_only`, `cap_drop: ALL`, `no-new-privileges`, banco em rede interna sem porta publicada, app só em loopback.
