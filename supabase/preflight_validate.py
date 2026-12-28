#!/usr/bin/env python3
"""Strict preflight validation for GPP empty-project bootstrap.

Validates DATABASE_URL and EXPECTED_PROJECT_REF without network access. On
success builds a canonical libpq conninfo string WITHOUT the password so the
caller uses exactly the validated destination (no raw-URL reinterpretation);
the password is passed separately via the child-only PGPASSWORD environment.
Default output is only OK/FAIL:<reason>; --emit-apply is captured internally
by the wrapper script into shell variables and never printed/logged.
"""
import os
import re
import sys
from urllib.parse import parse_qsl, unquote, urlparse

ALLOWED_KEYS = {
    "host",
    "port",
    "dbname",
    "user",
    "password",
    "sslmode",
    "connect_timeout",
}
BLOCKED_KEYS = {
    "hostaddr",
    "service",
    "servicefile",
    "options",
    "sslrootcert",
    "sslcert",
    "sslkey",
    "sslcrl",
    "sslcrldir",
    "requiressl",
    "ssl",
    "target_session_attrs",
    "channel_binding",
    "passfile",
}
BLOCKED_ENV_EXACT = {"SSL_CERT_FILE", "SSL_CERT_DIR"}
REF_RE = re.compile(r"^[a-z0-9][a-z0-9-]{5,63}$")
DIRECT_HOST_RE = re.compile(r"^db\.([a-z0-9][a-z0-9-]{5,63})\.supabase\.co$")
POOLER_HOST_RE = re.compile(r"^[a-z0-9][a-z0-9.-]*\.pooler\.supabase\.com$")
POOLER_USER_RE = re.compile(r"^postgres\.([a-z0-9][a-z0-9-]{5,63})$")


class ValidationError(Exception):
    def __init__(self, reason):
        super().__init__(reason)
        self.reason = reason


def _check_environment(env):
    for key in env:
        if key.startswith("PG") or key in BLOCKED_ENV_EXACT:
            raise ValidationError("libpq_environment_override")


def _parse_uri(raw):
    parsed = urlparse(raw)
    if parsed.params or parsed.fragment:
        raise ValidationError("unsupported_uri_component")
    if parsed.scheme not in ("postgres", "postgresql"):
        raise ValidationError("unsupported_scheme")
    params = {}
    if parsed.hostname:
        params["host"] = parsed.hostname
    else:
        raise ValidationError("host_missing")
    try:
        if parsed.port is not None:
            params["port"] = str(parsed.port)
    except ValueError:
        raise ValidationError("invalid_port")
    if parsed.path and parsed.path != "/":
        params["dbname"] = unquote(parsed.path.lstrip("/"))
    if parsed.username is not None:
        params["user"] = unquote(parsed.username)
    if parsed.password is not None:
        params["password"] = unquote(parsed.password)

    seen = set()
    for key, value in parse_qsl(parsed.query, keep_blank_values=True):
        key_l = key.strip().lower()
        if key_l in seen:
            raise ValidationError("duplicate_parameter")
        seen.add(key_l)
        if key_l in BLOCKED_KEYS:
            raise ValidationError(f"{key_l}_not_allowed")
        if key_l not in ALLOWED_KEYS:
            raise ValidationError("unsupported_parameter")
        if key_l in params:
            raise ValidationError("connection_parameter_conflict")
        params[key_l] = value
    return params


def _parse_conninfo(raw):
    """Strict libpq keyword/value parser (quoted/backslash values supported)."""
    if not raw.strip():
        raise ValidationError("empty_connection_string")
    params = {}
    index = 0
    length = len(raw)
    while index < length:
        while index < length and raw[index].isspace():
            index += 1
        if index >= length:
            break

        key_start = index
        while index < length and raw[index] not in "=" and not raw[index].isspace():
            index += 1
        key = raw[key_start:index].strip().lower()
        if not key or not re.fullmatch(r"[a-z_][a-z0-9_]*", key):
            raise ValidationError("invalid_connection_string")
        while index < length and raw[index].isspace():
            index += 1
        if index >= length or raw[index] != "=":
            raise ValidationError("invalid_connection_string")
        index += 1
        while index < length and raw[index].isspace():
            index += 1
        if index >= length:
            raise ValidationError("empty_parameter_value")

        if raw[index] == "'":
            index += 1
            chars = []
            closed = False
            while index < length:
                ch = raw[index]
                if ch == "\\":
                    index += 1
                    if index >= length:
                        raise ValidationError("invalid_connection_string")
                    chars.append(raw[index])
                    index += 1
                    continue
                if ch == "'":
                    index += 1
                    closed = True
                    break
                chars.append(ch)
                index += 1
            if not closed:
                raise ValidationError("invalid_connection_string")
            if index < length and not raw[index].isspace():
                raise ValidationError("invalid_connection_string")
            value = "".join(chars)
        else:
            chars = []
            while index < length and not raw[index].isspace():
                ch = raw[index]
                if ch == "\\":
                    index += 1
                    if index >= length:
                        raise ValidationError("invalid_connection_string")
                    chars.append(raw[index])
                    index += 1
                    continue
                if ch == "'":
                    raise ValidationError("invalid_connection_string")
                chars.append(ch)
                index += 1
            value = "".join(chars)

        if not value:
            raise ValidationError("empty_parameter_value")
        if key in params:
            raise ValidationError("duplicate_parameter")
        if key in BLOCKED_KEYS:
            raise ValidationError(f"{key}_not_allowed")
        if key not in ALLOWED_KEYS:
            raise ValidationError("unsupported_parameter")
        params[key] = value
    if not params:
        raise ValidationError("empty_connection_string")
    return params


