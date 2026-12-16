# TDD
1. Escreva o spec primeiro (`bun test` deve falhar pelo motivo certo).
2. Implemente o mínimo para passar; refatore com a suíte verde.
3. Value objects e máquina de estados: casos válidos, inválidos e de borda (`it.each`).
4. Casos de uso: testados com repositórios em memória; o contrato do repositório roda também no Postgres (`TEST_DATABASE_URL`).
5. API/MCP: `app.handle(Request)` sem subir servidor.
6. Cobertura mínima de 80% (o CI bloqueia).
