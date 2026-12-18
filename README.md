# Bahtech Clientes

Desafio técnico de cadastro de clientes em uma tela. A carteira permite cadastrar, editar, filtrar por nome ou CPF e inativar. A tabela se adapta ao celular e o ViaCEP preenche cidade e estado no cadastro.

[Demo](https://joaowinkelmann.com/bahtech/) · [OpenAPI](https://joaowinkelmann.com/bahtech/api/docs) · [OpenAPI em JSON](https://joaowinkelmann.com/bahtech/api/docs/json) · [Migrações SQL](db/migrations)

A entrega reúne o link do GitHub com acesso para o avaliador e um vídeo do fluxo com uma conta Admin da carteira. Use dados fictícios para mostrar o cadastro com CEP, os filtros, a edição e a inativação.

## Rodar localmente

Use Bun 1.4.5 e PostgreSQL. O comando abaixo inicia um banco local com Docker.

```sh
bun install --frozen-lockfile
docker run -d --name bahtech-dev-db -e POSTGRES_USER=bahtech -e POSTGRES_PASSWORD=bahtech \
  -e POSTGRES_DB=bahtech -p 127.0.0.1:55432:5432 postgres:18-alpine
cp .env.template .env
```

Em uma instalação nova, ajuste estes valores no `.env`.

```dotenv
NODE_ENV=development
APP_ENV=development
BASE_PATH=
PUBLIC_URL=http://localhost:8080
TRUST_PROXY=false
DATABASE_URL=postgresql://bahtech:bahtech@127.0.0.1:55432/bahtech
```

Gere `JWT_SECRET` com `openssl rand -base64 48` e configure `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD` (mín. 16 caracteres) e `DEMO_PASSWORD` (mín. 12 caracteres).

```sh
bun run db:seed
bun run build:web && bun run dev
```

Abra [localhost:8080](http://localhost:8080/) e entre com `admin.demo@bahtech.test` e a senha de demo. O console do superadmin fica em `/admin`. A documentação local fica em `/api/docs` e `/api/docs/json`.

## Testes

```sh
bun test tests
bun run typecheck
bun run i18n:check
bun run --cwd web test
```

`TEST_DATABASE_URL` habilita a integração com PostgreSQL. `TEST_FLAGD_PORT` habilita a integração com um flagd servindo `flags/flags.flagd.json`. O CI roda as duas.

## Além do desafio

O projeto inclui controle de acesso, auditoria, avaliações com carteira isolada, cobrança dos planos e conexão MCP por OAuth ou chave de API. Consulte a [visão de produto](PRODUCT.md) e as notas de [mensageria](docs/mensageria.md), [segurança](docs/seguranca.md) e [deploy](docs/github.md).

Trabalho futuro — convite por e-mail para moderadores e leitores do workspace. Hoje o admin só consegue criar essas contas pela API.
