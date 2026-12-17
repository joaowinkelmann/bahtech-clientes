# Segurança do front-end e a questão do SSR

## Recomendação: não usar SSR neste app

O Bahtech Clientes é um back-office: toda tela útil fica atrás de login, então SEO e o primeiro conteúdo
para robôs não pesam. O que o SSR traria de verdade:

| Ponto | SPA atual (Vite + API same-origin) | Com SSR (ex.: React Router/Next) |
|---|---|---|
| Sessão | Cookie `httpOnly` + `SameSite=Strict`, o JS nunca vê o token | Igual; não melhora |
| XSS | React escapa tudo, Trusted Types bloqueia sinks de HTML | Superfície nova: HTML montado no servidor com dados do cliente, risco de injeção na hidratação |
| CSP | Estrita, sem `unsafe-inline` em script | Exige nonce por requisição para o estado serializado |
| Infra | Arquivos estáticos + API | Servidor de render, mais memória, cache por usuário |
| Primeira pintura | Bundle pequeno, cache `immutable` em `assets/` | Um pouco melhor só no primeiro acesso |

O padrão que o SSR costuma vender como "seguro" é o **BFF** (o navegador não guarda token, o servidor guarda).
Este app já é um BFF: a API mora na mesma origem, a sessão é cookie `httpOnly`, e token Bearer só existe para
clientes fora do navegador (MCP/CLI). Por isso o ganho de segurança do SSR aqui seria zero, e o custo, real.

Reavaliar se surgir uma área pública indexável (página de planos, status). Nesse caso, gerar essas páginas como
HTML estático no build (pré-render), sem servidor de render.

## O que está em vigor

**Cabeçalhos** (`src/app.ts`, testados em `tests/api/security.spec.ts`)

- CSP: `default-src 'self'`, script só da própria origem e do SDK do Mercado Pago, `object-src 'none'`,
  `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, `upgrade-insecure-requests` em produção.
- **Trusted Types obrigatório** (`require-trusted-types-for 'script'; trusted-types 'none'`): nenhum
  `innerHTML`, `eval` de string ou `script.src` dinâmico passa. Verificado com Playwright no app inteiro
  (lista, Conectar IA, OAuth, console do superadmin, upgrade). Com `PAYMENTS_PROVIDER=mercadopago` vira
  Report-Only, porque o SDK do Brick injeta HTML.
- Relatórios de violação em `POST /api/csp-report` (resumo no log, corpo limitado a 8 KiB).
- `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`
  (`cross-origin` só nas rotas públicas de OAuth/MCP), `Origin-Agent-Cluster: ?1`.
- `Cache-Control: no-store` em toda resposta `/api` (dados de cliente não ficam em cache) e
  `Clear-Site-Data: "cache"` no logout.
- `index.html` com `no-transform`: a Cloudflare deixa de injetar o beacon e o script de detecção de bots,
  que a CSP bloquearia e que poluíam o console.

**Sessão e API**

- Cookie `httpOnly`, `SameSite=Strict`, `Secure` em produção, com `path` igual ao `BASE_PATH`.
- Checagem de origem (CSRF) em toda mutação por cookie.
- MFA TOTP opcional para o superadmin, com bloqueio após 5 erros e códigos de recuperação de uso único.
- Tokens de IA (`bt_…`) só valem em `/mcp`, com escopo e validade, e são guardados só como hash.

## Próximos passos possíveis

- Prefixo `__Host-` no cookie: exige `Path=/`, então só se o app sair do subcaminho `/bahtech/`.
- Remover `'unsafe-inline'` de `style-src`: hoje só o Brick do Mercado Pago precisa dele.
- `Reporting-Endpoints` + `report-to` quando o Firefox suportar (hoje `report-uri` cobre todos).
