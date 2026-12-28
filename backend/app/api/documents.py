import re
from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator, model_validator

from app.api._ownership import ensure_owned
from app.core.dependencies import get_current_user
from app.core.supabase import get_db
from app.webhooks import dispatch_event

router = APIRouter(prefix="/documents", tags=["documents"])
ack_router = APIRouter(tags=["documents"])

DocType = Literal["procedimiento", "politica", "formato", "registro", "instructivo"]
DocStatus = Literal["borrador", "en_revision", "vigente", "obsoleto"]

_VERSION_PATTERN = re.compile(r"^(\d+)\.(\d+)$")


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _acknowledgment_count(supabase, owner_id: str, document_id: str) -> int:
    response = (
        supabase.table("document_acknowledgments")
        .select("document_id")
        .eq("document_id", document_id)
        .eq("owner_id", owner_id)
        .execute()
    )
    return len(response.data or [])


def _acknowledgment_counts(supabase, owner_id: str) -> dict:
    response = (
        supabase.table("document_acknowledgments")
        .select("document_id")
        .eq("owner_id", owner_id)
        .execute()
    )
    counts = {}
    for row in response.data or []:
        doc_id = row.get("document_id")
        if doc_id:
            counts[doc_id] = counts.get(doc_id, 0) + 1
    return counts


def _next_version(version: Optional[str]) -> str:
    text = version or ""
    match = _VERSION_PATTERN.match(text)
    if match:
        return f"{match.group(1)}.{int(match.group(2)) + 1}"
    return f"{text}.1"


def _obsolete_siblings(supabase, owner_id: str, code: Optional[str], exclude_id: str):
    response = (
        supabase.table("documents")
        .select("*")
        .eq("owner_id", owner_id)
        .eq("code", code)
        .execute()
    )
    for row in response.data:
        if row.get("id") != exclude_id:
            supabase.table("documents").update({"status": "obsoleto"}).eq(
                "id", row["id"]
            ).eq("owner_id", owner_id).execute()


def _document_approved_payload(row) -> dict:
    row = row or {}
    return {
        "document_id": row.get("id"),
        "code": row.get("code"),
        "title": row.get("title"),
        "version": row.get("version"),
        "status": row.get("status"),
    }


class DocumentCreate(BaseModel):
    code: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1)
    doc_type: DocType = "procedimiento"
    aspect: Optional[str] = None
    process_id: Optional[str] = None
    version: str = Field(default="1.0", min_length=1)
    status: DocStatus = "borrador"
    description: Optional[str] = None
    content: Optional[str] = None
    file_url: Optional[str] = None
    approved_by: Optional[str] = None
    review_date: Optional[str] = None


class AcknowledgmentCreate(BaseModel):
    reader_name: str = Field(..., min_length=1)
    reader_email: Optional[str] = None
    notes: Optional[str] = None

    @field_validator("reader_name")
    @classmethod
    def reject_blank_reader_name(cls, value):
        if not value or not value.strip():
            raise ValueError("reader_name cannot be blank")
        return value


