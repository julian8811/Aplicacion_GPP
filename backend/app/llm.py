"""Optional OpenAI-compatible LLM provider for the improvement assistant.

Uses only the standard library. Any failure (missing key, network, HTTP,
timeout, malformed response) returns None so callers fall back to the
deterministic assistant rules. The API key is never logged.
"""
import json
import urllib.request
from typing import Optional

from app.config import get_settings


def _strip_code_fences(text: str) -> str:
    stripped = text.strip()
    if stripped.startswith("```"):
        lines = stripped.splitlines()
        lines = lines[1:]
        if lines and lines[-1].strip().startswith("```"):
            lines = lines[:-1]
        stripped = "\n".join(lines).strip()
    return stripped


def generate_json(system_prompt: str, user_prompt: str) -> Optional[dict]:
    """Ask an OpenAI-compatible model for a JSON object; return None on any failure."""
    try:
        settings = get_settings()
        api_key = (getattr(settings, "llm_api_key", "") or "").strip()
        if not api_key:
            return None

        base_url = (
            getattr(settings, "llm_base_url", "") or "https://api.openai.com/v1"
        ).rstrip("/")
        payload = {
            "model": settings.llm_model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": 0.2,
        }
        request = urllib.request.Request(
            f"{base_url}/chat/completions",
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            method="POST",
        )
        with urllib.request.urlopen(
            request, timeout=settings.llm_timeout_seconds
        ) as response:
            raw = response.read()
        decoded = raw.decode("utf-8") if isinstance(raw, (bytes, bytearray)) else raw
        data = json.loads(decoded)
        content = data["choices"][0]["message"]["content"]
        if not isinstance(content, str):
            return None
        parsed = json.loads(_strip_code_fences(content))
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None
