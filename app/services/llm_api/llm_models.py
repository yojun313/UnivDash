"""The models each provider really offers right now, for the model lists of the API and its admin page.

Nothing here is a fixed list. Each provider is asked the way its own CLI learns its models:

- Claude: the catalog Claude Code downloads for the signed-in account (~/.claude/cache/model-catalog/
  <account uuid>-…-cc.json). It is per account, so a model the plan cannot use (marked disabled) is left out.
- Codex: the list the Codex CLI downloads (~/.codex/models_cache.json), only the models it shows in its picker.
- Gemini: `agy models` (run and kept by gemini_service).

The files are only read. No token is used or refreshed here.
"""

import json
import re
from datetime import datetime
from pathlib import Path

MODEL_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:\[\]@+-]{0,79}$")
UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
FILE_MAX = 4 * 1024 * 1024
NAME_MAX = 80
# what the Claude CLI accepts as --model when no catalog has been downloaded yet
CLAUDE_ALIASES = ("fable", "opus", "sonnet", "haiku")


def _read(path: Path) -> dict | None:
    try:
        if not path.is_file() or path.stat().st_size > FILE_MAX:
            return None
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _entry(model_id, name) -> dict | None:
    if not isinstance(model_id, str) or not MODEL_RE.match(model_id):
        return None
    label = name.strip()[:NAME_MAX] if isinstance(name, str) else ""
    return {"id": model_id, "name": label or model_id}


def _claude_catalogs(folder: Path, uuids: list[str]) -> list[dict]:
    """The newest catalog of each given account; with none of them found, the newest catalog there is."""
    try:
        files = [p for p in folder.glob("*-cc.json") if p.is_file()]
    except OSError:
        return []
    loaded = []
    for path in files:
        data = _read(path)
        catalog = data.get("catalog") if data else None
        config = catalog.get("config") if isinstance(catalog, dict) else None
        if not isinstance(config, dict) or not isinstance(config.get("models"), list):
            continue
        fetched = data.get("fetchedAt")
        loaded.append(
            {
                "account": path.name[:36],
                "fetched": fetched / 1000 if isinstance(fetched, (int, float)) else 0.0,
                "config": config,
            }
        )
    loaded.sort(key=lambda item: item["fetched"], reverse=True)
    picked = []
    for uuid in uuids:
        if UUID_RE.match(uuid or ""):
            match = next((item for item in loaded if item["account"] == uuid), None)
            if match and match not in picked:
                picked.append(match)
    return picked or loaded[:1]


def claude_models(root: Path, uuids: list[str]) -> dict:
    """{"models": [{"id", "name"}], "fetched": epoch seconds · 0 when there is no catalog}.

    uuids: the Anthropic account uuids whose models count (the accounts the API may use)."""
    catalogs = _claude_catalogs(root / "cache" / "model-catalog", uuids)
    if not catalogs:
        return {
            "models": [{"id": a, "name": a.capitalize()} for a in CLAUDE_ALIASES],
            "fetched": 0.0,
        }
    full: list[dict] = []
    aliases: list[dict] = []
    for item in catalogs:
        config = item["config"]
        usable = {}
        for model in config["models"]:
            if not isinstance(model, dict) or model.get("disabled"):
                continue
            entry = _entry(model.get("id"), model.get("name"))
            if entry:
                usable[entry["id"]] = entry
        targets = config.get("provider_alias_targets")
        for alias, target in targets.items() if isinstance(targets, dict) else []:
            model_id = target.get("default") if isinstance(target, dict) else None
            if (
                model_id in usable
                and isinstance(alias, str)
                and MODEL_RE.match(alias)
                and all(a["id"] != alias for a in aliases)
            ):
                aliases.append({"id": alias, "name": usable[model_id]["name"]})
        full += [m for m in usable.values() if all(m["id"] != f["id"] for f in full)]
    # in the order the catalog lists the models (its own picker order)
    order = [m["name"] for m in full]
    aliases.sort(key=lambda a: order.index(a["name"]) if a["name"] in order else 999)
    return {
        "models": aliases + full,
        "fetched": max(item["fetched"] for item in catalogs),
    }


def codex_models(home: Path) -> dict:
    data = _read(home / "models_cache.json")
    rows = data.get("models") if data else None
    found = []
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict) or row.get("visibility") != "list":
            continue
        entry = _entry(row.get("slug"), row.get("display_name"))
        if entry:
            priority = row.get("priority")
            found.append((priority if isinstance(priority, int) else 999, entry))
    fetched = 0.0
    stamp = data.get("fetched_at") if data else None
    if isinstance(stamp, str):
        try:
            # nanoseconds → microseconds, which is what fromisoformat reads
            text = re.sub(r"(\.\d{6})\d+", r"\1", stamp).replace("Z", "+00:00")
            fetched = datetime.fromisoformat(text).timestamp()
        except ValueError:
            fetched = 0.0
    found.sort(key=lambda pair: pair[0])
    return {"models": [entry for _priority, entry in found], "fetched": fetched}


def gemini_models(refresh: bool = False) -> dict:
    from app.services.accounts import gemini_service

    found = []
    for model in gemini_service.models(refresh=refresh):
        entry = _entry(model.get("id"), model.get("name"))
        if entry:
            found.append(entry)
    return {"models": found, "fetched": gemini_service.models_fetched()}
