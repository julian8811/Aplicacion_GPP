"""
Centralized Supabase client initialization.

Backend database operations must use get_db() (server-side service-role client
when configured). Only auth token validation/sign-in uses the anon client from
get_supabase_client().
"""
from functools import lru_cache
from supabase import create_client, Client
from app.config import get_settings


@lru_cache()
def get_supabase_client() -> Client:
    """
    Get a Supabase anon client configured from environment variables.
    Uses lru_cache to ensure the same instance is returned on repeated calls.
    """
    settings = get_settings()
    if not settings.supabase_url or not settings.supabase_anon_key:
        raise ValueError(
            "Missing required Supabase configuration. "
            "Ensure SUPABASE_URL and SUPABASE_ANON_KEY are set in environment."
        )
    return create_client(settings.supabase_url, settings.supabase_anon_key)


@lru_cache()
def get_supabase_admin_client() -> Client:
    """
    Get a Supabase admin client with service role key.
    Used for privileged auth operations that require admin access.
    """
    settings = get_settings()
    if not settings.supabase_url or not settings.supabase_service_key:
        raise ValueError(
            "Missing required Supabase admin configuration. "
            "Ensure SUPABASE_URL and SUPABASE_SERVICE_KEY are set in environment."
        )
    return create_client(settings.supabase_url, settings.supabase_service_key)


@lru_cache()
def get_db() -> Client:
    """
    Get the server-side database client.

    Uses the service-role key when configured so backend ownership checks run
    against the trusted server boundary; falls back to the anon client when the
    service key is absent (e.g. minimal local/test environments).
    """
    settings = get_settings()
    if not settings.supabase_url:
        raise ValueError(
            "Missing required Supabase configuration. "
            "Ensure SUPABASE_URL is set in environment."
        )
    if settings.supabase_service_key:
        return get_supabase_admin_client()
    return get_supabase_client()
