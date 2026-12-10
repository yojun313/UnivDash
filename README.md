<h1 align="center">UnivDash</h1>

<p align="center">
  <b>Run Claude Code, Codex and Gemini from any browser: desktop, tablet or phone.</b><br>
  A self-hosted web dashboard for the coding agents in your tmux sessions.
</p>

<p align="center">
  <a href="https://www.yojun.dev/UnivDash/">Website</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#features">Features</a> ·
  <a href="#configuration">Configuration</a> ·
  <a href="#security">Security</a>
</p>

<p align="center">
  <img src="./docs/assets/screens/desktop-workspace.png" alt="UnivDash workspace: window list with agent states, the full conversation with tool calls and diffs" width="94%">
</p>

UnivDash turns the tmux sessions on your server into a dashboard you open in a browser. Every window shows up in one list with the agent running in it and its state: **working**, **waiting for your answer**, or **idle**. Open one to read the whole conversation, answer a permission prompt with one tap, or send the next prompt with photos and files attached.

It is one web app for every screen. On a desktop it is a full workspace: tabs, split views, pop-out windows, a file tree beside the chat, drag and drop, and keyboard shortcuts you can remap. On a tablet or phone the same pages become a touch layout with a tab bar, bottom sheets and a key bar, and it installs to the home screen with push notifications. Your layout and settings follow you across devices.

Around that it puts the things you otherwise open five tools for: remaining usage limits, several accounts per agent, a Git client, server and process monitoring, a file explorer, read-only sharing, and an OpenAI-compatible API in front of your subscriptions.

It is one FastAPI process with no database and no external CDN. English and Korean interface.

## Quick start

```bash
curl -fsSL https://raw.githubusercontent.com/yojun313/UnivDash/main/install.sh | sh
```

The installer needs `git`, `tmux` and `curl`, and never uses sudo. It:

