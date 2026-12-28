"""Authenticated file uploads to Supabase Storage."""
import os
import re
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request

from app.config import get_settings
from app.core.dependencies import get_current_user
from app.core.supabase import get_db

router = APIRouter(prefix="/uploads", tags=["uploads"])

MAX_FILE_SIZE = 5 * 1024 * 1024

FOLDER_PATTERN = re.compile(r"^[a-z0-9_-]{1,30}$")

ALLOWED_CONTENT_TYPES = {
    "pdf": "application/pdf",
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "webp": "image/webp",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "xls": "application/vnd.ms-excel",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "doc": "application/msword",
    "csv": "text/csv",
    "txt": "text/plain",
}

FALLBACK_FILENAME = "file"


def _safe_filename(filename: Optional[str]) -> str:
    base = os.path.basename((filename or "").replace("\\", "/")).strip()
    if not base or base in (".", ".."):
        return FALLBACK_FILENAME
    return base


def _normalize_public_url(public) -> Optional[str]:
    if isinstance(public, dict):
        public = public.get("publicUrl")
    if isinstance(public, str) and public.strip():
        return public
    return None


@router.post("")
async def upload_file(
    request: Request,
    user: dict = Depends(get_current_user),
):
    """Upload an allowed file to Supabase Storage under the current user path."""
    form = await request.form()
    file = form.get("file")
    if file is None or not hasattr(file, "filename") or not hasattr(file, "read"):
        raise HTTPException(status_code=422, detail="File is required")

    # Read the raw field so an explicitly empty folder is rejected instead of
    # being silently replaced by the "general" default.
    raw_folder = form.get("folder")
    if raw_folder is None:
        folder = "general"
    elif isinstance(raw_folder, str):
        folder = raw_folder
    else:
        raise HTTPException(status_code=422, detail="Invalid folder")
    if not FOLDER_PATTERN.fullmatch(folder):
        raise HTTPException(status_code=422, detail="Invalid folder")

    safe_name = _safe_filename(file.filename)
    ext = os.path.splitext(safe_name)[1].lstrip(".").lower()
    content_type = ALLOWED_CONTENT_TYPES.get(ext)
    if content_type is None:
        raise HTTPException(status_code=422, detail="Unsupported file type")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=422, detail="File is empty")
    if len(content) > MAX_FILE_SIZE:
        raise HTTPException(status_code=413, detail="File too large")

    path = f"{user['id']}/{folder}/{uuid.uuid4().hex}.{ext}"

    try:
        settings = get_settings()
        bucket = settings.supabase_storage_bucket
        if not bucket:
            raise ValueError("Storage bucket not configured")
        storage = get_db().storage
        bucket_api = storage.from_(bucket)
        bucket_api.upload(path, content, {"content-type": content_type})
        get_public_url = getattr(bucket_api, "get_public_url", None)
        if not callable(get_public_url):
            get_public_url = getattr(storage, "get_public_url", None)
        if not callable(get_public_url):
            raise ValueError("Public URL not available")
        public = get_public_url(path)
        url = _normalize_public_url(public)
        if not url:
            raise ValueError("Invalid public URL")
    except Exception:
        raise HTTPException(status_code=503, detail="Storage unavailable")

    return {
        "path": path,
        "url": url,
        "bucket": bucket,
        "filename": safe_name,
        "content_type": content_type,
        "size": len(content),
    }
