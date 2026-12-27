from typing import Optional
from fastapi import Header, HTTPException, Request
from app.core.supabase import get_db, get_supabase_client

VALID_ROLES = {"owner", "editor", "admin"}


async def get_current_user(authorization: Optional[str] = Header(None)) -> dict:
    """
    Validates the JWT token from Authorization header and returns the user.
    Role, email, and establishment name come from the profiles table when
    available, falling back to valid user metadata or the editor role.
    Raises 401 if token is missing or invalid.
    """
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Not authenticated")

    token = authorization[7:]

    try:
        supabase = get_supabase_client()
        session_response = supabase.auth.set_session(access_token=token, refresh_token="")
        user = session_response.user
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    user_metadata = getattr(user, "user_metadata", None) or {}
    metadata_role = user_metadata.get("role")
    role = metadata_role if metadata_role in VALID_ROLES else "editor"
    email = user.email or user_metadata.get("email") or ""
    establishment_name = user_metadata.get("establishment_name")

    try:
        profile_response = (
            get_db()
            .table("profiles")
            .select("role", "establishment_name", "email")
            .eq("id", user.id)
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
        # Profile lookup is best-effort; JWT claims remain the fallback.
        pass

    return {
        "id": user.id,
        "email": email,
        "role": role,
        "establishment_name": establishment_name,
    }


async def get_optional_user(authorization: Optional[str] = Header(None)) -> Optional[dict]:
    """
    Returns the user if authenticated, None otherwise.
    Used for guest mode - doesn't raise an error if no token.
    """
    if not authorization or not authorization.startswith("Bearer "):
        return None

    try:
        return await get_current_user(authorization)
    except HTTPException:
        return None


def require_role(roles: list):
    """
    Dependency factory that creates a role checker.
    Usage: async def endpoint(user: dict = Depends(require_role(["admin", "editor"]))):
    """
    async def role_checker(request: Request) -> dict:
        user = await get_current_user(
            request.headers.get("authorization")
        )
        if user.get("role") not in roles:
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        return user

    return role_checker


# Keep guest user for backwards compatibility
async def get_guest_user():
    """Returns a hardcoded guest user for all requests (DEPRECATED - use get_optional_user with ?mode=guest)"""
    return {
        "id": "00000000-0000-0000-0000-000000000000",
        "email": "guest@local",
        "role": "owner"
    }
