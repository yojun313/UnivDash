"""One-click preparation of the isolated execution environment the LLM API needs (Docker + the base image).

The AI page shows what is missing and runs it:

- Docker missing · its service stopped · no permission to use it → tools/install_llm_sandbox.sh as root, through sudo.
  When sudo asks for a password, the one typed on the page is handed to sudo on its standard input for that single
  run. It is never stored, logged or put on a command line.
- Base image missing → docker pull (no root needed).
- Afterwards the sandbox container is started if the API server is on.

Only that one fixed script is run as root, with the name of the user that runs the dashboard as its only argument.
One job runs at a time; its output (last lines) is kept in memory for the page to show.
"""

import asyncio
import getpass
import grp
import logging
import os
import re
import subprocess
import time
from collections import deque
from pathlib import Path

from app.i18n import _
from app.services.llm_api import llm_sandbox

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parents[3]
SCRIPT = PROJECT_ROOT / "tools" / "install_llm_sandbox.sh"
SUDO = "/usr/bin/sudo"
USER_NAME = re.compile(r"^[a-z_][a-z0-9_-]*$")
ROOT_TIMEOUT = 20 * 60
PULL_TIMEOUT = 15 * 60
LOG_LINES = 300
LINE_MAX = 400
PASSWORD_MAX = 256
# wrong sudo passwords: this many within the window, then no more tries from the page for a while
BAD_PASSWORD_MAX = 5
BAD_PASSWORD_WINDOW = 15 * 60


class SetupError(Exception):
    pass


_job: dict = {
    "state": "idle",
    "stage": "",
    "lines": deque(maxlen=LOG_LINES),
    "error": "",
}
_task: asyncio.Task | None = None
_bad_passwords: deque[float] = deque(maxlen=BAD_PASSWORD_MAX)


def _user() -> str:
    try:
        return getpass.getuser()
    except (KeyError, OSError):
        return ""


def _docker_state() -> str:
    """'missing' · 'denied' (no permission) · 'stopped' (service not reachable) · 'no_image' · 'ok'."""
    docker = llm_sandbox.docker_bin()
    if not docker:
        return "missing"
    try:
        done = subprocess.run(
            [docker, "version", "--format", "{{.Server.Version}}"],
            capture_output=True,
            timeout=10,
            check=False,
            env=llm_sandbox.client_env(),
        )
    except (OSError, subprocess.TimeoutExpired):
        return "stopped"
    if done.returncode != 0:
        detail = done.stderr.decode("utf-8", "replace").lower()
        return "denied" if "permission denied" in detail else "stopped"
    try:
        image = subprocess.run(
            [docker, "image", "inspect", "--format", "{{.Id}}", llm_sandbox.IMAGE],
            capture_output=True,
            timeout=10,
            check=False,
            env=llm_sandbox.client_env(),
        )
    except (OSError, subprocess.TimeoutExpired):
        return "stopped"
    return "ok" if image.returncode == 0 else "no_image"


def _sudo_mode() -> str:
    """'root' (already root) · 'passwordless' · 'password' · 'unavailable' (no sudo on this machine)."""
    if os.geteuid() == 0:
        return "root"
    if not os.access(SUDO, os.X_OK):
        return "unavailable"
    try:
        done = subprocess.run(
            [SUDO, "-n", "true"],
            capture_output=True,
            timeout=10,
            check=False,
            stdin=subprocess.DEVNULL,
            env=_root_env(),
        )
    except (OSError, subprocess.TimeoutExpired):
        return "password"
    return "passwordless" if done.returncode == 0 else "password"


def _in_docker_group_later() -> bool:
    """The user was added to the docker group, but this process started before that and does not have it yet."""
    try:
        group = grp.getgrnam("docker")
    except KeyError:
        return False
    return _user() in group.gr_mem and group.gr_gid not in os.getgroups()


def _root_env() -> dict[str, str]:
    return {
        "PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
        "LANG": "C",
        "LC_ALL": "C",
    }


def snapshot() -> dict:
    return {
        "state": _job["state"],
        "stage": _job["stage"],
        "error": _job["error"],
        "lines": list(_job["lines"]),
    }


def plan() -> dict:
    """What is missing and how it will be fixed (for the page)."""
    state = _docker_state()
    steps = []
    if state == "missing":
        steps.append("install")
    if state in {"missing", "stopped"}:
        steps.append("start")
    if state in {"missing", "stopped", "denied"}:
        steps.append("access")
    if state != "ok":
        steps.append("pull")
    needs_root = state in {"missing", "stopped", "denied"}
    user = _user()
    return {
        "ready": state == "ok",
        "docker": state,
        "steps": steps,
        "needs_root": needs_root,
        "sudo": _sudo_mode() if needs_root else "",
        "relogin": state == "denied" and _in_docker_group_later(),
        "image": llm_sandbox.IMAGE,
        "user": user,
        "command": f"sudo bash {SCRIPT} {user}",
        "job": snapshot(),
    }


def _say(text: str) -> None:
    for line in text.replace("\r", "\n").split("\n"):
        line = line.rstrip()
        if line:
            _job["lines"].append(line[:LINE_MAX])


