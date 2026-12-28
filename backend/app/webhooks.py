"""Webhook delivery helpers and domain event dispatch."""
import hashlib
import hmac
import ipaddress
import json
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timezone
from urllib.parse import urlparse

SUPPORTED_EVENTS = [
    "evaluation.created",
    "action_plan.created",
    "action_plan.updated",
    "nonconformity.created",
    "nonconformity.updated",
    "document.approved",
]


MAX_WEBHOOK_URL_LENGTH = 2048
BLOCKED_WEBHOOK_HOSTS = {
    "localhost",
    "localhost.localdomain",
    "ip6-localhost",
    "metadata.google.internal",
}
BLOCKED_WEBHOOK_SUFFIXES = (
    ".localhost",
    ".local",
    ".internal",
    ".home.arpa",
    ".lan",
)


def validate_webhook_url(url) -> str:
    """Validate a webhook destination against SSRF-prone targets.

    Only public HTTPS destinations are allowed. Hostname DNS resolution is not
    performed here (offline-safe); see deployment limitations for DNS rebinding.
    """
    if not isinstance(url, str) or not url:
        raise ValueError("url must be a non-empty string")
    if url != url.strip():
        raise ValueError("url must not contain leading or trailing spaces")
    if len(url) > MAX_WEBHOOK_URL_LENGTH:
        raise ValueError("url is too long")
    if any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 for ch in url):
        raise ValueError("url must not contain whitespace or control characters")
    parsed = urlparse(url)
    if parsed.scheme != "https":
        raise ValueError("url must use https")
    if parsed.username is not None or parsed.password is not None:
        raise ValueError("url must not contain credentials")
    if not parsed.hostname:
        raise ValueError("url must include a host")
    try:
        parsed.port
    except ValueError:
        raise ValueError("url has an invalid port")
    host = parsed.hostname.lower().rstrip(".")
    if host in BLOCKED_WEBHOOK_HOSTS or any(
        host.endswith(suffix) for suffix in BLOCKED_WEBHOOK_SUFFIXES
    ):
        raise ValueError("url host is not allowed")
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        ip = None
    if ip is not None and not ip.is_global:
        raise ValueError("url host must be a public address")
    return url


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def deliver_webhook(url, secret, event, payload, timeout=3.0):
    """POST a signed JSON event to a webhook endpoint.

    Returns (status_code, success, error). Never raises.
    """
    try:
        validate_webhook_url(url)
    except ValueError:
        return None, False, "Invalid URL"
    try:
        body = {
            "id": uuid.uuid4().hex,
            "event": event,
            "created_at": _now_iso(),
            "data": payload,
        }
        raw = json.dumps(body, separators=(",", ":"), ensure_ascii=False).encode(
            "utf-8"
        )
        signature = hmac.new(
            str(secret).encode("utf-8"), raw, hashlib.sha256
        ).hexdigest()
        headers = {
            "Content-Type": "application/json",
            "X-GPP-Event": event,
            "X-GPP-Signature": f"sha256={signature}",
        }
        request = urllib.request.Request(
            url, data=raw, headers=headers, method="POST"
        )
        try:
            response = urllib.request.urlopen(request, timeout=timeout)
        except urllib.error.HTTPError as exc:
            code = getattr(exc, "code", None)
            return code, False, f"HTTP {code}"

        try:
            status = getattr(response, "status", None)
            if status is None:
                getcode = getattr(response, "getcode", None)
                if callable(getcode):
                    status = getcode()
        finally:
            close = getattr(response, "close", None)
            if callable(close):
                try:
                    close()
                except Exception:
                    pass

        if isinstance(status, int) and 200 <= status < 300:
            return status, True, None
        return status, False, f"HTTP {status}"
    except Exception as exc:
        return None, False, type(exc).__name__[:500]


def dispatch_event(supabase, owner_id, event, payload):
    """Deliver an event to the owner's active subscribed webhooks.

    Logs every attempted delivery in webhook_deliveries and never raises.
    """
    deliveries = []
    try:
        response = (
            supabase.table("webhooks")
            .select("*")
            .eq("owner_id", owner_id)
            .execute()
        )
        webhooks = response.data or []
    except Exception:
        return deliveries

    for hook in webhooks:
        try:
            if not hook.get("active"):
                continue
            events = hook.get("events")
            if not isinstance(events, list) or event not in events:
                continue

            status_code, success, error = deliver_webhook(
                hook.get("url"), hook.get("secret"), event, payload
            )
            delivery_payload = {
                "owner_id": owner_id,
                "webhook_id": hook.get("id"),
                "event": event,
                "payload": payload,
                "status_code": status_code,
                "success": success,
                "error": error,
                "created_at": _now_iso(),
            }
            inserted = (
                supabase.table("webhook_deliveries")
                .insert(delivery_payload)
                .execute()
            )
            if inserted.data:
                deliveries.append(inserted.data[0])
            else:
                deliveries.append(dict(delivery_payload))
        except Exception:
            continue

    return deliveries