1. installs [uv](https://docs.astral.sh/uv/) into your home folder if it is missing,
2. downloads UnivDash into `~/UnivDash` and installs its dependencies,
3. asks for a login name, a password (typed twice to confirm, or press Enter to generate one), a port and whether to update automatically,
4. on a first install, registers UnivDash with [PM2](https://pm2.keymetrics.io/) so it keeps running, and adds it to `~/ecosystem.config.js` (an existing file keeps its apps and gets one more; a missing one is created). When PM2 is missing it is installed into your home folder (`~/.local`), and so is Node.js when the machine has none (the official build from nodejs.org, checked against its published SHA-256). Set `UNIVDASH_PM2=0` to skip PM2 and use a tmux session instead.
5. starts the dashboard in the background (under PM2, or in its own tmux session when PM2 could not be set up) and prints its address.

Then manage it with the launcher:

```bash
~/UnivDash/univdash status    # is it running, and where
~/UnivDash/univdash logs      # watch the output
~/UnivDash/univdash down      # stop
~/UnivDash/univdash up        # start in the background (under PM2 when it is installed; `up --tmux` for a tmux session)
~/UnivDash/univdash update    # pull the latest version now (and restart it when PM2 runs it)
~/UnivDash/univdash setup     # change the login or port
~/UnivDash/univdash pm2       # run it under PM2 and add it to the ecosystem file (asks first; --install adds PM2 when missing)
```

### Automatic updates

With automatic updates on (asked during setup, default on for a new install; change it in **Settings › Update** or with `UNIVDASH_AUTO_UPDATE`), UnivDash checks the repository it was installed from every hour (10 minutes to 7 days), and when there is a new version it installs any changed dependencies (`uv sync` from the new lock file), fast-forwards the code and restarts itself in place. Running agents are not affected; the page reconnects after a few seconds.

It only ever fast-forwards the checked-out branch from its upstream. A checkout with uncommitted changes, local commits or a detached HEAD is left alone and the reason is shown in Settings. If installing the dependencies fails, the code is not moved. Automatic updates run whatever is pushed to that repository, so keep them off if you install from a fork you do not control.

<details>
<summary>Manual install</summary>

```bash
git clone https://github.com/yojun313/UnivDash.git
cd UnivDash
uv sync
uv run python tools/setup.py     # writes .env (login, secret key, port)
uv run python run.py
```

`python run.py` runs the setup by itself when there is no `.env` yet.
</details>

<details>
<summary>Try it without touching your own sessions (demo mode)</summary>

```bash
uv run python tools/demo/demo.py up      # http://127.0.0.1:7999 · alex / univdash-demo-2026
uv run python tools/demo/demo.py down
```

The demo runs in its own folder with its own tmux socket, made-up projects, conversations and usage, and stand-in agents that only draw a screen. It reads no real account and calls no provider. The screenshots on this page come from it (`tools/demo/capture.py`).
</details>

After your first sign-in the dashboard offers to add a **passkey** and to set up **two-factor authentication** (scan a QR code with an authenticator app and confirm one code). Finish one and it offers the other; "Don't ask again" stops both questions.

Everything about signing in is managed in **Settings › Sign-in & security**:

- **Passkeys**: sign in with your device's fingerprint, face or PIN, with no password and no two-factor code. A passkey on your phone can sign in another computer by scanning the QR code the browser shows. Needs HTTPS (or `localhost`).
- **Two-factor authentication**: turn it on or off.
- **Password**: change it (stored as a hash; other devices are signed out).

Password fields take the keys you press, whatever the keyboard language: a password typed with the keyboard left in Korean mode is turned back into the keys that were pressed, in the browser and again at sign-in.
- **Signed-in devices**: see every session and sign any of them out.

### Use it from other devices

UnivDash listens on `127.0.0.1` by default, which is enough for a browser on the same machine. To reach it from another computer, a tablet or a phone, put it behind HTTPS: [Tailscale](https://tailscale.com/kb/1223/funnel) or a Cloudflare Tunnel are the quickest; nginx and Caddy work too. Then set `SESSION_HTTPS_ONLY=true` and `ALLOWED_HOSTS=your.domain` in `.env`.

On a desktop it runs in any modern browser. On iPhone or iPad, open the site in Safari → Share → **Add to Home Screen**. It runs full screen with its own icon and receives notifications.

<table>
  <tr>
    <td align="center" width="25%"><img src="./docs/assets/screens/mobile-list.png" alt="Window list on a phone" width="100%"><br><sub>Every window and its state</sub></td>
    <td align="center" width="25%"><img src="./docs/assets/screens/mobile-workspace.png" alt="Conversation on a phone" width="100%"><br><sub>Read and reply</sub></td>
    <td align="center" width="25%"><img src="./docs/assets/screens/mobile-usage.png" alt="Usage on a phone" width="100%"><br><sub>Limits at a glance</sub></td>
    <td align="center" width="25%"><img src="./docs/assets/screens/mobile-git.png" alt="Git on a phone" width="100%"><br><sub>Commit and push</sub></td>
  </tr>
</table>

## Features

### Agents

| | |
|---|---|
| **Three agents, one list** | Claude Code, Codex and Gemini (Antigravity CLI) are recognised by the process running in each tmux window. Anything else is a plain terminal you can still read and type into. |
| **State per window** | *Working*, *needs your answer* (permission and choice prompts) or *idle*, with an unread mark when a reply arrived that you have not seen. A window whose agent ended its turn but still has background subagents running (Claude Code, Codex) stays *working* and shows how many; the *finished* notification comes only when they have all reported back. In chat, the subagents at work now (background ones and those the agent is waiting for) are listed above the status line with what each one is doing; open one to watch its work live. When Claude Code has shells running in the background, a terminal button in the window header (and *Shell output* on the working line) shows each one's command and its latest output, refreshed live. Sort by state, activity, name or your own order; group windows into colored folders. |
| **The whole conversation** | The chat view reads the agent's own session log, so it goes back to the first prompt even though the terminal has no scrollback. Tool calls fold away, edits are shown as diffs, sub-agents open inline, and search covers every prompt and answer. |
| **One-tap answers** | When an agent asks, the question and its choices appear under the chat as buttons. |
| **Prompting from any device** | Multi-line prompts sent as one paste, per-window drafts, quick phrases and history, a key bar (`Esc`, `⇧Tab`, arrows, `^C`…), photos / files / pasted screenshots attached the way the agent expects them. |
| **Start, restart, switch** | Start a session with any agent, update and restart it into the same conversation, switch a window to another agent and hand the conversation over, or fork a conversation into a new session. |
| **Models and accounts** | Change the model from a button. Keep several logins per agent and switch between them; windows come back in the same conversation. Codex can switch accounts by itself when a limit runs out. |
| **Survives reboots** | Sessions and their conversations are restored after the server restarts. |

<p align="center">
  <img src="./docs/assets/screens/desktop-waiting.png" alt="An agent waiting for permission, with the choices shown as buttons" width="80%">
</p>

### Usage and API

| | |
|---|---|
| **Remaining limits** | Session and weekly limits for every account, on the usage page and next to the window you are in; tap the gauge there for every limit with its reset time. |
| **Token statistics** | Today, 7 and 30 days; by day, hour, weekday, model and project. |
| **OpenAI-compatible API** | `/llm/v1/chat/completions` and `/llm/v1/models` in front of your Claude, Codex and Gemini subscriptions, with API keys, per-key limits, account rotation and a request log. The model list is not fixed: it shows what each account can use right now (read from the lists the Claude and Codex CLIs download and from `agy models`), kept for a short while and refreshable from the page. Each request runs the CLI as a pure model (no tools) inside a persistent Docker container with no network except the provider, a read-only filesystem and no capabilities. |

<table>
  <tr>
    <td align="center" width="50%"><img src="./docs/assets/screens/desktop-usage.png" alt="Usage limits and token statistics" width="100%"><br><sub>Limits, accounts and token statistics</sub></td>
    <td align="center" width="50%"><img src="./docs/assets/screens/desktop-api.png" alt="OpenAI-compatible API management" width="100%"><br><sub>OpenAI-compatible API: keys, accounts, request log</sub></td>
  </tr>
</table>

### Git, server and files

| | |
|---|---|
| **Git** | Repositories discovered under your folders. Diffs, staging, commit / amend, push, pull (rebase), branches, merges, stashes, revert, changing a remote's address (`git remote set-url`, or adding `origin` when there is none), scheduled fast-forward pulls, commit messages drafted by a model you configure, and one-click `ruff format` with the ruff bundled in UnivDash (the repository needs nothing installed; its own ruff settings still apply). |
| **Server** | CPU per core, GPU, memory, disk and network; PM2 processes with logs, restart and `ecosystem.config.js` editing. |
| **Domains** | nginx reverse-proxy domains and certbot certificates through one small root helper with a single sudo rule. |
| **Explorer** | A file tree over your server with upload, download, rename, move and trash. Deleted items go to `~/.univdash/trash`; the trash can be opened as a folder and emptied with one button (asked first, since that removes them for good). Uploads show a progress panel on every page and keep going when you move to another page. Viewer and editor tabs for code, Markdown, images, video, PDF, Office and HWP documents; Markdown exports to PDF. A rendered Markdown file has an outline of its headings: on a wide screen a rail on the right edge opens into the list under the pointer, and the outline button in the header keeps it open (the only way on a phone). Pressing a heading scrolls to that section, and the section being read is marked. LaTeX (`.tex`) is built on the server the way Overleaf does it: the pages of the PDF are shown instead of the code, editing puts the source on the left and the pages on the right and builds again after every save, errors and warnings are listed with the line they point to, a double click on a page goes to its source line, and the PDF can be downloaded or saved next to the main file. The engine is picked from the document (pdflatex, xelatex or lualatex; `% !TEX program = xelatex` sets it), bibtex or biber runs when there is a bibliography, a file without `\documentclass` is built through its main file (`% !TEX root = ../main.tex` names it), shell escape is always off, and the auxiliary files stay in `~/.univdash/cache/tex`, not in your folder. |
| **Notebooks** | `.ipynb` files open as a notebook editor in the style of VS Code: code and Markdown cells, run a cell (`Shift+Enter`, `Ctrl+Enter`), run all, interrupt, restart, `input()` prompts, tab completion, coloured tracebacks, images, tables and HTML output. You pick the kernel: the project's own virtual environment (`.venv`, `venv` found from the notebook's folder upwards), conda and pyenv environments, the system Python, kernels registered with Jupyter, or the Python that ships with UnivDash; a missing `ipykernel` is installed after asking. One kernel per notebook keeps running when the browser closes or the server restarts, and a page that comes back gets the output it missed. Output that needs its own scripts (ipywidgets, Plotly's interactive view) is not shown. |
| **Desktop workspace** | Tabs for windows and files side by side, split views, tabs popped out into their own browser window, a plain shell tab next to your agents, tmux windows without an agent shown as a real terminal like that tab (a tmux client is attached to the window; leaving only detaches it, the window keeps running; the window takes the size of that view, so another smaller client on the same session does not leave it padded with dots), and remappable keyboard shortcuts for nearly everything. |
| **Sharing** | Read-only links for a file, a folder, a live terminal or a whole agent conversation, protected by an access code, with secrets masked. A shared conversation looks like your own chat view: a state light (working, needs an answer, idle), the status line the agent is showing, the tools running right now and the output it is still writing. |

<table>
  <tr>
    <td align="center" width="50%"><img src="./docs/assets/screens/desktop-git.png" alt="Git manager" width="100%"><br><sub>Git</sub></td>
    <td align="center" width="50%"><img src="./docs/assets/screens/desktop-server.png" alt="Server and processes" width="100%"><br><sub>Server and PM2 processes</sub></td>
  </tr>
</table>

### The rest

Works in any modern browser on desktop, tablet and phone · installable as an app with push notifications · keyboard shortcuts you can remap · four themes in dark and light · English and Korean (Settings › Display) · every setting stored on the server, so the phone and the desktop see the same layout.

## Requirements

- **Linux** with **tmux** (developed on Ubuntu with tmux 3.4) and **Python 3.12+** (installed by uv). macOS is not tested yet; on Windows use WSL.
- At least one agent CLI inside tmux: **Claude Code**, **Codex** or **Antigravity CLI** (`agy`). Missing ones can be installed for you at start-up.
- Optional: **Node.js + PM2** (server page), **Docker** (OpenAI-compatible API; the AI page can install and set it up for you with **Set up automatically**, or run `sudo bash tools/install_llm_sandbox.sh <user>`), **poppler-utils** and **LibreOffice** (PDF and Office preview), **TeX Live** (building `.tex` files: `pdflatex` or `xelatex`, plus `bibtex` / `synctex`), **ffmpeg** (HEIC / TIFF images).

## Configuration

Settings live in `.env` in the project folder. `tools/setup.py` writes the first four for you.

| Key | Description |
|---|---|
| `ADMIN_USER` | Login name |
| `ADMIN_PASS_HASH` / `ADMIN_PASS` | Password as a PBKDF2 hash (`python tools/security.py hash-password`), or in plain text (12+ characters). A password changed later in Settings is stored in the data folder and takes precedence |
| `SECRET_KEY` | Session secret, 32+ characters |
| `HOST`, `PORT` | Bind address (default `127.0.0.1`) and port (default `8000`) |
| `ADMIN_TOTP_SECRET` | Two-factor login set in `.env` (`python tools/security.py totp`). Optional: two-factor can also be enrolled in the browser, in which case leave this empty |
| `SESSION_HTTPS_ONLY` | `true` behind HTTPS: `__Host-` secure cookie and HSTS |
| `ALLOWED_HOSTS` | Allowed `Host` headers, e.g. `dash.example.com` (blocks DNS rebinding) |
| `SESSION_MAX_HOURS`, `SESSION_IDLE_MINUTES` | Session lifetime (default 12 h) and idle timeout (default 240 min) |
| `UNIVDASH_LANG` | Default language for text produced outside a browser request, such as notifications (`ko` or `en`) |
| `GIT_REPOSITORY_ROOTS`, `GIT_REPOSITORIES` | Where to look for Git repositories (`:` separated) |
| `EXPLORER_ROOTS` | Folders the Explorer may open (default: your home folder) |
| `PM2_ECOSYSTEM_FILE` | PM2 ecosystem file (default `~/ecosystem.config.js`) |
| `CLAUDE_DATA_DIR`, `CODEX_DATA_DIR`, `GEMINI_DATA_DIR` | Agent data folders, if not `~/.claude`, `~/.codex`, `~/.gemini/antigravity-cli` |
| `AUTO_INSTALL_TOOLS` | Install missing agent CLIs and a headless Chrome at start-up, without sudo (default `1`) |
| `UNIVDASH_DATA_DIR` | Sessions and settings (default `~/.univdash/data`) |
| `UNIVDASH_UPLOAD_DIR`, `UNIVDASH_UPLOAD_MAX_MB`, `UNIVDASH_UPLOAD_TTL_DAYS` | Attachment storage (default `~/.univdash/uploads`, 50 MB, kept 1 day) |
| `UNIVDASH_AUTO_UPDATE` / `UNIVDASH_AUTO_UPDATE_HOURS` | Automatic updates on (`1`) or off (`0`) and how often to check, in hours (default 1; `0.5` is 30 minutes, the shortest is every 10 minutes). The installer asks; also in Settings › Update, whose saved value wins |
| `UNIVDASH_SITE_NAME` | Name shown instead of "UnivDash" in the header, browser tab, login page, home-screen app and notifications (the installer asks for it; also in Settings › Site, whose saved value wins) |
| `UNIVDASH_ZIP_MAX_GB` | Largest folder (before compression) that a folder download or folder share link may zip (default 4 GB; also in Settings › Uploads · Files) |

## Security

UnivDash can type into your terminals, so treat access to it like shell access.

- **Login**: PBKDF2 password hash, optional TOTP enrolled in the browser or in `.env` (codes cannot be reused; turning it off needs the password and a code), passkeys (WebAuthn with user verification required; only public keys are stored, challenges are single-use and kept server-side, adding one needs the password), per-IP and global rate limits, audit log.
- **Sessions**: random IDs stored server-side as hashes; sign out everywhere; idle and absolute expiry; changing the password ends every session.
- **Browser**: no external CDN, strict CSP (`script-src 'self'`), same-origin `Origin` required for every write and WebSocket, `SameSite=Strict` cookies, no `/docs` or OpenAPI endpoints.
- **Commands**: tmux, PM2, Git and Docker are run without a shell, on IDs that exist, with allow-lists. Uploads are authenticated before the body is read.
- **Notebooks**: running a notebook is running code as your user, the same as the terminal. Only interpreters found on the machine can be started (the browser sends an ID, never a path); kernels listen on 127.0.0.1 with a per-kernel signing key in a mode-600 file, do not receive the dashboard's secrets in their environment, and their HTML output is sanitized before it is shown.
- **Sharing**: 256-bit link tokens stored as hashes, access codes with lock-out, secrets redacted from shared screens.
- **OpenAI-compatible API**: token-only (never reads the login cookie); each request runs in a container with no network except the provider, a read-only filesystem, dropped capabilities and a per-account user. Only a short-lived access token enters the container, never a refresh token.
- **Domains**: one root-owned helper behind a single sudo rule; it accepts validated values only and rolls back on a failed `nginx -t`.

Found a problem? Please open a private security advisory on GitHub rather than a public issue.

## How it works

1. `tmux list-panes` and `capture-pane` are polled on the server and pushed over one WebSocket only when something changed. The browser renders the ANSI output itself.
2. Prompts are sent with `load-buffer` + `paste-buffer -p` (bracketed paste) and then `Enter`, so multi-line text and image paths arrive as one paste.
3. The chat view finds the session log of the exact agent process in the window (`~/.claude`, `~/.codex`, `~/.gemini/antigravity-cli`) and parses new lines as they are written.
4. The window state comes from the visible screen: each agent draws its input box, spinner and prompts differently, and UnivDash recognises all three.
5. Settings are JSON files in `~/.univdash/data`. There is no database.

## Project structure

```
app/
  main.py, security.py, paths.py, assets.py
  i18n/                 translation core and catalogs (en/*.json)
  routes/               HTTP and WebSocket endpoints, by area
    agents/  accounts/  llm_api/  git/  files/  sharing/  server/  core/
  services/             the logic behind them, same areas
    agents/             tmux, transcripts, restart / switch / restore, terminal tabs
    accounts/           usage and limits, Claude / Codex / Gemini accounts and logins
    llm_api/            OpenAI-compatible API and its container sandbox
    git/                Git operations, workflows, scheduled pull, AI commit messages
    files/              explorer, previews, PDF, uploads, notebook kernels
    sharing/            file and screen shares, access codes
    server/             PM2, system monitor, domains, nginx helper
    core/               login and sessions, push notifications, settings
  templates/            Jinja2 pages
  static/               scripts, styles, themes, self-hosted vendor files
tools/
  setup.py              first-run setup (.env)
  security.py           password hash / TOTP / secret key helpers
  i18n_check.py         finds untranslated strings
  demo/                 demo world, stand-in agents, screenshot capture
install.sh              one-line installer
univdash                launcher (up / down / status / logs / setup / update / pm2)
run.py                  server entry point
```

## Contributing

- **Translations**: Korean is the source language in the code; English lives in `app/i18n/en/*.json`. `uv run python tools/i18n_check.py` lists what is missing. See `app/i18n/__init__.py` to add a language.
- **Styles**: after adding Tailwind classes, rebuild with `tools/build_css.sh` (no CDN is used).
- **Checks**: `uvx ruff format` and `uvx ruff check` for Python, `node --check` for scripts.
