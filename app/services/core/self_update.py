"""Keeps UnivDash itself up to date: fetches its own repository at a set interval and moves to the new version.

It runs while nobody is watching, so it only ever does the safe thing:

- Fast-forward only, from the upstream of the branch that is checked out. No merge commit, no rebase, no reset.
- Nothing is changed when the checkout has local changes to tracked files, local commits, a detached HEAD or no
  upstream. The reason is recorded and shown in Settings.
- Dependencies first: when pyproject.toml or uv.lock differ in the new version, the virtual environment is
  synced from the new lock file (`uv sync --frozen`) before the code is moved. If that fails the code stays as
  it is. (Code first would let a process manager that watches files restart into new code with old modules.)
- Then the server starts again in place (the same process is replaced), so it works the same under PM2, in the
  tmux session of `./univdash up` and in a terminal.

Every command is run without a shell, with fixed arguments, and never asks for a password.
"""

import asyncio
import json
import logging
import os
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

from app.i18n import _
from app.paths import data_dir, find_command
from app.services.core import settings_service

logger = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parents[3]
DEPENDENCY_FILES = ("pyproject.toml", "uv.lock")
TICK_SECONDS = 60
FIRST_CHECK_DELAY = 90  # after a start, so a restart loop can never hammer the remote
FETCH_TIMEOUT = 180
SYNC_TIMEOUT = 900
RESTART_DELAY = 2.0  # lets the answer of "update now" reach the page
RESTART_FORCE_AFTER = 25.0  # open connections that do not close in time
MESSAGE_MAX = 300

_run_lock = threading.Lock()
_state_lock = threading.Lock()
_running = False
_restart_requested = False
_restart_needed = False
_server = None  # the uvicorn server started by run.py


class UpdateError(Exception):
    pass


# ── Saved state ───────────────────────────────────────────────────────────────
def _path() -> Path:
    return data_dir() / "self_update.json"


