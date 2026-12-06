"""Builds a LaTeX document (.tex) into a PDF on the server, the way Overleaf does.

- The engine runs in the folder of the main file, so \\input · \\includegraphics · .bib paths work as written, and
  everything it writes (aux · log · pdf · synctex) goes to ~/.univdash/cache/tex/<key>, not next to the source.
- Shell escape is always off (-no-shell-escape) and TeX may only write inside that build folder (openout_any=p).
- The engine is run again while the log asks for it (references · table of contents), with bibtex / biber in
  between when the document has a bibliography. The auxiliary files are kept, so the next build is usually one run.
- The last PDF that was produced is kept as last.pdf: a build that fails still shows the previous pages.
- The viewer reads the pages through pdf_service (page images), so nothing here is sent as a PDF plug-in document.
"""

import asyncio
import gzip
import hashlib
import json
import logging
import os
import re
import shutil
import signal
import time
from pathlib import Path

from app.i18n import _
from app.services.files.fs_service import FsError, resolve

logger = logging.getLogger(__name__)

EXTENSIONS = (".tex", ".ltx")
ENGINES = ("pdflatex", "xelatex", "lualatex")
RUN_TIMEOUT = 150  # one engine run
MAX_RUNS = 4
SOURCE_MAX = 5 * 1024 * 1024
LOG_TAIL = 30000
ISSUES_MAX = 100
MIRROR_DIRS_MAX = 400
MIRROR_DEPTH = 5
BUILD_KEEP_DAYS = 30
SKIP_DIRS = {"node_modules", "__pycache__", ".git", ".venv", "venv"}

_slots = asyncio.Semaphore(2)  # builds running at the same time
_locks: dict[str, asyncio.Lock] = {}

_MAGIC_ROOT = re.compile(
    r"^\s*%+\s*!\s*TEX\s+root\s*=\s*(.+?)\s*$", re.IGNORECASE | re.MULTILINE
)
_MAGIC_ENGINE = re.compile(
    r"^\s*%+\s*!\s*TEX\s+(?:TS-)?program\s*=\s*([A-Za-z]+)\s*$",
    re.IGNORECASE | re.MULTILINE,
)
_DOCUMENTCLASS = re.compile(r"^[^%\n]*\\documentclass\b", re.MULTILINE)
_XE = re.compile(
    r"^[^%\n]*\\usepackage(?:\[[^\]]*\])?\{[^}]*\b(fontspec|xeCJK|xetexko|polyglossia|unicode-math|ctex)\b",
    re.MULTILINE,
)
_LUA = re.compile(
    r"^[^%\n]*(\\directlua\b|\\usepackage(?:\[[^\]]*\])?\{[^}]*\b(luacode|luatexko|luatexja|luatexja-fontspec)\b)",
    re.MULTILINE,
)
_RERUN = re.compile(
    r"Rerun to get|Please rerun LaTeX|Rerun LaTeX|Label\(s\) may have changed|Please \(re\)run"
)
_ERROR_LINE = re.compile(
    r"^(?P<file>(?:\.{0,2}/)?[^:\n]+?\.\w+):(?P<line>\d+): (?P<text>.*)$"
)
_WARNING = re.compile(r"^(?:LaTeX|Package (\S+)|Class (\S+)) Warning: (.*)$")
_INPUT_LINE = re.compile(r"on input line (\d+)")


def is_tex(file: Path) -> bool:
    return file.suffix.lower() in EXTENSIONS


def engines() -> list[str]:
    return [name for name in ENGINES if shutil.which(name)]


def cache_dir() -> Path:
    return Path.home() / ".univdash" / "cache" / "tex"


def _build_dir(root: Path) -> Path:
    return cache_dir() / hashlib.sha256(str(root).encode()).hexdigest()[:24]