async def _stream(
    argv: list[str], env: dict[str, str], timeout: float, feed: bytes | None = None
) -> int:
    proc = await asyncio.create_subprocess_exec(
        *argv,
        stdin=asyncio.subprocess.PIPE
        if feed is not None
        else asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
        env=env,
        start_new_session=True,
    )
    if feed is not None and proc.stdin is not None:
        proc.stdin.write(feed)
        try:
            await proc.stdin.drain()
        except (BrokenPipeError, ConnectionResetError):
            pass
        proc.stdin.close()

    async def read() -> None:
        assert proc.stdout is not None
        while True:
            chunk = await proc.stdout.readline()
            if not chunk:
                break
            _say(chunk.decode("utf-8", "replace"))

    try:
        await asyncio.wait_for(asyncio.gather(read(), proc.wait()), timeout=timeout)
    except TimeoutError:
        proc.kill()
        _say("timeout")
        return 124
    except ValueError:  # a line longer than the reader's limit
        proc.kill()
        return 1
    return proc.returncode or 0


async def _run(password: str | None, after) -> None:
    try:
        todo = await asyncio.to_thread(plan)
        if todo["needs_root"]:
            _job["stage"] = "root"
            user = todo["user"]
            if not USER_NAME.match(user) or not SCRIPT.is_file():
                raise SetupError(_("설치 스크립트를 실행할 수 없습니다."))
            command = ["/bin/bash", str(SCRIPT), user]
            mode = todo["sudo"]
            feed = None
            if mode == "root":
                argv = command
            elif mode == "passwordless":
                argv = [SUDO, "-n", *command]
            elif mode == "password":
                if not password:
                    raise SetupError(_("sudo 비밀번호가 필요합니다."))
                # -S: password from standard input · -k: never reuse an earlier sudo session · -p '': no prompt text
                argv = [SUDO, "-S", "-k", "-p", "", *command]
                feed = password.encode() + b"\n"
            else:
                raise SetupError(
                    _(
                        "이 서버에는 sudo 가 없습니다. 관리자 권한으로 직접 실행해 주십시오: {command}",
                        command=todo["command"],
                    )
                )
            code = await _stream(argv, _root_env(), ROOT_TIMEOUT, feed)
            password = None
            if code != 0:
                tail = "\n".join(list(_job["lines"])[-6:]).lower()
                if (
                    "incorrect password" in tail
                    or "try again" in tail
                    or "no password was provided" in tail
                ):
                    _bad_passwords.append(time.monotonic())
                    raise SetupError(_("sudo 비밀번호가 올바르지 않습니다."))
                if "not in the sudoers" in tail or "is not allowed to" in tail:
                    raise SetupError(
                        _(
                            "이 계정에는 sudo 권한이 없습니다. 서버 관리자에게 요청해 주십시오."
                        )
                    )
                raise SetupError(
                    _("Docker 를 준비하지 못했습니다. 아래 기록을 확인해 주십시오.")
                )
            state = await asyncio.to_thread(_docker_state)
            if state == "denied":
                raise SetupError(
                    _(
                        "docker 그룹에 추가했지만 지금 실행 중인 서버에는 아직 적용되지 않았습니다. UnivDash 를 실행하는 프로세스 관리자(PM2 등)를 다시 시작하거나 서버에 다시 로그인한 뒤 눌러 주십시오."
                    )
                )
            if state in {"missing", "stopped"}:
                raise SetupError(
                    _("Docker 를 준비하지 못했습니다. 아래 기록을 확인해 주십시오.")
                )
        if await asyncio.to_thread(_docker_state) == "no_image":
            _job["stage"] = "pull"
            _say(f"docker pull {llm_sandbox.IMAGE}")
            code = await _stream(
                [
                    llm_sandbox.docker_bin() or "docker",
                    "pull",
                    "--quiet",
                    llm_sandbox.IMAGE,
                ],
                llm_sandbox.client_env(),
                PULL_TIMEOUT,
            )
            if code != 0:
                raise SetupError(
                    _("격리용 이미지를 받지 못했습니다. 아래 기록을 확인해 주십시오.")
                )
        llm_sandbox.reset_check()
        _job["stage"] = "container"
        if after is not None:
            await after()
        _job.update(state="done", stage="", error="")
        _say("OK")
        logger.info("LLM sandbox setup finished")
    except SetupError as error:
        _job.update(state="failed", error=str(error))
        logger.warning("LLM sandbox setup failed at stage %s", _job["stage"])
    except Exception:  # noqa: BLE001 — the job must always end in a state the page can show
        logger.exception("LLM sandbox setup crashed")
        _job.update(state="failed", error=_("설정 중 오류가 발생했습니다."))
    finally:
        llm_sandbox.reset_check()


def start(password: str | None, after=None) -> dict:
    """Starts the setup job (call from the event loop). after: awaited at the end to start the container."""
    global _task
    if _job["state"] == "running":
        raise SetupError(_("이미 설정이 진행 중입니다."))
    if password:
        now = time.monotonic()
        recent = [
            stamp for stamp in _bad_passwords if now - stamp < BAD_PASSWORD_WINDOW
        ]
        if len(recent) >= BAD_PASSWORD_MAX:
            raise SetupError(
                _("비밀번호를 여러 번 틀렸습니다. 잠시 뒤에 다시 시도해 주십시오.")
            )
        if len(password) > PASSWORD_MAX or "\n" in password or "\r" in password:
            raise SetupError(_("sudo 비밀번호가 올바르지 않습니다."))
    _job.update(state="running", stage="check", error="")
    _job["lines"].clear()
    _task = asyncio.create_task(_run(password or None, after))
    return snapshot()
