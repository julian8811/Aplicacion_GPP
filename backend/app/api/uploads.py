"""Authenticated file uploads to Supabase Storage."""
import os
import re
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request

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


def _normalize_signed_url(signed) -> Optional[str]:
    if isinstance(signed, dict):
        for key in ("signedURL", "signedUrl", "signed_url", "url"):
            candidate = signed.get(key)
            if isinstance(candidate, str) and candidate.strip():
                return candidate
        return None
    if isinstance(signed, str) and signed.strip():
        return signed
    return None


def _signed_url_ttl(settings) -> int:
    try:
        ttl = int(getattr(settings, "upload_signed_url_ttl", 300))
    except (TypeError, ValueError):
        ttl = 300
    return max(30, min(3600, ttl))


def _create_signed_url(bucket_api, storage, path: str, ttl: int) -> str:
    create = getattr(bucket_api, "create_signed_url", None)
    if not callable(create):
        create = getattr(storage, "create_signed_url", None)
    if not callable(create):
        raise ValueError("Signed URL not available")
    signed = create(path, ttl)
    url = _normalize_signed_url(signed)
    if not url:
        raise ValueError("Invalid signed URL")
    return url


def _validate_owned_path(user_id: str, path: str) -> str:
    """Validate an uploaded object path and ensure it belongs to user_id."""
    if (
        not isinstance(path, str)
        or not path
        or path.startswith("/")
        or "\\" in path
        or "\x00" in path
        or ".." in path
    ):
        raise HTTPException(status_code=404, detail="File not found")
    parts = path.split("/")
    if len(parts) != 3:
        raise HTTPException(status_code=404, detail="File not found")
    owner, folder, filename = parts
    if owner != str(user_id) or not FOLDER_PATTERN.fullmatch(folder):
        raise HTTPException(status_code=404, detail="File not found")
    match = re.fullmatch(r"([a-f0-9]{32})\.([a-z0-9]+)", filename)
    if not match or match.group(2) not in ALLOWED_CONTENT_TYPES:
        raise HTTPException(status_code=404, detail="File not found")
    return path


@router.get("/signed-url")
async def get_signed_url(
    path: str = Query(...),
    user: dict = Depends(get_current_user),
):
    """Issue a short-lived signed URL for an owned private Storage object."""
    safe_path = _validate_owned_path(user["id"], path)
    try:
        settings = get_settings()
        bucket = settings.supabase_storage_bucket
        if not bucket:
            raise ValueError("Storage bucket not configured")
        ttl = _signed_url_ttl(settings)
        storage = get_db().storage
        bucket_api = storage.from_(bucket)
        url = _create_signed_url(bucket_api, storage, safe_path, ttl)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=503, detail="Storage unavailable")
    return {"path": safe_path, "url": url, "bucket": bucket, "expires_in": ttl}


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

    # Bounded read: never buffer more than the size limit plus one byte.
    content = await file.read(MAX_FILE_SIZE + 1)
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
        ttl = _signed_url_ttl(settings)
        storage = get_db().storage
        bucket_api = storage.from_(bucket)
        bucket_api.upload(path, content, {"content-type": content_type})
        url = _create_signed_url(bucket_api, storage, path, ttl)
    except Exception:
        raise HTTPException(status_code=503, detail="Storage unavailable")

    return {
        "path": path,
        "url": url,
        "bucket": bucket,
        "filename": safe_name,
        "content_type": content_type,
        "size": len(content),
        "expires_in": ttl,
    }