def _load() -> dict:
    try:
        raw = json.loads(_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return raw if isinstance(raw, dict) else {}


def _save(state: dict) -> None:
    path = _path()
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        fd, name = tempfile.mkstemp(dir=path.parent, prefix=".self_update.")
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(state, handle, ensure_ascii=False)
        os.chmod(name, 0o600)
        os.replace(name, path)
    except OSError as error:
        logger.warning("self update: state could not be saved: %s", error)


def _record(result: str, message: str = "", **more) -> dict:
    """result: current · updated · skipped · failed"""
    with _state_lock:
        state = _load()
        state.update(
            {
                "checked": time.time(),
                "result": result,
                "message": message[:MESSAGE_MAX],
                **more,
            }
        )
        _save(state)
    return state


# ── git · uv ──────────────────────────────────────────────────────────────────
def _env() -> dict[str, str]:
    from app.services.agents.pty_service import (
        _env as clean_env,  # environment without the dashboard secrets
    )

    env = clean_env()
    env.update(
        {
            "GIT_TERMINAL_PROMPT": "0",  # never wait for a user name or password
            "GIT_SSH_COMMAND": "ssh -oBatchMode=yes",
            "LC_ALL": "C",
        }
    )
    env.pop("GIT_DIR", None)
    env.pop("GIT_WORK_TREE", None)
    return env


def _git(*args: str, timeout: float = 30) -> subprocess.CompletedProcess[str]:
    git = find_command("git")
    if not git:
        raise UpdateError(_("git 이 설치되어 있지 않습니다."))
    try:
        return subprocess.run(
            [git, "-C", str(ROOT), *args],
            capture_output=True,
            text=True,
            errors="replace",
            timeout=timeout,
            check=False,
            stdin=subprocess.DEVNULL,
            env=_env(),
        )
    except subprocess.TimeoutExpired as error:
        raise UpdateError(_("git 명령이 시간 안에 끝나지 않았습니다.")) from error
    except OSError as error:
        raise UpdateError(str(error)) from error


def _out(*args: str) -> str:
    done = _git(*args)
    return done.stdout.strip() if done.returncode == 0 else ""


def is_checkout() -> bool:
    return (ROOT / ".git").exists() and bool(find_command("git"))


def version() -> dict:
    """The version that is checked out: {commit, date, subject, branch} (empty values when it is not a checkout)."""
    if not is_checkout():
        return {"commit": "", "date": "", "subject": "", "branch": ""}
    try:
        line = _out("log", "-1", "--format=%h%x00%cI%x00%s")
        branch = _out("symbolic-ref", "--short", "-q", "HEAD")
    except UpdateError:
        line, branch = "", ""
    commit, _sep, rest = line.partition("\x00")
    date, _sep, subject = rest.partition("\x00")
    return {
        "commit": commit,
        "date": date,
        "subject": subject[:200],
        "branch": branch,
    }


def _sync_dependencies(target: str) -> None:
    """Brings .venv to the new version's lock file, before the code is moved."""
    uv = find_command("uv")
    if not uv:
        raise UpdateError(_("uv 를 찾을 수 없어 새 버전의 모듈을 설치하지 못했습니다."))
    with tempfile.TemporaryDirectory(prefix="univdash-update-") as folder:
        for name in DEPENDENCY_FILES:
            shown = _git("show", f"{target}:{name}")
            if shown.returncode != 0:
                raise UpdateError(
                    _("새 버전에서 {name} 을 읽지 못했습니다.", name=name)
                )
            (Path(folder) / name).write_text(shown.stdout, encoding="utf-8")
        env = _env()
        env["UV_PROJECT_ENVIRONMENT"] = str(ROOT / ".venv")
        env.pop("VIRTUAL_ENV", None)
        try:
            done = subprocess.run(
                [uv, "sync", "--frozen", "--project", folder],
                capture_output=True,
                text=True,
                errors="replace",
                timeout=SYNC_TIMEOUT,
                check=False,
                stdin=subprocess.DEVNULL,
                env=env,
                cwd=folder,
            )
        except subprocess.TimeoutExpired as error:
            raise UpdateError(
                _("모듈 설치(uv sync)가 시간 안에 끝나지 않았습니다.")
            ) from error
        except OSError as error:
            raise UpdateError(str(error)) from error
    if done.returncode != 0:
        tail = (done.stderr or done.stdout).strip().splitlines()[-1:] or [""]
        logger.warning("self update: uv sync failed: %s", done.stderr.strip()[-2000:])
        raise UpdateError(
            _("모듈 설치(uv sync)에 실패했습니다: {detail}", detail=tail[0][:200])
        )


def _update() -> dict:
    """One check. Returns the recorded state."""
    if not is_checkout():
        return _record(
            "skipped",
            _("git 으로 받은 설치가 아니어서 자동으로 업데이트할 수 없습니다."),
        )
    if not _out("symbolic-ref", "--short", "-q", "HEAD"):
        return _record(
            "skipped",
            _("특정 커밋을 직접 체크아웃한 상태여서 업데이트하지 않았습니다."),
        )
    upstream = _out("rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}")
    if not upstream:
        return _record(
            "skipped",
            _("이 브랜치에는 받아 올 원격 브랜치가 없어 업데이트하지 않았습니다."),
        )
    fetched = _git("fetch", "--quiet", "--no-tags", timeout=FETCH_TIMEOUT)
    if fetched.returncode != 0:
        detail = (fetched.stderr.strip().splitlines() or [""])[-1][:200]
        return _record(
            "failed",
            _("새 버전을 확인하지 못했습니다: {detail}", detail=detail),
        )
    head = _out("rev-parse", "HEAD")
    target = _out("rev-parse", "@{u}")
    if not head or not target:
        return _record("failed", _("버전을 읽지 못했습니다."))
    if head == target:
        return _record("current")
    if _git("merge-base", "--is-ancestor", head, target).returncode != 0:
        if _git("merge-base", "--is-ancestor", target, head).returncode == 0:
            # only local commits that were not pushed: nothing to receive
            return _record("current")
        return _record(
            "skipped",
            _(
                "이 서버의 커밋과 원격의 커밋이 갈라져 있어 업데이트하지 않았습니다. 직접 정리해 주십시오."
            ),
        )
    if _out("status", "--porcelain", "--untracked-files=no"):
        return _record(
            "skipped",
            _(
                "UnivDash 폴더에 커밋하지 않은 변경이 있어 업데이트하지 않았습니다. 변경을 커밋하거나 되돌리면 다음 확인 때 업데이트됩니다."
            ),
            available=target[:12],
        )
    if _git("diff", "--quiet", head, target, "--", *DEPENDENCY_FILES).returncode != 0:
        _sync_dependencies(target)
    merged = _git("merge", "--ff-only", "--quiet", target, timeout=120)
    if merged.returncode != 0:
        detail = (merged.stderr.strip().splitlines() or [""])[-1][:200]
        return _record(
            "failed",
            _("새 버전으로 옮기지 못했습니다: {detail}", detail=detail),
        )
    logger.warning("self update: %s → %s", head[:12], target[:12])
    return _record(
        "updated",
        "",
        updated=time.time(),
        previous=head[:12],
        current=target[:12],
        available="",
    )


def check_now() -> dict:
    """Checks for a new version and moves to it. One at a time; the server restarts itself after an update."""
    global _running
    if not _run_lock.acquire(blocking=False):
        raise UpdateError(_("이미 업데이트를 확인하는 중입니다."))
    _running = True
    try:
        try:
            state = _update()
        except UpdateError as error:
            state = _record("failed", str(error))
        if state.get("result") == "updated":
            request_restart()
        return status()
    finally:
        _running = False
        _run_lock.release()


# ── Restart ───────────────────────────────────────────────────────────────────
def attach_server(server) -> None:
    """Called by run.py with the uvicorn server, so an update can stop it and start the new version."""
    global _server
    _server = server


def _replace_process() -> None:
    """Starts run.py again as this very process (same PID: PM2 · tmux · a terminal all keep working)."""
    logger.warning("self update: starting the new version")
    logging.shutdown()
    os.chdir(ROOT)
    os.execv(sys.executable, [sys.executable, str(ROOT / "run.py")])


def restart_if_requested() -> None:
    """Called by run.py after the server has stopped."""
    if _restart_requested:
        _replace_process()


def request_restart() -> None:
    global _restart_requested, _restart_needed
    _restart_needed = True
    server = _server
    if server is None:
        # not started through run.py: whoever runs the server has to restart it
        logger.warning(
            "self update: updated; restart the server to use the new version"
        )
        return
    _restart_requested = True

    def stop() -> None:
        time.sleep(RESTART_DELAY)
        server.should_exit = (
            True  # no signal: the server ends normally and run.py starts it again
        )
        time.sleep(RESTART_FORCE_AFTER)
        _replace_process()  # still here: connections did not close in time

    threading.Thread(target=stop, daemon=True, name="self-update-restart").start()


# ── For the page · the loop ───────────────────────────────────────────────────
def status() -> dict:
    settings = settings_service.get()
    state = _load()
    return {
        "enabled": settings.auto_update,
        "hours": settings.auto_update_hours,
        "supported": is_checkout(),
        "running": _running,
        "restart_needed": _restart_needed,
        "restarting": _restart_requested,
        "version": version(),
        "checked": state.get("checked"),
        "result": state.get("result") or "",
        "message": state.get("message") or "",
        "updated": state.get("updated"),
        "previous": state.get("previous") or "",
        "current": state.get("current") or "",
    }


async def loop() -> None:
    await asyncio.sleep(FIRST_CHECK_DELAY)
    while True:
        try:
            settings = settings_service.get()
            if settings.auto_update and not _restart_needed:
                last = _load().get("checked")
                last = last if isinstance(last, (int, float)) else 0
                if time.time() - last >= settings.auto_update_hours * 3600:
                    await asyncio.to_thread(check_now)
        except UpdateError:
            pass
        except Exception:  # the loop must outlive one bad round
            logger.exception("self update: check failed")
        await asyncio.sleep(TICK_SECONDS)
