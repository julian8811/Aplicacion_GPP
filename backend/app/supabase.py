import logging
from supabase import Client
from app.config import get_settings
from app.core.supabase import get_supabase_client

logger = logging.getLogger(__name__)


def get_supabase() -> Client | None:
    settings = get_settings()

    if not settings.supabase_url:
        logger.warning(
            "supabase_url is not set. Supabase client will not be available. "
            "Set SUPABASE_URL and SUPABASE_ANON_KEY environment variables to enable."
        )
        return None

    if not settings.supabase_anon_key:
        logger.warning(
            "supabase_anon_key is not set. Supabase client will not be available."
        )
        return None

    return get_supabase_client()
