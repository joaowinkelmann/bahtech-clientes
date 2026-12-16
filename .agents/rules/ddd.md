# DDD
- Bounded contexts: Customers, Identity, Audit. Shared só para o que é transversal.
- Camadas: Domain (entidades, VOs, portas) ← Application (casos de uso) ← Infrastructure (adaptadores) / Interfaces (HTTP, MCP).
- Entidades se validam sozinhas e acumulam erros por campo (`DomainError.details`).
- Transições de status só pela entidade (`Customer.apply`), definidas em `TRANSITIONS`.
- Composition root único: `src/container.ts`.
