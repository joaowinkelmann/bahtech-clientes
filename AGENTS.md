# Guia para agentes

- Regras: `.agents/rules/tdd.md` e `.agents/rules/ddd.md`.
- Toda regra de negócio nasce como teste em `tests/unit` antes do código. Commits `test(...) (red)` → `feat(...)`.
- Domínio (`*/Domain`) não importa nada de `Infrastructure`, `Interfaces`, Elysia ou Drizzle.
- Novo caso de uso: autorização com `authorize(actor, perm)` + registro em `AuditLog`. Expor na API **e** no MCP se fizer sentido.
- Mudou schema? Nova migração SQL em `db/migrations` (nunca editar uma já aplicada) + `Schema.ts`.
- Nunca commitar `.env`. Superadmin só no `.env`.