def _read(file: Path) -> str:
    try:
        if file.stat().st_size > SOURCE_MAX:
            return ""
        return file.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def _source(path: str) -> Path:
    file = resolve(path)
    if not file.is_file() or not is_tex(file):
        raise FsError(_("LaTeX(.tex) 파일이 아닙니다."))
    return file


def root_of(file: Path) -> Path:
    """The main file that is built for `file`.

    `% !TEX root = ../main.tex` when it is written; the file itself when it has \\documentclass; otherwise the one
    main file of its folder (or of a folder above) that mentions it.
    """
    text = _read(file)
    magic = _MAGIC_ROOT.search(text[:4000])
    if magic:
        named = magic.group(1).strip().strip("\"'")
        target = resolve(str(file.parent / named))
        if not target.is_file() or not is_tex(target):
            raise FsError(
                _("'% !TEX root' 에 적힌 파일을 찾지 못했습니다: {name}", name=named)
            )
        return target
    if _DOCUMENTCLASS.search(text):
        return file
    stem = re.escape(file.stem)
    mentions = re.compile(
        r"\\(?:input|include|subfile|import|subimport)\b[^\n]*\b" + stem + r"\b"
    )
    folder = file.parent
    for _level in range(3):
        try:
            names = sorted(
                p for p in folder.iterdir() if p.is_file() and is_tex(p) and p != file
            )[:200]
        except OSError:
            break
        mains = [p for p in names if _DOCUMENTCLASS.search(_read(p))]
        using = [p for p in mains if mentions.search(_read(p))]
        if len(using) == 1 or (not using and len(mains) == 1):
            found = (using or mains)[0]
            try:
                return resolve(str(found))
            except FsError:
                break
        if using or mains:
            break
        if folder.parent == folder:
            break
        folder = folder.parent
    raise FsError(
        _(
            "이 파일에는 \\documentclass 가 없고, 이 파일을 불러오는 주 파일을 하나로 정하지 못했습니다. 첫 줄에 '% !TEX root = main.tex' 처럼 적어 주십시오."
        )
    )


def engine_of(text: str) -> str:
    """`% !TEX program = xelatex` when written; otherwise chosen from the packages the document loads."""
    found = engines()
    if not found:
        raise FsError(
            _(
                "서버에 LaTeX 가 설치되어 있지 않습니다. TeX Live(pdflatex · xelatex)를 설치해 주십시오."
            )
        )
    magic = _MAGIC_ENGINE.search(text[:4000])
    if magic:
        name = magic.group(1).lower()
        if name not in ENGINES:
            raise FsError(
                _(
                    "지원하지 않는 엔진입니다: {name} (pdflatex · xelatex · lualatex)",
                    name=name,
                )
            )
        if name not in found:
            raise FsError(_("서버에 {name} 이 설치되어 있지 않습니다.", name=name))
        return name
    wanted = (
        "lualatex"
        if _LUA.search(text)
        else "xelatex"
        if _XE.search(text)
        else "pdflatex"
    )
    return wanted if wanted in found else found[0]


def _env(out: Path) -> dict[str, str]:
    from app.services.agents.pty_service import (
        _env as clean_env,  # environment without the dashboard secrets
    )

    env = clean_env()
    env.update(
        {
            "openout_any": "p",  # TeX writes only inside the build folder
            "max_print_line": "2000",  # log lines are not broken at 79 columns
            "error_line": "254",
            "half_error_line": "238",
            "TEXMFOUTPUT": str(out),
        }
    )
    return env


async def _run(args: list[str], cwd: Path, env: dict[str, str], timeout: float) -> int:
    """Runs one program without a shell, in its own process group so a hung run is stopped with its children."""
    process = await asyncio.create_subprocess_exec(
        *args,
        cwd=str(cwd),
        env=env,
        stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.DEVNULL,
        stderr=asyncio.subprocess.DEVNULL,
        start_new_session=True,
    )
    try:
        return await asyncio.wait_for(process.wait(), timeout)
    except (TimeoutError, asyncio.CancelledError):
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except OSError:
            pass
        await process.wait()
        raise


