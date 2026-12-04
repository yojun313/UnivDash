"""Run UnivDash under PM2 and list it in the PM2 ecosystem file.

    uv run python tools/pm2_register.py            # asks first
    uv run python tools/pm2_register.py --yes      # no question
    uv run python tools/pm2_register.py --status   # exit 0 when PM2 already runs this copy of UnivDash
    uv run python tools/pm2_register.py --yes --install   # install PM2 first when it is missing

--install puts PM2 into your home folder (~/.local), never with sudo. When Node.js is missing too, the official
Node.js build for this machine is downloaded from nodejs.org, checked against its published SHA-256 and unpacked
into ~/.local/share/univdash; node, npm, npx and pm2 are linked into ~/.local/bin.

PM2 keeps the server running after a crash, and after a reboot once `pm2 startup` has been set up. The entry is
added to the ecosystem file (~/ecosystem.config.js, or PM2_ECOSYSTEM_FILE): an existing file keeps every app it
has and gets one more; a missing file is created. The file is checked with node before it replaces the old one,
and the old one is kept as a backup.

Exit codes: 0 UnivDash runs under PM2 · 3 nothing was changed (declined, or PM2 / node is not installed) ·
1 it was tried and failed.
"""

import argparse
import hashlib
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

APP_NAME = "univdash"
DECLINED = 3
NODE_LINE = (
    "latest-v24.x"  # the Node.js release line installed when the machine has none
)
NODE_DIST = f"https://nodejs.org/dist/{NODE_LINE}"
NODE_MAX_BYTES = 200 * 1024 * 1024
LOCAL = Path.home() / ".local"
LOCAL_BIN = LOCAL / "bin"


def _use_local_bin() -> None:
    """~/.local/bin is where --install puts node and pm2; a login shell may not have it on PATH yet."""
    parts = os.environ.get("PATH", "").split(os.pathsep)
    if str(LOCAL_BIN) not in parts:
        os.environ["PATH"] = os.pathsep.join([str(LOCAL_BIN), *parts])


def _link(target: Path, name: str) -> None:
    """~/.local/bin/<name> → target. A file that is already there and is not such a link is left alone."""
    LOCAL_BIN.mkdir(parents=True, exist_ok=True)
    link = LOCAL_BIN / name
    if link.is_symlink():
        link.unlink()
    elif link.exists():
        return
    link.symlink_to(target)


def _download(url: str, limit: int) -> bytes:
    if not url.startswith("https://nodejs.org/"):
        raise OSError("unexpected download address")
    request = urllib.request.Request(url, headers={"User-Agent": "univdash-installer"})
    with urllib.request.urlopen(request, timeout=60) as response:
        data = response.read(limit + 1)
    if len(data) > limit:
        raise OSError("download is larger than expected")
    return data


def install_node(say=print) -> bool:
    """Official Node.js build into ~/.local/share/univdash (no sudo). False when this machine is not covered."""
    system = platform.system().lower()
    arch = {"x86_64": "x64", "amd64": "x64", "aarch64": "arm64", "arm64": "arm64"}.get(
        platform.machine().lower()
    )
    if system not in {"linux", "darwin"} or not arch:
        say("  There is no Node.js build for this machine to install automatically.")
        return False
    if system == "linux" and platform.libc_ver()[0] != "glibc":
        say(
            "  This system does not use glibc; install Node.js with its package manager."
        )
        return False
    try:
        sums = _download(f"{NODE_DIST}/SHASUMS256.txt", 1024 * 1024).decode()
        match = re.search(
            rf"^([0-9a-f]{{64}})\s+(node-(v\d+\.\d+\.\d+)-{system}-{arch}\.tar\.gz)$",
            sums,
            re.MULTILINE,
        )
        if not match:
            say("  Could not find a Node.js build for this machine.")
            return False
        digest, filename, version = match.groups()
        say(f"  Downloading Node.js {version} into your home folder…")
        archive = _download(f"{NODE_DIST}/{filename}", NODE_MAX_BYTES)
        if hashlib.sha256(archive).hexdigest() != digest:
            say(
                "  The Node.js download does not match its published checksum. Not installed."
            )
            return False
        base = LOCAL / "share" / "univdash"
        base.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=base, prefix=".node-") as folder:
            packed = Path(folder) / filename
            packed.write_bytes(archive)
            with tarfile.open(packed) as tar:
                tar.extractall(folder, filter="tar")  # refuses paths outside the folder
            unpacked = Path(folder) / filename.removesuffix(".tar.gz")
            target = base / f"node-{version}"
            if target.exists():
                shutil.rmtree(target)
            unpacked.rename(target)
    except (OSError, tarfile.TarError, ValueError) as error:
        say(f"  Node.js could not be installed: {error}")
        return False
    for name in ("node", "npm", "npx"):
        _link(target / "bin" / name, name)
    _use_local_bin()
    return bool(shutil.which("node") and shutil.which("npm"))


def ensure_pm2(say=print) -> bool:
    """PM2 (and Node.js when missing) installed into the home folder. True when pm2 and node can be run."""
    _use_local_bin()
    if shutil.which("pm2") and shutil.which("node"):
        return True
    if not (shutil.which("node") and shutil.which("npm")) and not install_node(say):
        return False
    say("  Installing PM2 into your home folder (~/.local)…")
    try:
        done = subprocess.run(
            [
                shutil.which("npm") or "npm",
                "install",
                "--global",
                "--prefix",
                str(LOCAL),
                "--no-fund",
                "--no-audit",
                "--loglevel=error",
                "pm2",
            ],
            capture_output=True,
            text=True,
            timeout=900,
            check=False,
            stdin=subprocess.DEVNULL,
        )
    except (OSError, subprocess.TimeoutExpired) as error:
        say(f"  PM2 could not be installed: {error}")
        return False
    if done.returncode != 0 or not shutil.which("pm2"):
        say((done.stderr or done.stdout).strip()[-600:])
        say("  PM2 could not be installed.")
        return False
    say("  PM2 is installed.")
    return True


