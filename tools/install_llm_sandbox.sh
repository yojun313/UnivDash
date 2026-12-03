#!/usr/bin/env bash
# Prepares Docker for the OpenAI-compatible API (its requests run only inside an isolated container).
# The AI page runs this for you (Set up automatically); it can also be run by hand:
#   sudo bash tools/install_llm_sandbox.sh <user that runs the dashboard>
#
# What it does, each step only when needed:
#   1. installs Docker from the system's package manager (the official get.docker.com script if there is none)
#   2. starts the Docker service and enables it at boot
#   3. lets that user talk to Docker (docker group, and an ACL on the socket so it works without logging in again)
#
# Note: a user who may use Docker can become root on this machine. That is how Docker works.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Please run with sudo: sudo bash $0 <user>" >&2
  exit 1
fi

OWNER="${1:-${SUDO_USER:-}}"
if ! [[ "$OWNER" =~ ^[a-z_][a-z0-9_-]*$ ]] || ! id "$OWNER" >/dev/null 2>&1; then
  echo "Give the user that runs the dashboard: sudo bash $0 <user>" >&2
  exit 1
fi

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export DEBIAN_FRONTEND=noninteractive
have() { command -v "$1" >/dev/null 2>&1; }

install_packages() {
  if have apt-get; then
    apt-get update -q
    apt-get install -y -q docker.io acl
  elif have dnf; then
    dnf install -y docker acl || dnf install -y moby-engine acl
  elif have yum; then
    yum install -y docker acl
  elif have zypper; then
    zypper --non-interactive install docker acl
  elif have pacman; then
    pacman -Sy --noconfirm --needed docker acl
  elif have apk; then
    apk add docker acl
  else
    return 1
  fi
}

if have docker; then
  echo "[1/3] Docker is already installed: $(docker --version 2>/dev/null || true)"
else
  echo "[1/3] Installing Docker…"
  install_packages || true
  if ! have docker; then
    echo "The package manager could not install Docker. Trying Docker's official install script…"
    have curl || { echo "curl is needed to download Docker's install script." >&2; exit 1; }
    script="$(mktemp)"
    trap 'rm -f "$script"' EXIT
    curl -fsSL --proto '=https' --tlsv1.2 https://get.docker.com -o "$script"
    sh "$script"
  fi
  have docker || { echo "Docker could not be installed." >&2; exit 1; }
  echo "Installed: $(docker --version)"
fi

echo "[2/3] Starting the Docker service…"
if have systemctl && [ -d /run/systemd/system ]; then
  systemctl enable --now docker.socket >/dev/null 2>&1 || true
  systemctl enable --now docker
elif have rc-service; then
  rc-update add docker default >/dev/null 2>&1 || true
  rc-service docker start || true
elif have service; then
  service docker start || true
fi
SOCKET=/var/run/docker.sock
for _ in $(seq 1 30); do
  [ -S "$SOCKET" ] && docker version --format '{{.Server.Version}}' >/dev/null 2>&1 && break
  sleep 1
done
docker version --format 'Docker service is running ({{.Server.Version}}).' || {
  echo "The Docker service did not start." >&2
  exit 1
}

echo "[3/3] Letting '$OWNER' use Docker…"
getent group docker >/dev/null 2>&1 || groupadd docker
usermod -aG docker "$OWNER"
# The running dashboard keeps the groups it started with, so the socket also gets an ACL for this user now.
if have setfacl || { install_packages >/dev/null 2>&1; have setfacl; }; then
  setfacl -m "u:$OWNER:rw" "$SOCKET" && echo "Access granted (docker group + socket ACL)."
else
  echo "Added to the docker group. NEEDS_RELOGIN: restart the dashboard's process manager (or log in again) for it to take effect."
fi
echo "Done."
