#!/usr/bin/env sh
# UnivDash installer.
#
#   curl -fsSL https://raw.githubusercontent.com/yojun313/UnivDash/main/install.sh | sh
#
# What it does, in order:
#   1. checks git and tmux (tells you the one command to install them if missing; never uses sudo itself)
#   2. installs uv (the Python manager) into your home folder if you do not have it
#   3. downloads UnivDash into ~/UnivDash (or updates it if it is already there)
#   4. installs the Python dependencies into ~/UnivDash/.venv
#   5. asks for a login name, password, port and whether to update automatically, and writes ~/UnivDash/.env
#   6. on a first install, registers UnivDash with PM2 so it keeps running (restart after a crash) and adds it
#      to the PM2 ecosystem file (~/ecosystem.config.js: an existing file gets one more app, a missing one is
#      created). PM2 is installed first when it is missing, into your home folder (~/.local), and so is
#      Node.js when the machine has none (official build from nodejs.org, checksum verified). No sudo.
#   7. starts the dashboard in the background (with PM2, or in its own tmux session when PM2 could not be set up)
#
# Options (environment variables):
#   UNIVDASH_DIR=/some/path     install somewhere else
#   UNIVDASH_YES=1              ask nothing: user "admin", generated password, first free port from 8000
#   UNIVDASH_SITE_NAME="..."    name shown as the site's title instead of "UnivDash" (also asked during setup)
#   UNIVDASH_NO_START=1         install and configure only, do not start
#   UNIVDASH_PM2=0              do not install or use PM2 (run in a tmux session instead)
#   UNIVDASH_PM2=1              register with PM2 also when this is not a first install
#   UNIVDASH_AUTO_UPDATE=0      do not update automatically (default on a new install: on; also asked during setup)
set -eu

REPO="${UNIVDASH_REPO:-https://github.com/yojun313/UnivDash.git}"
DIR="${UNIVDASH_DIR:-$HOME/UnivDash}"

say() { printf '%s\n' "$*"; }
step() { printf '\n\033[1;34m==>\033[0m \033[1m%s\033[0m\n' "$*"; }
die() { printf '\033[1;31mError:\033[0m %s\n' "$*" >&2; exit 1; }

case "$(uname -s)" in
  Linux) ;;
  Darwin) say "Note: UnivDash is developed on Linux. macOS is not tested yet; continuing anyway." ;;
  *) die "UnivDash runs on Linux (on Windows, use WSL)." ;;
esac

step "Checking requirements"
missing=""
command -v git >/dev/null 2>&1 || missing="$missing git"
command -v tmux >/dev/null 2>&1 || missing="$missing tmux"
command -v curl >/dev/null 2>&1 || missing="$missing curl"
if [ -n "$missing" ]; then
  say "Missing:$missing"
  if command -v apt-get >/dev/null 2>&1; then say "Install with:  sudo apt-get install -y$missing"
  elif command -v dnf >/dev/null 2>&1; then say "Install with:  sudo dnf install -y$missing"
  elif command -v pacman >/dev/null 2>&1; then say "Install with:  sudo pacman -S$missing"
  elif command -v brew >/dev/null 2>&1; then say "Install with:  brew install$missing"
  fi
  die "Install the missing tools, then run this installer again."
fi
say "git, tmux and curl are installed."

export PATH="$HOME/.local/bin:$HOME/.cargo/bin:$PATH"
if ! command -v uv >/dev/null 2>&1; then
  step "Installing uv (Python manager) into your home folder"
  curl -LsSf https://astral.sh/uv/install.sh | sh
  command -v uv >/dev/null 2>&1 || die "uv was installed but is not on PATH. Open a new terminal and run this installer again."
fi

if [ -d "$DIR/.git" ]; then
  step "Updating UnivDash in $DIR"
  git -C "$DIR" pull --ff-only || say "Could not update automatically (local changes?). Continuing with the version on disk."
elif [ -e "$DIR" ]; then
  die "$DIR already exists and is not a UnivDash checkout. Set UNIVDASH_DIR to another folder."
else
  step "Downloading UnivDash into $DIR"
  git clone --depth 1 "$REPO" "$DIR"
fi

step "Installing Python dependencies (first run takes a minute)"
cd "$DIR"
uv sync
chmod +x univdash

step "Setting up your login"
first_install=1
[ -f .env ] && first_install=0
if [ -f .env ]; then
  say ".env already exists. Keeping your current settings."
elif [ "${UNIVDASH_YES:-0}" = "1" ]; then
  uv run --quiet python tools/setup.py --yes
else
  uv run --quiet python tools/setup.py
fi

if [ "${UNIVDASH_NO_START:-0}" = "1" ]; then
  say ""
  say "Installed. Start it with:  $DIR/univdash up"
  exit 0
fi

# On a first install UnivDash is registered with PM2 right away. PM2 (and Node.js) are installed into the
# home folder when missing. If that does not work out, it runs in its own tmux session instead.
with_pm2=0
case "${UNIVDASH_PM2:-auto}" in
  0) ;;
  1) step "Registering with PM2"
     if ./univdash pm2 --yes --install; then with_pm2=1; fi ;;
  *) if [ "$first_install" = "1" ]; then
       step "Registering with PM2"
       if ./univdash pm2 --yes --install; then with_pm2=1; fi
     fi ;;
esac

if [ "$with_pm2" = "1" ]; then
  say ""
  say "UnivDash is running under PM2: http://127.0.0.1:$(sed -n 's/^PORT=//p' .env | tail -1 | tr -d '[:space:]')"
  say "Open that address in your browser and log in."
  say "Manage it with pm2, or:  $DIR/univdash {status|logs|update|setup}"
  exit 0
fi

step "Starting UnivDash"
./univdash up
say ""
say "Open the address above in your browser and log in."
say "Manage it later with:  $DIR/univdash {status|logs|down|update|setup|pm2}"