class DocumentUpdate(BaseModel):
    code: Optional[str] = Field(default=None, min_length=1)
    title: Optional[str] = Field(default=None, min_length=1)
    doc_type: Optional[DocType] = None
    aspect: Optional[str] = None
    process_id: Optional[str] = None
    version: Optional[str] = Field(default=None, min_length=1)
    status: Optional[DocStatus] = None
    description: Optional[str] = None
    content: Optional[str] = None
    file_url: Optional[str] = None
    approved_by: Optional[str] = None
    review_date: Optional[str] = None

    @model_validator(mode="after")
    def reject_null_non_nullable_fields(self):
        for field in ("code", "title", "doc_type", "version", "status"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


@router.get("")
async def list_documents(user: dict = Depends(get_current_user)):
    """List owned documents ordered by code asc then created_at desc."""
    supabase = get_db()
    response = (
        supabase.table("documents")
        .select("*")
        .eq("owner_id", user["id"])
        .order("code")
        .order("created_at", desc=True)
        .execute()
    )
    counts = _acknowledgment_counts(supabase, user["id"])
    return [
        {**row, "acknowledgments_count": counts.get(row.get("id"), 0)}
        for row in response.data
    ]


@router.post("")
async def create_document(data: DocumentCreate, user: dict = Depends(get_current_user)):
    """Create a document applying defaults and the approval rule."""
    supabase = get_db()
    if data.process_id:
        ensure_owned(supabase, "processes", data.process_id, user["id"], "Process not found")

    payload = data.model_dump()
    payload["doc_type"] = data.doc_type or "procedimiento"
    payload["version"] = data.version or "1.0"
    payload["status"] = data.status or "borrador"
    payload["approved_at"] = _now_iso() if payload["status"] == "vigente" else None
    payload["owner_id"] = user["id"]
    response = supabase.table("documents").insert(payload).execute()
    new_row = response.data[0] if response.data else None

    if new_row and payload["status"] == "vigente":
        _obsolete_siblings(supabase, user["id"], new_row.get("code"), new_row.get("id"))
        try:
            dispatch_event(
                supabase,
                user["id"],
                "document.approved",
                _document_approved_payload(new_row),
            )
        except Exception:
            pass
    if new_row:
        new_row = {**new_row, "acknowledgments_count": 0}
    return new_row


@router.post("/{document_id}/new-version")
async def create_new_version(document_id: str, user: dict = Depends(get_current_user)):
    """Clone an owned document as a new draft version and obsolete the source."""
    supabase = get_db()
    existing = (
        supabase.table("documents")
        .select("*")
        .eq("id", document_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not existing.data:
        raise HTTPException(status_code=404, detail="Document not found")
    source = existing.data[0]

    new_payload = {
        "owner_id": user["id"],
        "code": source.get("code"),
        "title": source.get("title"),
        "doc_type": source.get("doc_type") or "procedimiento",
        "aspect": source.get("aspect"),
        "process_id": source.get("process_id"),
        "version": _next_version(source.get("version")),
        "status": "borrador",
        "description": source.get("description"),
        "content": source.get("content"),
        "file_url": source.get("file_url"),
        "approved_by": None,
        "approved_at": None,
        "review_date": None,
    }
    response = supabase.table("documents").insert(new_payload).execute()
    new_row = response.data[0] if response.data else None
    supabase.table("documents").update({"status": "obsoleto"}).eq(
        "id", document_id
    ).eq("owner_id", user["id"]).execute()
    if new_row:
        new_row = {**new_row, "acknowledgments_count": 0}
    return new_row


@router.get("/{document_id}/acknowledgments")
async def list_acknowledgments(
    document_id: str, user: dict = Depends(get_current_user)
):
    """List owned acknowledgments for an owned document."""
    supabase = get_db()
    ensure_owned(supabase, "documents", document_id, user["id"], "Document not found")
    response = (
        supabase.table("document_acknowledgments")
        .select("*")
        .eq("document_id", document_id)
        .eq("owner_id", user["id"])
        .order("acknowledged_at", desc=True)
        .execute()
    )
    return response.data


@router.post("/{document_id}/acknowledgments")
async def create_acknowledgment(
    document_id: str,
    data: AcknowledgmentCreate,
    user: dict = Depends(get_current_user),
):
    """Register an acknowledgment for an owned document."""
    supabase = get_db()
    ensure_owned(supabase, "documents", document_id, user["id"], "Document not found")
    payload = {
        "owner_id": user["id"],
        "document_id": document_id,
        "reader_name": data.reader_name,
        "reader_email": data.reader_email,
        "notes": data.notes,
        "acknowledged_at": _now_iso(),
    }
    response = supabase.table("document_acknowledgments").insert(payload).execute()
    return response.data[0] if response.data else None


@ack_router.delete("/document-acknowledgments/{ack_id}")
async def delete_acknowledgment(ack_id: str, user: dict = Depends(get_current_user)):
    """Delete an owned document acknowledgment."""
    supabase = get_db()
    response = (
        supabase.table("document_acknowledgments")
        .select("id")
        .eq("id", ack_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Acknowledgment not found")
    supabase.table("document_acknowledgments").delete().eq("id", ack_id).eq(
        "owner_id", user["id"]
    ).execute()
    return {"message": "Deleted successfully"}


@router.get("/{document_id}")
async def get_document(document_id: str, user: dict = Depends(get_current_user)):
    """Get one owned document."""
    supabase = get_db()
    response = (
        supabase.table("documents")
        .select("*")
        .eq("id", document_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Document not found")
    row = response.data[0]
    return {
        **row,
        "acknowledgments_count": _acknowledgment_count(
            supabase, user["id"], document_id
        ),
    }


@router.put("/{document_id}")
async def update_document(
    document_id: str, data: DocumentUpdate, user: dict = Depends(get_current_user)
):
    """Update an owned document applying approval and obsoletion rules."""
    supabase = get_db()
    existing = (
        supabase.table("documents")
        .select("*")
        .eq("id", document_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not existing.data:
        raise HTTPException(status_code=404, detail="Document not found")
    existing_row = existing.data[0]

    update_data = data.model_dump(exclude_unset=True)
    if not update_data:
        return {
            **existing_row,
            "acknowledgments_count": _acknowledgment_count(
                supabase, user["id"], document_id
            ),
        }

    if update_data.get("process_id"):
        ensure_owned(
            supabase,
            "processes",
            update_data["process_id"],
            user["id"],
            "Process not found",
        )

    status_supplied = "status" in update_data
    if status_supplied:
        new_status = update_data["status"]
        if new_status == "vigente":
            update_data["approved_at"] = existing_row.get("approved_at") or _now_iso()
        elif new_status in ("borrador", "en_revision"):
            update_data["approved_at"] = None
        # 'obsoleto' preserves existing approved_at.

    updated = (
        supabase.table("documents")
        .update(update_data)
        .eq("id", document_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    updated_row = updated.data[0] if updated.data else None

    if status_supplied and update_data["status"] == "vigente" and updated_row:
        _obsolete_siblings(
            supabase, user["id"], updated_row.get("code"), updated_row.get("id")
        )
        try:
            dispatch_event(
                supabase,
                user["id"],
                "document.approved",
                _document_approved_payload(updated_row),
            )
        except Exception:
            pass
    if updated_row:
        return {
            **updated_row,
            "acknowledgments_count": _acknowledgment_count(
                supabase, user["id"], document_id
            ),
        }
    return updated_row


@router.delete("/{document_id}")
async def delete_document(document_id: str, user: dict = Depends(get_current_user)):
    """Delete an owned document after deleting its owned acknowledgments."""
    supabase = get_db()
    response = (
        supabase.table("documents")
        .select("id")
        .eq("id", document_id)
        .eq("owner_id", user["id"])
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Document not found")
    supabase.table("document_acknowledgments").delete().eq(
        "document_id", document_id
    ).eq("owner_id", user["id"]).execute()
    supabase.table("documents").delete().eq("id", document_id).eq(
        "owner_id", user["id"]
    ).execute()
    return {"message": "Deleted successfully"}
