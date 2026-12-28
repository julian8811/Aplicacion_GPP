import logging
from datetime import datetime, timezone
from fastapi import APIRouter, HTTPException, Header
from typing import Optional
from app.core.supabase import (
    get_db,
    get_supabase_client,
)
from app.auth.schemas import (
    LoginRequest,
    SignupRequest,
    AuthResponse,
    UserResponse
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/auth", tags=["auth"])

VALID_ROLES = {"owner", "editor", "admin", "viewer"}


def _resolve_profile_data(user, profile: Optional[dict]) -> tuple:
    """Resolve role, email, and establishment name from the profile table.

    Roles are never read from user-controlled metadata; unknown or missing
    profiles resolve to the safe 'editor' role.
    """
    profile = profile or {}
    metadata = getattr(user, "user_metadata", None) or {}

    profile_role = profile.get("role")
    role = profile_role if profile_role in VALID_ROLES else "editor"

    email = profile.get("email") or user.email or metadata.get("email") or ""
    if profile.get("establishment_name") is not None:
        establishment_name = profile.get("establishment_name")
    else:
        establishment_name = metadata.get("establishment_name")
    return role, email, establishment_name


def _load_profile(user_id: str) -> Optional[dict]:
    try:
        response = (
            get_db()
            .table("profiles")
            .select("role", "email", "establishment_name")
            .eq("id", user_id)
            .execute()
        )
        if response.data:
            return response.data[0]
    except Exception:
        logger.warning("Failed to load profile for user %s", user_id)
    return None


@router.post("/signup", response_model=AuthResponse)
async def signup(data: SignupRequest):
    """Fail-closed: backend self-service signup is disabled.

    The previous implementation created users through the Supabase Admin API
    with `email_confirm: True` (bypassing email verification) and granted the
    owner role from a declared email. Registration must use Supabase Auth's own
    sign-up flow with email confirmation enabled in the project; the initial
    owner is promoted only through the explicit SQL function
    `public.bootstrap_owner(user_id, email)` after the auth user's email is
    verified. This endpoint performs no Admin API call and creates nothing.
    """
    raise HTTPException(status_code=403, detail="Self-service signup is disabled")


@router.post("/login", response_model=AuthResponse)
async def login(data: LoginRequest):
    """Authenticate user and return tokens"""
    supabase = get_supabase_client()

    try:
        session_response = supabase.auth.sign_in_with_password(
            credentials={"email": data.email, "password": data.password}
        )
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid credentials")

    if not session_response.session:
        raise HTTPException(status_code=401, detail="Invalid credentials")

    user = session_response.user
    profile = _load_profile(user.id)
    role, email, establishment_name = _resolve_profile_data(user, profile)

    # Update last_login in profile with proper ISO 8601 timestamp
    try:
        get_db().table("profiles").update({
            "last_login": datetime.now(timezone.utc).isoformat()
        }).eq("id", user.id).execute()
    except Exception:
        logger.warning("Failed to update last_login for user %s", user.id)

    return AuthResponse(
        access_token=session_response.session.access_token,
        refresh_token=session_response.session.refresh_token,
        user=UserResponse(
            id=user.id,
            email=email,
            role=role,
            establishment_name=establishment_name
        )
    )


@router.post("/logout")
async def logout(authorization: Optional[str] = Header(None)):
    """Invalidate the current session"""
    supabase = get_supabase_client()

    if authorization and authorization.startswith("Bearer "):
        token = authorization[7:]
        try:
            supabase.auth.set_session(access_token=token, refresh_token="")
            supabase.auth.sign_out()
        except Exception:
            pass

    return {"message": "Logged out successfully"}


@router.get("/me", response_model=UserResponse)
async def get_me(authorization: Optional[str] = Header(None)):
    """Get current user from JWT token"""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Not authenticated")

    token = authorization[7:]

    try:
        supabase = get_supabase_client()
        session_response = supabase.auth.set_session(access_token=token, refresh_token="")
        user = session_response.user
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    profile = _load_profile(user.id)
    role, email, establishment_name = _resolve_profile_data(user, profile)
    return UserResponse(
        id=user.id,
        email=email,
        role=role,
        establishment_name=establishment_name
    )