def _mirror_folders(source: Path, out: Path) -> None:
    """\\include{chapters/one} writes chapters/one.aux: the same sub-folders have to exist in the build folder."""
    made = 0
    base_depth = len(source.parts)
    for folder, names, files in os.walk(source):
        names[:] = [n for n in names if not n.startswith(".") and n not in SKIP_DIRS]
        if len(Path(folder).parts) - base_depth >= MIRROR_DEPTH:
            names[:] = []
        if folder != str(source) and any(f.lower().endswith(EXTENSIONS) for f in files):
            (out / Path(folder).relative_to(source)).mkdir(parents=True, exist_ok=True)
            made += 1
            if made >= MIRROR_DIRS_MAX:
                return


def _inputs(out: Path, job: str, cwd: Path) -> list[list]:
    """The user's files this build read (from the .fls record): [path, mtime_ns, size]."""
    cache = str(cache_dir())
    seen: dict[str, list] = {}
    try:
        lines = (out / f"{job}.fls").read_text(errors="replace").splitlines()
    except OSError:
        return []
    for line in lines:
        if not line.startswith("INPUT "):
            continue
        path = os.path.normpath(os.path.join(cwd, line[6:].strip()))
        if path in seen or path.startswith((cache, "/usr/", "/etc/", "/var/", "/opt/")):
            continue
        if "/texmf" in path or "/.texlive" in path:
            continue
        try:
            st = os.stat(path)
        except OSError:
            continue
        seen[path] = [path, st.st_mtime_ns, st.st_size]
        if len(seen) >= 2000:
            break
    return list(seen.values())


def _fresh(saved: dict, root: Path, engine: str) -> bool:
    if saved.get("engine") != engine or not saved.get("inputs"):
        return False
    listed = False
    for path, mtime, size in saved["inputs"]:
        try:
            st = os.stat(path)
        except OSError:
            return False
        if st.st_mtime_ns != mtime or st.st_size != size:
            return False
        listed = listed or path == str(root)
    return listed


def _issues(log: str, cwd: Path) -> tuple[list[dict], list[dict]]:
    errors: list[dict] = []
    warnings: list[dict] = []
    lines = log.splitlines()
    for index, line in enumerate(lines):
        match = _ERROR_LINE.match(line)
        if match and len(errors) < ISSUES_MAX:
            text = match.group("text").strip()
            # "Undefined control sequence." names the command on the next line that starts with l.<n>
            for more in lines[index + 1 : index + 6]:
                if more.startswith("l."):
                    shown = more.split(" ", 1)[1].strip() if " " in more else ""
                    if shown:
                        text = f"{text} {shown[-80:]}"
                    break
            errors.append(
                {
                    "file": os.path.normpath(os.path.join(cwd, match.group("file"))),
                    "line": int(match.group("line")),
                    "text": text[:400],
                }
            )
            continue
        if line.startswith("! ") and len(errors) < ISSUES_MAX:
            number = 0
            for more in lines[index + 1 : index + 12]:
                found = re.match(r"l\.(\d+)", more)
                if found:
                    number = int(found.group(1))
                    break
            errors.append({"file": "", "line": number, "text": line[2:].strip()[:400]})
            continue
        match = _WARNING.match(line)
        if match and len(warnings) < ISSUES_MAX:
            text = match.group(3)
            for more in lines[index + 1 : index + 5]:
                if not more.strip():
                    break
                text += " " + re.sub(r"^\(\S+\)\s+", "", more).strip()
            number = _INPUT_LINE.search(text)
            package = match.group(1) or match.group(2) or ""
            warnings.append(
                {
                    "file": "",
                    "line": int(number.group(1)) if number else 0,
                    "text": (f"{package}: " if package else "") + text.strip()[:400],
                }
            )
    return errors, warnings


