#!/usr/bin/env bash
# Deploy com backup da imagem anterior, healthcheck por versão e rollback automático.
# Mesmo padrão dos outros projetos na minuano (wiicode/portfolio).
set -Eeuo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_FILE="$APP_DIR/run-deployment.log"
IMAGE=bahtech-clientes
HEALTH_URL="http://127.0.0.1:${HOST_PORT:-8096}/api/version"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG_FILE"; }
die() { log "ERRO: $*"; exit 1; }

cd "$APP_DIR"
command -v docker >/dev/null || die "docker ausente"
[ -f .env ] || die ".env ausente (copie .env.template e preencha)"
chmod 600 .env

# Guarda de segurança: não sobe com segredos vazios ou de exemplo.
for k in JWT_SECRET SUPERADMIN_PASSWORD POSTGRES_PASSWORD; do
  v="$(grep -E "^$k=" .env | cut -d= -f2- || true)"
  [ -n "$v" ] && [ "$v" != "troque-esta-senha" ] || die "$k vazio ou com valor de exemplo no .env"
done

export APP_VERSION="${APP_VERSION:-$(python3 -c 'import json;print(json.load(open("package.json"))["version"])')}"
export GIT_SHA="${GIT_SHA:-$(git rev-parse HEAD 2>/dev/null || echo local)}"
export BUILD_TIME="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
log "Deploy $IMAGE $APP_VERSION ($GIT_SHA)"

PREV="$(docker inspect --format '{{.Config.Image}}' bahtech 2>/dev/null || true)"
[ -n "$PREV" ] && docker tag "$PREV" "$IMAGE:rollback" && log "Backup: $PREV -> $IMAGE:rollback"

# Build limitado a N-1 CPUs para não derrubar os outros serviços da máquina.
CPUS=$(( $(nproc) > 1 ? $(nproc) - 1 : 1 ))
DOCKER_BUILDKIT=1 docker build --cpu-quota $((CPUS * 100000)) \
  --build-arg APP_VERSION --build-arg GIT_SHA --build-arg BUILD_TIME \
  -t "$IMAGE:$APP_VERSION" -t "$IMAGE:latest" . || die "build falhou"

rollback() {
  log "!!! FALHA: rollback para a versão anterior"
  docker compose logs --no-color --tail=100 bahtech | tee -a "$LOG_FILE" || true
  if docker image inspect "$IMAGE:rollback" >/dev/null 2>&1; then
    APP_VERSION=rollback docker compose up -d --no-build bahtech && log "Rollback concluído"
  fi
  exit 1
}

docker compose up -d --no-build --remove-orphans || rollback

# Healthcheck: a API precisa responder com a versão que acabou de subir.
for i in $(seq 1 30); do
  got="$(curl -fsS "$HEALTH_URL" 2>/dev/null | python3 -c 'import sys,json;print(json.load(sys.stdin)["version"])' 2>/dev/null || true)"
  [ "$got" = "$APP_VERSION" ] && { log "Saudável: versão $got no ar"; break; }
  sleep 2
  [ "$i" = 30 ] && rollback
done

docker image prune -f >/dev/null || true
log "Deploy concluído: $APP_VERSION"
