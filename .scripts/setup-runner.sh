#!/usr/bin/env bash
# Instala um runner self-hosted só deste repositório na minuano, com o rótulo "bahtech".
# Uso: bash .scripts/setup-runner.sh <TOKEN>
#   O token sai de GitHub → Settings → Actions → Runners → New self-hosted runner (vale 1 hora).
set -euo pipefail
TOKEN="${1:?passe o token de registro do runner}"
REPO_URL="${REPO_URL:-https://github.com/joaowinkelmann/bahtech}"
DIR="${RUNNER_DIR:-$HOME/projects/bahtech-runner}"
VERSION="${RUNNER_VERSION:-$(curl -fsS https://api.github.com/repos/actions/runner/releases/latest | grep -oP '"tag_name": "v\K[^"]+')}"
case "$(uname -m)" in aarch64|arm64) ARCH=arm64 ;; x86_64) ARCH=x64 ;; *) echo "arquitetura não suportada"; exit 1 ;; esac

mkdir -p "$DIR" && cd "$DIR"
if [ ! -x ./config.sh ]; then
  curl -fsSL -o runner.tgz "https://github.com/actions/runner/releases/download/v${VERSION}/actions-runner-linux-${ARCH}-${VERSION}.tar.gz"
  tar xzf runner.tgz && rm runner.tgz
fi
./config.sh --unattended --url "$REPO_URL" --token "$TOKEN" --name "bahtech-minuano" --labels bahtech --work _work --replace
sudo ./svc.sh install "$USER"
sudo ./svc.sh start
echo "Runner instalado: $(sudo ./svc.sh status | grep -m1 Active)"