def _digest(file: Path) -> str:
    try:
        return hashlib.sha256(file.read_bytes()).hexdigest()
    except OSError:
        return ""


def _prune() -> None:
    limit = time.time() - BUILD_KEEP_DAYS * 86400
    try:
        for folder in cache_dir().iterdir():
            if (
                folder.is_dir()
                and not folder.is_symlink()
                and folder.stat().st_mtime < limit
            ):
                shutil.rmtree(folder, ignore_errors=True)
    except OSError:
        pass


def _keep_last(out: Path, job: str) -> bool:
    """A PDF that was produced becomes last.pdf (with its SyncTeX data), in one step each."""
    pdf = out / f"{job}.pdf"
    try:
        if pdf.stat().st_size <= 0:
            return False
    except OSError:
        return False
    for name, kept in (
        (f"{job}.pdf", "last.pdf"),
        (f"{job}.synctex.gz", "last.synctex.gz"),
    ):
        source = out / name
        target = out / kept
        if not source.exists():
            target.unlink(missing_ok=True)
            continue
        temp = out / f".{kept}.{os.getpid()}.tmp"
        shutil.copyfile(source, temp)
        os.replace(temp, target)
    return True


async def build(path: str, force: bool = False) -> dict:
    """Builds the document `path` belongs to. Returns what happened; the pages are read through pdf_service."""
    file = _source(path)
    root = await asyncio.to_thread(root_of, file)
    text = await asyncio.to_thread(_read, root)
    engine = engine_of(text)
    out = _build_dir(root)
    job = root.stem
    cwd = root.parent
    lock = _locks.setdefault(str(out), asyncio.Lock())
    async with lock:
        saved = _load(out)
        if not force and saved and await asyncio.to_thread(_fresh, saved, root, engine):
            return _answer(saved, root, out, cached=True)
        async with _slots:
            started = time.monotonic()
            out.mkdir(parents=True, exist_ok=True, mode=0o700)
            await asyncio.to_thread(_mirror_folders, cwd, out)
            env = _env(out)
            command = [
                shutil.which(engine) or engine,
                "-interaction=nonstopmode",
                "-file-line-error",
                "-no-shell-escape",
                "-synctex=1",
                "-recorder",
                f"-output-directory={out}",
                root.name,
            ]
            (out / f"{job}.pdf").unlink(missing_ok=True)
            runs = 0
            note = ""
            log = ""
            try:
                bbl = out / f"{job}.bbl"
                bib_done = False
                while runs < MAX_RUNS:
                    await _run(command, cwd, env, RUN_TIMEOUT)
                    runs += 1
                    log = await asyncio.to_thread(_log, out, job)
                    if "Fatal error occurred" in log or "Emergency stop" in log:
                        break
                    again = bool(_RERUN.search(log))
                    if not bib_done:
                        bib_done = True
                        before = _digest(bbl)
                        note = await _bibliography(out, job, cwd, env)
                        again = again or _digest(bbl) != before
                    if not again:
                        break
            except TimeoutError:
                note = _(
                    "컴파일이 {seconds}초 안에 끝나지 않아 멈췄습니다.",
                    seconds=RUN_TIMEOUT,
                )
                log = await asyncio.to_thread(_log, out, job)
            produced = await asyncio.to_thread(_keep_last, out, job)
            errors, warnings = _issues(log, cwd)
            if note:
                (errors if not produced else warnings).insert(
                    0, {"file": "", "line": 0, "text": note}
                )
            if not produced and not errors:
                errors.append(
                    {
                        "file": "",
                        "line": 0,
                        "text": _(
                            "PDF 가 만들어지지 않았습니다. 로그를 확인해 주십시오."
                        ),
                    }
                )
            saved = {
                "engine": engine,
                "runs": runs,
                "seconds": round(time.monotonic() - started, 1),
                "produced": produced,
                "errors": errors,
                "warnings": warnings,
                "log": log[-LOG_TAIL:],
                "inputs": await asyncio.to_thread(_inputs, out, job, cwd),
                "built": time.time(),
            }
            await asyncio.to_thread(_store, out, saved)
            await asyncio.to_thread(_prune)
            logger.info(
                "LaTeX build · %s · %s · %s run(s) · %s error(s)",
                root.name,
                engine,
                runs,
                len(errors),
            )
            return _answer(saved, root, out, cached=False)


