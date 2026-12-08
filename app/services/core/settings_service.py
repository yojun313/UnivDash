"""Server settings (values changed in the Settings window): maximum upload size, attachment retention, maximum viewer · edit size, maximum folder download size, site name, automatic update.

- Saved to settings.json (mode 600) in the data folder. A missing value falls back to the environment variable, then the default.
- Out-of-range values are not saved (pydantic validation). On read, the file is not re-read while its modification time is unchanged.
"""

import json
import os
import secrets
import threading
from pathlib import Path

from pydantic import BaseModel, Field, field_validator

from app.paths import data_dir

# The browser sends large files in 32MB pieces (chunk_upload), so the proxy's request size limit does not matter.
# Only an upper bound for validation is kept (1TB). In practice the server's free disk space is also checked on upload.
UPLOAD_MAX_MB_LIMIT = 1024 * 1024
# Folder download · folder share: the zip is first written to a file on the server's disk, so the folder size
# is capped (default 4GB). The free disk space is checked as well when the zip is made.
ZIP_MAX_GB_DEFAULT = 4
ZIP_MAX_GB_LIMIT = 1024


# The name shown as the site's title: header · browser tab · login page · home-screen app · notifications
SITE_NAME_DEFAULT = "UnivDash"
SITE_NAME_MAX = 40

# Self update (app/services/core/self_update.py): how often the repository is checked
AUTO_UPDATE_HOURS_DEFAULT = 1
AUTO_UPDATE_HOURS_MAX = 7 * 24
AUTO_UPDATE_HOURS_MIN = 1 / 6  # every 10 minutes at the most (one git fetch each time)


def clean_site_name(value: object) -> str:
    """One line without control characters. Empty → the default name. ValueError when too long."""
    text = "".join(ch for ch in str(value or "") if ch.isprintable() or ch == " ")
    text = " ".join(text.split())
    if len(text) > SITE_NAME_MAX:
        raise ValueError("site name too long")
    return text or SITE_NAME_DEFAULT


def _env_site_name() -> str:
    try:
        return clean_site_name(os.getenv("UNIVDASH_SITE_NAME", "")[: SITE_NAME_MAX * 4])
    except ValueError:
        return SITE_NAME_DEFAULT


def _env_float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, default))
    except ValueError:
        return default


class ServerSettings(BaseModel):
    upload_max_mb: int = Field(
        ge=1, le=UPLOAD_MAX_MB_LIMIT
    )  # maximum per file for attachments · file explorer uploads
    upload_ttl_days: float = Field(
        ge=0.5, le=30
    )  # how long prompt attachment originals are kept
    viewer_max_mb: int = Field(
        ge=1, le=20
    )  # maximum size opened as text in the file viewer
    edit_max_mb: int = Field(ge=1, le=50)  # maximum size the editor can save
    zip_max_gb: int = Field(
        ge=1, le=ZIP_MAX_GB_LIMIT
    )  # maximum folder size (before compression) for a folder download · folder share
    site_name: str = SITE_NAME_DEFAULT  # shown instead of "UnivDash" as the site's name

    auto_update: bool = (
        False  # fetch UnivDash's own repository and move to new versions
    )
    auto_update_hours: float = Field(
        default=AUTO_UPDATE_HOURS_DEFAULT,
        ge=AUTO_UPDATE_HOURS_MIN,
        le=AUTO_UPDATE_HOURS_MAX,
    )  # hours between checks; below 1 means minutes (1/6 = 10 minutes, 0.5 = 30 minutes)

    @field_validator("site_name", mode="before")
    @classmethod
    def _site_name(cls, value: object) -> str:
        return clean_site_name(value)


def defaults() -> ServerSettings:
    return ServerSettings(
        upload_max_mb=int(
            min(UPLOAD_MAX_MB_LIMIT, max(1, _env_float("UNIVDASH_UPLOAD_MAX_MB", 50)))
        ),
        upload_ttl_days=min(30, max(0.5, _env_float("UNIVDASH_UPLOAD_TTL_DAYS", 1))),
        viewer_max_mb=2,
        edit_max_mb=5,
        zip_max_gb=int(
            min(
                ZIP_MAX_GB_LIMIT,
                max(1, _env_float("UNIVDASH_ZIP_MAX_GB", ZIP_MAX_GB_DEFAULT)),
            )
        ),
        site_name=_env_site_name(),
        auto_update=os.getenv("UNIVDASH_AUTO_UPDATE", "").strip().lower()
        in {"1", "true", "yes", "on"},
        auto_update_hours=min(
            AUTO_UPDATE_HOURS_MAX,
            max(
                AUTO_UPDATE_HOURS_MIN,
                _env_float("UNIVDASH_AUTO_UPDATE_HOURS", AUTO_UPDATE_HOURS_DEFAULT),
            ),
        ),
    )


_lock = threading.Lock()  # for the cache
_write_lock = threading.Lock()
_cache: tuple[float, ServerSettings] | None = None


def _path() -> Path:
    return data_dir() / "settings.json"


def get() -> ServerSettings:
    global _cache
    path = _path()
    try:
        mtime = path.stat().st_mtime
    except OSError:
        return defaults()
    with _lock:
        if _cache and _cache[0] == mtime:
            return _cache[1]
    base = defaults().model_dump()
    try:
        saved = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(saved, dict):
            base.update({k: v for k, v in saved.items() if k in base})
        value = ServerSettings(**base)
    except (OSError, ValueError):
        value = defaults()
    with _lock:
        _cache = (mtime, value)
    return value


def update(changes: dict) -> ServerSettings:
    """Takes only the changed values, validates them and saves. ValueError when out of range."""
    with _write_lock:  # so neither change is lost when two requests write at once
        value = ServerSettings(
            **{**get().model_dump(), **changes}
        )  # range check (ValidationError is a ValueError)
        path = _path()
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(f".settings.{secrets.token_hex(4)}.tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(value.model_dump(), handle, ensure_ascii=False, indent=2)
        os.replace(tmp, path)
    return get()


def site_name() -> str:
    return get().site_name


def upload_max_bytes() -> int:
    return get().upload_max_mb * 1024 * 1024


def upload_ttl_seconds() -> float:
    return get().upload_ttl_days * 86400


def viewer_max_bytes() -> int:
    return get().viewer_max_mb * 1024 * 1024


def edit_max_bytes() -> int:
    return get().edit_max_mb * 1024 * 1024


def zip_max_bytes() -> int:
    return get().zip_max_gb * 1024 * 1024 * 1024