def _tty():
    """Questions are read from the terminal even when the installer itself is piped (curl … | sh)."""
    if sys.stdin.isatty():
        return sys.stdin
    try:
        return open("/dev/tty")
    except OSError:
        return None


def _pm2(*args: str, timeout: int = 60) -> subprocess.CompletedProcess[str]:
    from app.services.server.ecosystem_service import child_env

    return subprocess.run(
        [shutil.which("pm2") or "pm2", *args],
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
        env=child_env(),
    )


def _stop_background() -> None:
    """Stops the copy started by `./univdash up` (its own tmux session only), so PM2 can take the port."""
    subprocess.run(
        [str(ROOT / "univdash"), "down", "--tmux-only"],
        capture_output=True,
        timeout=30,
        check=False,
    )


def pm2_process(root: Path) -> dict | None:
    """The PM2 process that runs the UnivDash in this folder, if there is one."""
    if not shutil.which("pm2"):
        return None
    try:
        result = _pm2("jlist", timeout=20)
        text = result.stdout
        processes = json.loads(text[text.index("[") :]) if "[" in text else []
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return None
    for process in processes:
        env = process.get("pm2_env") or {}
        try:
            same = Path(env.get("pm_cwd") or "").resolve() == root.resolve()
        except OSError:
            same = False
        if same and Path(env.get("pm_exec_path") or "").name == "run.py":
            return {"name": process.get("name"), "status": env.get("status")}
    return None


def _listed(root: Path, path: Path) -> str | None:
    """Name of the ecosystem entry that already starts this folder's run.py."""
    from app.services.server.ecosystem_service import load_apps

    for app in load_apps(path):
        try:
            same = Path(str(app.get("cwd") or "")).expanduser().resolve() == root
        except OSError:
            same = False
        if same and Path(str(app.get("script") or "")).name == "run.py":
            return str(app.get("name"))
    return None


def register(root: Path, path: Path, say=print, before_start=None) -> int:
    """before_start runs just before PM2 starts the server (it frees the port a background copy holds)."""
    from app.services.server import ecosystem_service

    root = root.resolve()
    try:
        name = _listed(root, path)
        if name:
            say(f"  Already in {path} as '{name}'. The file was not changed.")
        else:
            taken = {app.get("name") for app in ecosystem_service.load_apps(path)}
            name = APP_NAME
            number = 2
            while name in taken:  # the name belongs to something else in that file
                name = f"{APP_NAME}-{number}"
                number += 1
            existed = path.exists()
            result = ecosystem_service.add_app(
                {
                    "name": name,
                    "cwd": str(root),
                    "script": "run.py",
                    "interpreter": str(root / ".venv" / "bin" / "python"),
                    "watch": False,
                    "time": True,
                },
                path,
            )
            say(f"  {'Added' if existed else 'Created'} '{name}' in {path}")
            if result.get("backup"):
                say(f"  The previous file is kept as {result['backup']}")

        running = pm2_process(root)
        if running and running.get("status") == "online":
            say(f"  PM2 already runs it as '{running['name']}'.")
        else:
            if before_start:
                before_start()
            ok, output = ecosystem_service.start_app(name, path)
            if not ok:
                say(output)
                say("  PM2 could not start UnivDash.")
                return 1
            say(f"  Started with PM2 as '{name}'.")
    except (
        ecosystem_service.EcosystemError,
        ValueError,
        KeyError,
        OSError,
    ) as error:
        say(f"  PM2 registration failed: {error}")
        return 1

    saved = _pm2("save")
    if saved.returncode == 0:
        say("  Saved the PM2 process list (pm2 save).")
    say("  To start it again after a reboot, run once:  pm2 startup")
    say(f"  Manage it with:  pm2 logs {name} · pm2 restart {name} · pm2 stop {name}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run UnivDash under PM2.")
    parser.add_argument("--yes", action="store_true", help="do not ask")
    parser.add_argument(
        "--status",
        action="store_true",
        help="only report whether PM2 runs this UnivDash",
    )
    parser.add_argument(
        "--install",
        action="store_true",
        help="install PM2 (and Node.js) into the home folder when missing",
    )
    args = parser.parse_args(argv)
    _use_local_bin()

    if args.status:
        running = pm2_process(ROOT)
        if running:
            print(f"{running['name']} {running['status']}")
            return 0
        return DECLINED

    if args.install and not ensure_pm2():
        return DECLINED
    if not shutil.which("pm2") or not shutil.which("node"):
        print("  PM2 is not installed (npm install -g pm2). Skipping.")
        return DECLINED

    from app.services.server.ecosystem_service import ecosystem_path

    path = ecosystem_path()
    if not args.yes:
        stream = _tty()
        if stream is None:
            return DECLINED
        where = (
            f"add it to your existing {path}"
            if path.exists()
            else f"create {path} with it"
        )
        print("\n  PM2 was found on this machine.")
        print(
            "  It can keep UnivDash running (restart after a crash, start again after a reboot)."
        )
        sys.stdout.write(f"  Register UnivDash with PM2 and {where}? (y/N): ")
        sys.stdout.flush()
        if not stream.readline().strip().lower().startswith("y"):
            print("  Not registered. You can do it later with:  ./univdash pm2")
            return DECLINED
    return register(ROOT, path, before_start=_stop_background)


if __name__ == "__main__":
    raise SystemExit(main())
