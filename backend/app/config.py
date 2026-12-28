from pydantic_settings import BaseSettings
from functools import lru_cache


class Settings(BaseSettings):
    # Supabase (required for production)
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_key: str = ""
    supabase_db_password: str = ""
    supabase_storage_bucket: str = "gpp-files"

    # Google OAuth (optional)
    google_client_id: str = ""
    google_client_secret: str = ""

    # Deployment-specific (optional)
    VERCEL_URL: str = ""
    RAILWAY_PUBLIC_DOMAIN: str = ""
    port: int = 8080

    # CORS - comma-separated list of allowed origins
    cors_origins: str = ""

    establishment_name: str = "Establecimiento GPP"

    # Only this email may self-register as "owner" (empty disables bootstrap owner)
    bootstrap_owner_email: str = ""

    # Temporary signed URL lifetime for private Storage objects (seconds, clamped 30..3600)
    upload_signed_url_ttl: int = 300

    # Optional OpenAI-compatible LLM provider for the assistant (empty key = deterministic rules)
    llm_api_key: str = ""
    llm_base_url: str = "https://api.openai.com/v1"
    llm_model: str = "gpt-4o-mini"
    llm_timeout_seconds: float = 20.0

    class Config:
        env_file = ".env"
        extra = "ignore"


@lru_cache()
def get_settings() -> Settings:
    return Settings()