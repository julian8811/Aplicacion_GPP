"""Limits for unauthenticated/public API routes.

Rate limiting is intentionally in-process and best-effort: it protects a
single worker from bursts but is not a shared/distributed limiter. Documented
as a deployment limitation; production proxies may also enforce limits.
"""
import threading
import time

from fastapi import HTTPException, Request

PUBLIC_RATE_LIMIT_REQUESTS = 60
PUBLIC_RATE_LIMIT_WINDOW_SECONDS = 60
PUBLIC_MAX_BODY_BYTES = 64 * 1024
PUBLIC_BODY_PATH_PREFIXES = ("/api/public/", "/api/invitations/token/")


class SlidingWindowRateLimiter:
    def __init__(
        self,
        max_requests: int = PUBLIC_RATE_LIMIT_REQUESTS,
        window_seconds: int = PUBLIC_RATE_LIMIT_WINDOW_SECONDS,
        clock=time.monotonic,
    ):
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._clock = clock
        self._hits: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str) -> bool:
        now = self._clock()
        cutoff = now - self.window_seconds
        with self._lock:
            entries = [stamp for stamp in self._hits.get(key, []) if stamp > cutoff]
            if len(entries) >= self.max_requests:
                self._hits[key] = entries
                return False
            entries.append(now)
            self._hits[key] = entries
            return True

    def reset(self, key: str | None = None) -> None:
        with self._lock:
            if key is None:
                self._hits.clear()
            else:
                self._hits.pop(key, None)


public_links_limiter = SlidingWindowRateLimiter()
public_invitations_limiter = SlidingWindowRateLimiter()


def _client_host(request: Request) -> str:
    client = getattr(request, "client", None)
    host = getattr(client, "host", None)
    return str(host or "unknown")


async def limit_public_links(request: Request) -> None:
    key = f"public-links:{_client_host(request)}"
    if not public_links_limiter.allow(key):
        raise HTTPException(
            status_code=429,
            detail="Too many requests",
            headers={"Retry-After": str(PUBLIC_RATE_LIMIT_WINDOW_SECONDS)},
        )


async def limit_public_invitations(request: Request) -> None:
    key = f"public-invitations:{_client_host(request)}"
    if not public_invitations_limiter.allow(key):
        raise HTTPException(
            status_code=429,
            detail="Too many requests",
            headers={"Retry-After": str(PUBLIC_RATE_LIMIT_WINDOW_SECONDS)},
        )


def is_limited_public_path(path: str) -> bool:
    return any(path.startswith(prefix) for prefix in PUBLIC_BODY_PATH_PREFIXES)
