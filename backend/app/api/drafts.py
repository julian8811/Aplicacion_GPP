import os
import json
import re
from datetime import datetime
from fastapi import APIRouter, HTTPException, Depends
from fastapi.responses import FileResponse
from pydantic import BaseModel
from typing import Optional, Dict
import uuid
from app.core.dependencies import get_current_user

router = APIRouter(prefix="/drafts", tags=["drafts"])

# Drafts directory relative to backend root
DRAFTS_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "drafts")

_SAFE_COMPONENT_RE = re.compile(r"[^A-Za-z0-9_-]")
_SAFE_FILENAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]*\.json$")


def _ensure_drafts_dir():
    """Ensure root drafts directory exists."""
    os.makedirs(DRAFTS_DIR, exist_ok=True)


def _user_drafts_dir(user_id) -> str:
    """Return (and create) the per-user drafts directory."""
    _ensure_drafts_dir()
    safe_id = _SAFE_COMPONENT_RE.sub("_", str(user_id or "unknown")).strip("_") or "unknown"
    directory = os.path.join(DRAFTS_DIR, safe_id)
    os.makedirs(directory, exist_ok=True)
    return directory


def _validate_filename(filename: str) -> str:
    """Reject traversal and non-draft filenames."""
    if (
        not filename
        or ".." in filename
        or "/" in filename
        or "\\" in filename
        or "\x00" in filename
        or filename != os.path.basename(filename)
        or not _SAFE_FILENAME_RE.match(filename)
    ):
        raise HTTPException(status_code=400, detail="Invalid filename")
    return filename


def _safe_join(directory: str, filename: str) -> str:
    directory_real = os.path.realpath(directory)
    candidate = os.path.realpath(os.path.join(directory_real, filename))
    try:
        inside = os.path.commonpath([directory_real, candidate]) == directory_real
    except ValueError:
        inside = False
    if not inside:
        raise HTTPException(status_code=400, detail="Invalid filename")
    return candidate


class DraftSave(BaseModel):
    pa_values: Optional[Dict[str, Dict[str, int]]] = {}
    po_values: Optional[Dict[str, Dict[str, int]]] = {}
    fecha: Optional[str] = None
    establecimiento: Optional[str] = ""


@router.post("")
async def save_draft(data: DraftSave, user: dict = Depends(get_current_user)):
    """
    Save evaluation draft as a JSON file scoped to the current user.

    Request body:
    {
        "pa_values": {...},
        "po_values": {...},
        "fecha": "ISO date string",
        "establecimiento": "optional name"
    }
    """
    user_dir = _user_drafts_dir(user["id"])

    # Generate filename with timestamp
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    unique_id = str(uuid.uuid4())[:8]
    filename = f"draft_{timestamp}_{unique_id}.json"
    filepath = _safe_join(user_dir, filename)

    # Add metadata
    draft_data = {
        "fecha_guardado": datetime.now().isoformat(),
        "pa_values": data.pa_values or {},
        "po_values": data.po_values or {},
        "fecha": data.fecha,
        "establecimiento": data.establecimiento or "",
    }

    with open(filepath, "w", encoding="utf-8") as f:
        json.dump(draft_data, f, indent=2, ensure_ascii=False)

    return {"filename": filename}


@router.get("/{filename}")
async def load_draft(filename: str, user: dict = Depends(get_current_user)):
    """
    Load a draft file by filename from the current user's drafts directory.

    Returns the draft JSON data including pa_values, po_values, and metadata.
    """
    _validate_filename(filename)
    user_dir = _user_drafts_dir(user["id"])
    filepath = _safe_join(user_dir, filename)

    if not os.path.exists(filepath):
        raise HTTPException(status_code=404, detail="Draft not found")

    try:
        with open(filepath, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data
    except json.JSONDecodeError:
        raise HTTPException(status_code=400, detail="Invalid JSON file")


@router.get("")
async def list_drafts(user: dict = Depends(get_current_user)):
    """List draft files belonging to the current user."""
    user_dir = _user_drafts_dir(user["id"])

    files = []
    for filename in os.listdir(user_dir):
        if not filename.endswith(".json") or not _SAFE_FILENAME_RE.match(filename):
            continue
        filepath = os.path.join(user_dir, filename)
        if not os.path.isfile(filepath):
            continue
        stat = os.stat(filepath)
        files.append({
            "filename": filename,
            "created": datetime.fromtimestamp(stat.st_ctime).isoformat(),
            "modified": datetime.fromtimestamp(stat.st_mtime).isoformat(),
        })

    return sorted(files, key=lambda x: x["modified"], reverse=True)
