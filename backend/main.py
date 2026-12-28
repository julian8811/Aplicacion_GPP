from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from app.api.router import api_router
from app.config import get_settings
from app.public_limits import PUBLIC_MAX_BODY_BYTES, is_limited_public_path

app = FastAPI(title="GPP API", version="1.0.0", description="Gestion Por Procesos API")

# Startup configuration validation
settings = get_settings()
required_config = [
    ("SUPABASE_URL", settings.supabase_url),
    ("SUPABASE_ANON_KEY", settings.supabase_anon_key),
]
missing_config = [name for name, value in required_config if not value]
if missing_config:
    raise ValueError(
        f"Missing required environment variables: {', '.join(missing_config)}. "
        "Set these variables before starting the application."
    )

# Build allowed origins from environment and defaults
dynamic_origins = []
if settings.VERCEL_URL:
    dynamic_origins.append(f"https://{settings.VERCEL_URL}")
if settings.RAILWAY_PUBLIC_DOMAIN:
    dynamic_origins.append(f"https://{settings.RAILWAY_PUBLIC_DOMAIN}")

# Static local origins
static_origins = [
    "http://localhost:5173",
    "http://localhost:3000",
]

# Parse configurable CORS_ORIGINS from env (comma-separated, supports wildcards)
env_cors_origins = []
if settings.cors_origins:
    env_cors_origins = [origin.strip() for origin in settings.cors_origins.split(",") if origin.strip()]

# Add Vercel wildcard for all subdomains
vercel_wildcard = "https://*.vercel.app"

# Combine and filter out empty strings
all_origins = list(filter(None, set(static_origins + dynamic_origins + env_cors_origins + [vercel_wildcard])))

app.add_middleware(
    CORSMiddleware,
    allow_origins=all_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.middleware("http")
async def enforce_public_body_limit(request: Request, call_next):
    """Reject oversized Content-Length on public endpoints before parsing."""
    if (
        request.method in {"POST", "PUT", "PATCH"}
        and is_limited_public_path(request.url.path)
    ):
        raw_length = request.headers.get("content-length")
        if raw_length:
            try:
                content_length = int(raw_length)
            except ValueError:
                content_length = None
            if content_length is not None and content_length > PUBLIC_MAX_BODY_BYTES:
                return JSONResponse(
                    status_code=413, content={"detail": "Request body too large"}
                )
    return await call_next(request)


# Include routers
app.include_router(api_router)


@app.get("/health")
def health():
    return {"status": "ok", "version": "1.0.0"}


@app.get("/")
def root():
    return {"message": "GPP API - Gestion Por Procesos"}