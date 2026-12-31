from __future__ import annotations

import json
from pathlib import Path
from typing import Any

BASE = Path(__file__).resolve().parent


def _read_json(path: Path) -> Any:
    # utf-8-sig tolerates BOM from Windows writers
    return json.loads(path.read_text(encoding="utf-8-sig"))


def load_checklist(project_type: str) -> dict[str, Any]:
    path = BASE / "checklists" / "web.v1.json"
    data = _read_json(path)
    slots = [s for s in data.get("slots", []) if project_type in s.get("project_types", [])]
    slots.sort(key=lambda s: s.get("order", 999))
    return {"version": data.get("version", "web.v1"), "slots": slots}


def load_vague_terms() -> dict[str, Any]:
    path = BASE / "lexicons" / "vague_terms.v1.json"
    return _read_json(path)


def load_prompt(name: str) -> str:
    path = BASE / "prompts" / name
    return path.read_text(encoding="utf-8-sig").strip()