def _validate_params(params, expected_ref):
    host = params.get("host", "")
    if not host:
        raise ValidationError("host_missing")
    if "," in host or ";" in host:
        raise ValidationError("multiple_hosts_not_allowed")
    if any(ch.isspace() or ord(ch) < 32 for ch in host):
        raise ValidationError("invalid_host")
    host_l = host.lower()
    user = params.get("user", "")
    if not user:
        raise ValidationError("user_missing")
    if any(ch.isspace() or ord(ch) < 32 for ch in user):
        raise ValidationError("invalid_user")

    direct = DIRECT_HOST_RE.match(host_l)
    pooler = POOLER_HOST_RE.match(host_l)
    if direct:
        ref = direct.group(1)
        if user not in ("postgres", f"postgres.{ref}"):
            raise ValidationError("direct_user_mismatch")
    elif pooler:
        match = POOLER_USER_RE.match(user)
        if not match:
            raise ValidationError("pooler_project_unidentified")
        ref = match.group(1)
    else:
        raise ValidationError("destination_not_supported")

    if ref != expected_ref:
        raise ValidationError("project_ref_mismatch")

    dbname = params.get("dbname", "")
    if dbname != "postgres":
        raise ValidationError("dbname_must_be_postgres")

    if params.get("sslmode") != "verify-full":
        raise ValidationError("sslmode_must_be_verify_full")

    port = params.get("port")
    if port is not None:
        if not port.isdigit() or not (1 <= int(port) <= 65535):
            raise ValidationError("invalid_port")
    timeout = params.get("connect_timeout")
    if timeout is not None:
        if not timeout.isdigit() or int(timeout) < 1:
            raise ValidationError("invalid_connect_timeout")

    password = params.get("password", "")
    if not password:
        raise ValidationError("password_missing")
    if any(ord(ch) < 32 for ch in password):
        raise ValidationError("invalid_password_value")
    params["host"] = host_l
    return params


def _conninfo_quote(value):
    return "'" + value.replace("\\", "\\\\").replace("'", "\\'") + "'"


def build_canonical_conninfo(params):
    """Canonical conninfo WITHOUT the password; password is supplied via env."""
    keys = ("host", "port", "dbname", "user", "sslmode", "connect_timeout")
    return " ".join(
        f"{key}={_conninfo_quote(params[key])}" for key in keys if key in params
    )


def validate_connection_parts(raw_dsn, expected_ref, env):
    if not raw_dsn or not raw_dsn.strip():
        raise ValidationError("database_url_not_set")
    if not expected_ref:
        raise ValidationError("expected_project_ref_not_set")
    if not REF_RE.match(expected_ref):
        raise ValidationError("invalid_expected_project_ref")
    _check_environment(env)
    raw = raw_dsn.strip()
    if "://" in raw:
        params = _parse_uri(raw)
    else:
        params = _parse_conninfo(raw)
    params = _validate_params(params, expected_ref)
    return build_canonical_conninfo(params), params["password"]


def validate_connection(raw_dsn, expected_ref, env):
    dsn, _password = validate_connection_parts(raw_dsn, expected_ref, env)
    return dsn


def main(argv):
    emit_apply = "--emit-apply" in argv
    try:
        dsn, password = validate_connection_parts(
            os.environ.get("DATABASE_URL", ""),
            os.environ.get("EXPECTED_PROJECT_REF", ""),
            os.environ,
        )
    except ValidationError as exc:
        print(f"FAIL:{exc.reason}")
        return 1
    if emit_apply:
        # Captured by the wrapper in shell variables only; never logged.
        print("OK")
        print(dsn)
        print(password)
    else:
        print("OK")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