async def _bibliography(out: Path, job: str, cwd: Path, env: dict[str, str]) -> str:
    """bibtex (or biber for biblatex) when the document asks for one. Returns a note when it could not run."""
    try:
        aux = (out / f"{job}.aux").read_text(errors="replace")
    except OSError:
        return ""
    paths = {**env, "BIBINPUTS": f"{cwd}:", "BSTINPUTS": f"{cwd}:", "openout_any": "p"}
    try:
        if (out / f"{job}.bcf").exists():
            biber = shutil.which("biber")
            if not biber:
                return _(
                    "이 문서는 biber 가 필요한데 서버에 설치되어 있지 않아 참고문헌을 만들지 못했습니다."
                )
            await _run(
                [
                    biber,
                    "--input-directory",
                    str(cwd),
                    "--output-directory",
                    str(out),
                    job,
                ],
                out,
                paths,
                RUN_TIMEOUT,
            )
        elif "\\bibdata" in aux and "\\citation" in aux:
            bibtex = shutil.which("bibtex")
            if not bibtex:
                return _("서버에 bibtex 가 없어 참고문헌을 만들지 못했습니다.")
            await _run([bibtex, job], out, paths, RUN_TIMEOUT)
    except TimeoutError:
        return _("참고문헌 처리가 시간 안에 끝나지 않았습니다.")
    return ""


