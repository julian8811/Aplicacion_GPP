from fastapi import HTTPException


def ensure_owned(supabase, table: str, record_id: str, owner_id: str, detail: str):
    """Raise 404 unless record_id exists in table and belongs to owner_id."""
    response = (
        supabase.table(table)
        .select("id")
        .eq("id", record_id)
        .eq("owner_id", owner_id)
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail=detail)
