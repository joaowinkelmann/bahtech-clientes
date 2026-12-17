# Publicar no GitHub e ligar o deploy automático

Tudo abaixo já está preparado na minuano; nada foi enviado ao GitHub ainda.

## O que já está pronto

- **Chave SSH só deste repositório:** `~/.ssh/bahtech_github` (ed25519), com o atalho `github-bahtech`
  em `~/.ssh/config` e a chave do github.com conferida em `known_hosts`
  (`SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU`).
- **Remote:** `origin = github-bahtech:joaowinkelmann/bahtech.git`.
- **Workflow:** `.github/workflows/ci-cd.yml` faz auditoria, testes, release semver e o deploy no runner
  com o rótulo `bahtech`, sincronizando para `~/projects/bahtech-app` (o `.env` do servidor nunca é tocado).
- **Script do runner:** `.scripts/setup-runner.sh`.

## Passo a passo (uma vez)

1. Crie o repositório vazio `joaowinkelmann/bahtech` (privado ou público).
2. **Deploy key:** Settings → Deploy keys → Add deploy key, cole o conteúdo de
   `~/.ssh/bahtech_github.pub` e marque **Allow write access** (é ela que permite o push a partir da minuano).
3. **Environment:** Settings → Environments → New environment `production`. Opcional: *Required reviewers*
   com você mesmo, para aprovar cada deploy.
4. **Runner:** Settings → Actions → Runners → New self-hosted runner, copie só o token e rode na minuano:
   `bash .scripts/setup-runner.sh <TOKEN>` (instala em `~/projects/bahtech-runner` como serviço systemd).
5. Primeiro push: `git push -u origin main`.

## Secrets

Nenhum secret do GitHub é obrigatório: o build roda com o `GITHUB_TOKEN` automático e o deploy usa o `.env`
que já está em `~/projects/bahtech-app/.env` (chmod 600). Se um dia o deploy sair da minuano, os valores
a cadastrar como secrets do environment `production` são os mesmos do `.env.template`
(`JWT_SECRET`, `MFA_ENCRYPTION_KEY`, `SUPERADMIN_PASSWORD`, `POSTGRES_PASSWORD`, `MP_*`, `METRICS_TOKEN`).
