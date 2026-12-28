import hashlib
from datetime import datetime, timezone
from typing import Optional
from fastapi import Header, HTTPException, Request
from app.core.supabase import get_db, get_supabase_client

VALID_ROLES = {"owner", "editor", "admin", "viewer"}

VIEWER_MUTATING_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
VIEWER_EXEMPT_PREFIXES = ("/api/auth/", "/api/invitations/token/")
VIEWER_EXEMPT_PATHS = {"/api/mcp"}


def _is_viewer_exempt_path(path: str) -> bool:
    return path in VIEWER_EXEMPT_PATHS or path.startswith(VIEWER_EXEMPT_PREFIXES)


def _enforce_viewer_read_only(user: dict, request: Optional[Request]) -> None:
    """Deny mutations for viewer role except explicitly exempted paths."""
    if request is None or user.get("role") != "viewer":
        return
    if request.method.upper() in VIEWER_MUTATING_METHODS:
        if not _is_viewer_exempt_path(request.url.path):
            raise HTTPException(status_code=403, detail="Read-only role")


def _resolve_profile_fields(user_id, default_email: str = "") -> tuple:
    """Resolve role, email, and establishment name from the profile table.

    Roles are never read from user-controlled metadata; an unknown or missing
    profile stays at the safe 'editor' role.
    """
    role = "editor"
    email = default_email or ""
    establishment_name = None

    try:
        profile_response = (
            get_db()
            .table("profiles")
            .select("role", "establishment_name", "email")
            .eq("id", user_id)
            .execute()
        )
        if profile_response.data:
            profile = profile_response.data[0]
            if profile.get("role") in VALID_ROLES:
                role = profile["role"]
            if profile.get("email"):
                email = profile["email"]
            if profile.get("establishment_name") is not None:
                establishment_name = profile.get("establishment_name")
    except Exception:
        # Profile lookup is best-effort; privilege stays at the safe editor role.
        pass

    return role, email, establishment_name


def _authenticate_api_token(token: str) -> dict:
    """Resolve a personal API token (gpp_*) into a user dict."""
    token_hash = hashlib.sha256(token.encode()).hexdigest()
    try:
        response = (
            get_db()
            .table("api_tokens")
            .select("*")
            .eq("token_hash", token_hash)
            .execute()
        )
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    if not response.data:
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    token_row = response.data[0]
    if token_row.get("revoked_at") is not None:
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    owner_id = token_row.get("owner_id")

    try:
        get_db().table("api_tokens").update(
            {"last_used_at": datetime.now(timezone.utc).isoformat()}
        ).eq("id", token_row.get("id")).execute()
    except Exception:
        # last_used_at is best-effort and never blocks authentication.
        pass

    role, email, establishment_name = _resolve_profile_fields(owner_id, "")
    return {
        "id": owner_id,
        "email": email,
        "role": role,
        "establishment_name": establishment_name,
        "auth_method": "api_token",
    }


async def get_current_user(
    authorization: Optional[str] = Header(None), request: Request = None
) -> dict:
    """
    Validates the JWT or personal API token from Authorization header and
    returns the user. Role, email, and establishment name come from the
    profiles table when available. Roles are never read from user-controlled
    metadata; when the profile is missing the user is treated as 'editor'.
    Raises 401 if token is missing or invalid.
    Viewers are read-only: mutating requests outside exempt paths are denied.
    """
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Not authenticated")

    token = authorization[7:]

    if token.startswith("gpp_"):
        user = _authenticate_api_token(token)
        _enforce_viewer_read_only(user, request)
        return user

    try:
        supabase = get_supabase_client()
        session_response = supabase.auth.set_session(access_token=token, refresh_token="")
        user = session_response.user
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    user_metadata = getattr(user, "user_metadata", None) or {}
    default_email = user.email or user_metadata.get("email") or ""
    role, email, establishment_name = _resolve_profile_fields(user.id, default_email)

    resolved = {
        "id": user.id,
        "email": email,
        "role": role,
        "establishment_name": establishment_name,
    }
    _enforce_viewer_read_only(resolved, request)
    return resolved


async def get_optional_user(
    authorization: Optional[str] = Header(None),
    request: Optional[Request] = None,
) -> Optional[dict]:
    """
    Returns the user if authenticated, None otherwise.
    Used for guest mode - doesn't raise an error if no token.
    Authorization failures (e.g. viewer read-only violations) still propagate.
    """
    if not authorization or not authorization.startswith("Bearer "):
        return None

    try:
        return await get_current_user(authorization, request)
    except HTTPException as exc:
        if exc.status_code == 401:
            return None
        raise


def require_role(roles: list):
    """
    Dependency factory that creates a role checker.
    Usage: async def endpoint(user: dict = Depends(require_role(["admin", "editor"]))):
    """
    async def role_checker(request: Request) -> dict:
        user = await get_current_user(
            request.headers.get("authorization"), request
        )
        if user.get("role") not in roles:
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        return user

    return role_checker


# Kept as a fail-closed stub for backwards compatibility. Guest demo data is
# handled client-side only; backend guest access must never map to a privileged
# hardcoded identity.
async def get_guest_user():
    """Deprecated guest dependency: always rejects (guest mode is frontend-only)."""
    raise HTTPException(status_code=401, detail="Not authenticated")