def _log(out: Path, job: str) -> str:
    try:
        return (out / f"{job}.log").read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def _load(out: Path) -> dict:
    try:
        saved = json.loads((out / "result.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return saved if isinstance(saved, dict) else {}


def _store(out: Path, saved: dict) -> None:
    temp = out / f".result.{os.getpid()}.tmp"
    temp.write_text(json.dumps(saved, ensure_ascii=False), encoding="utf-8")
    os.replace(temp, out / "result.json")


def _answer(saved: dict, root: Path, out: Path, cached: bool) -> dict:
    has_pdf = (out / "last.pdf").is_file()
    return {
        "root": str(root),
        "engine": saved.get("engine", ""),
        "runs": saved.get("runs", 0),
        "seconds": saved.get("seconds", 0),
        "cached": cached,
        "pdf": has_pdf,
        "stale": has_pdf
        and not saved.get("produced"),  # the pages shown are from an earlier build
        "errors": saved.get("errors", []),
        "warnings": saved.get("warnings", []),
        "log": saved.get("log", ""),
    }


def pdf_of(file: Path) -> Path:
    """The last PDF built for the document `file` belongs to."""
    pdf = _build_dir(root_of(file)) / "last.pdf"
    if not pdf.is_file():
        raise FsError(_("아직 만들어진 PDF 가 없습니다. 먼저 컴파일해 주십시오."))
    return pdf


def pdf_name(path: str) -> tuple[Path, str]:
    """(the built PDF, the name it is downloaded as)."""
    file = _source(path)
    root = root_of(file)
    pdf = _build_dir(root) / "last.pdf"
    if not pdf.is_file():
        raise FsError(_("아직 만들어진 PDF 가 없습니다. 먼저 컴파일해 주십시오."))
    return pdf, f"{root.stem}.pdf"


def save_pdf(path: str) -> str:
    """Copies the built PDF next to the main file (main.tex → main.pdf), replacing an older one."""
    pdf, name = pdf_name(path)
    root = root_of(_source(path))
    target = resolve(str(root.parent / name), must_exist=False)
    if target.is_dir() or target.is_symlink():
        raise FsError(_("같은 이름의 폴더나 링크가 있어 저장하지 못했습니다."))
    temp = target.with_name(f".{target.name}.{os.getpid()}.tmp")
    try:
        shutil.copyfile(pdf, temp)
        os.replace(temp, target)
    finally:
        temp.unlink(missing_ok=True)
    return str(target)


# ── SyncTeX: a place on a page ↔ a line of the source ─────────────────────────
async def _synctex(*args: str) -> str:
    synctex = shutil.which("synctex")
    if not synctex:
        raise FsError(_("서버에 synctex 가 없어 위치를 찾을 수 없습니다."))
    process = await asyncio.create_subprocess_exec(
        synctex,
        *args,
        stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
    )
    try:
        out, _err = await asyncio.wait_for(process.communicate(), 15)
    except TimeoutError as error:
        process.kill()
        await process.wait()
        raise FsError(_("위치를 찾는 데 시간이 너무 오래 걸립니다.")) from error
    return out.decode(errors="replace")


def _sync_ready(file: Path) -> tuple[Path, Path]:
    root = root_of(file)
    pdf = _build_dir(root) / "last.pdf"
    data = pdf.with_name("last.synctex.gz")
    if not pdf.is_file() or not data.is_file():
        raise FsError(_("위치 정보가 없습니다. 다시 컴파일해 주십시오."))
    return root, pdf


def _sync_inputs(pdf: Path) -> list[str]:
    try:
        with gzip.open(
            pdf.with_name("last.synctex.gz"), "rt", errors="replace"
        ) as handle:
            names = []
            for line in handle:
                if line.startswith("Input:"):
                    names.append(line.split(":", 2)[2].strip())
                elif line.startswith("Content:"):
                    break
            return names
    except (OSError, EOFError):
        return []


async def to_source(path: str, page: int, x: float, y: float) -> dict:
    """A point on a page (pt from the top left) → {file, line} of the source."""
    file = _source(path)
    _root, pdf = await asyncio.to_thread(_sync_ready, file)
    out = await _synctex("edit", "-o", f"{page}:{x:.2f}:{y:.2f}:{pdf}")
    name = re.search(r"^Input:(.+)$", out, re.MULTILINE)
    line = re.search(r"^Line:(\d+)$", out, re.MULTILINE)
    if not name or not line:
        raise FsError(_("이 위치에 해당하는 소스 줄을 찾지 못했습니다."))
    source = os.path.normpath(name.group(1).strip())
    try:
        source = str(resolve(source))
    except FsError as error:
        raise FsError(_("이 위치의 소스 파일은 열 수 없는 곳에 있습니다.")) from error
    return {"file": source, "line": int(line.group(1))}


async def to_page(path: str, line: int) -> dict:
    """A line of `path` → where it is on the pages: {page, x, y, width, height} in pt from the top left."""
    file = _source(path)
    _root, pdf = await asyncio.to_thread(_sync_ready, file)
    # the name has to be spelled the way the build recorded it (…/./main.tex)
    recorded = await asyncio.to_thread(_sync_inputs, pdf)
    wanted = str(file)
    name = next((n for n in recorded if os.path.normpath(n) == wanted), wanted)
    out = await _synctex("view", "-i", f"{line}:0:{name}", "-o", str(pdf))
    block = re.search(
        r"^Page:(\d+)\s+x:[-\d.]+\s+y:[-\d.]+\s+h:([-\d.]+)\s+v:([-\d.]+)\s+W:([-\d.]+)\s+H:([-\d.]+)",
        out,
        re.MULTILINE,
    )
    if not block:
        raise FsError(_("이 줄이 PDF 의 어디인지 찾지 못했습니다."))
    page, h, v, width, height = block.groups()
    return {
        "page": int(page),
        "x": float(h),
        "y": float(v) - float(height),
        "width": float(width),
        "height": float(height),
    }
