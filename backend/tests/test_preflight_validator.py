"""Adversarial unit tests for the bootstrap preflight connection validator.

Pure/mocked tests; no database connection or network is performed here.
"""
import importlib.util
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location(
    "preflight_validate", REPO / "supabase/preflight_validate.py"
)
preflight = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(preflight)

REF = "gpphealthyref1234567"
OTHER = "otherprojectref123456"


def _direct_uri(**overrides):
    params = {
        "user": "postgres",
        "password": "pw",
        "host": f"db.{REF}.supabase.co",
        "port": "5432",
        "dbname": "postgres",
        "sslmode": "verify-full",
    }
    params.update(overrides)
    return (
        f"postgresql://{params['user']}:{params['password']}@{params['host']}:"
        f"{params['port']}/{params['dbname']}?sslmode={params['sslmode']}"
    )


def _pooler_uri(**overrides):
    params = {
        "user": f"postgres.{REF}",
        "password": "pw",
        "host": "aws-0-us-east-1.pooler.supabase.com",
        "port": "6543",
        "dbname": "postgres",
        "sslmode": "verify-full",
    }
    params.update(overrides)
    return (
        f"postgresql://{params['user']}:{params['password']}@{params['host']}:"
        f"{params['port']}/{params['dbname']}?sslmode={params['sslmode']}"
    )


def test_valid_direct_uri_builds_canonical_conninfo():
    dsn, password = preflight.validate_connection_parts(_direct_uri(), REF, {})
    assert "host='db." + REF + ".supabase.co'" in dsn
    assert "sslmode='verify-full'" in dsn
    assert "user='postgres'" in dsn
    assert "dbname='postgres'" in dsn
    assert "hostaddr" not in dsn
    assert "password" not in dsn
    assert "pw" not in dsn
    assert password == "pw"


def test_valid_pooler_uri_uses_username_project_ref():
    dsn = preflight.validate_connection(_pooler_uri(), REF, {})
    assert "host='aws-0-us-east-1.pooler.supabase.com'" in dsn
    assert f"user='postgres.{REF}'" in dsn
    assert "sslmode='verify-full'" in dsn


def test_valid_conninfo_and_password_quoting():
    raw = (
        f"host=db.{REF}.supabase.co dbname=postgres user=postgres "
        "password='p a\\'ss' sslmode=verify-full connect_timeout=10"
    )
    dsn, password = preflight.validate_connection_parts(raw, REF, {})
    assert "sslmode='verify-full'" in dsn
    assert "connect_timeout='10'" in dsn
    assert "password" not in dsn
    assert "p a" not in dsn
    assert password == "p a'ss"


def test_password_is_required_and_never_in_canonical_dsn():
    raw = f"host=db.{REF}.supabase.co dbname=postgres user=postgres sslmode=verify-full"
    with pytest.raises(preflight.ValidationError) as exc:
        preflight.validate_connection_parts(raw, REF, {})
    assert exc.value.reason == "password_missing"

    dsn = preflight.validate_connection(_direct_uri(password="TOP_SECRET_FAKE"), REF, {})
    assert "TOP_SECRET_FAKE" not in dsn
    assert "password" not in dsn


@pytest.mark.parametrize(
    "raw",
    [
        # hostaddr diverges from declared host: libpq would connect elsewhere
        f"postgresql://postgres:pw@db.{REF}.supabase.co:5432/postgres?sslmode=verify-full&hostaddr=127.0.0.1",
        f"host=db.{REF}.supabase.co hostaddr=127.0.0.1 dbname=postgres user=postgres sslmode=verify-full",
    ],
)
def test_hostaddr_override_rejected(raw):
    with pytest.raises(preflight.ValidationError) as exc:
        preflight.validate_connection(raw, REF, {})
    assert exc.value.reason == "hostaddr_not_allowed"


@pytest.mark.parametrize(
    "env_key",
    [
        "PGHOST",
        "PGHOSTADDR",
        "PGPORT",
        "PGUSER",
        "PGDATABASE",
        "PGSERVICE",
        "PGSERVICEFILE",
        "PGSYSCONFDIR",
        "PGSSLMODE",
        "PGSSLROOTCERT",
        "PGOPTIONS",
        "PGPASSWORD",
        "SSL_CERT_FILE",
        "SSL_CERT_DIR",
    ],
)
def test_libpq_or_tls_environment_overrides_rejected(env_key):
    with pytest.raises(preflight.ValidationError) as exc:
        preflight.validate_connection(_direct_uri(), REF, {env_key: "x"})
    assert exc.value.reason == "libpq_environment_override"


@pytest.mark.parametrize(
    "raw,reason",
    [
        (f"postgresql://postgres:pw@db.{REF}.supabase.co/postgres?sslmode=verify-full&service=prod", "service_not_allowed"),
        (f"host=db.{REF}.supabase.co dbname=postgres user=postgres sslmode=verify-full service=prod", "service_not_allowed"),
        (f"host=db.{REF}.supabase.co dbname=postgres user=postgres sslmode=verify-full servicefile=/tmp/x", "servicefile_not_allowed"),
        (f"host=db.{REF}.supabase.co dbname=postgres user=postgres sslmode=verify-full sslrootcert=/tmp/ca", "sslrootcert_not_allowed"),
        (f"host=db.{REF}.supabase.co dbname=postgres user=postgres sslmode=verify-full options=-csearch_path=x", "options_not_allowed"),
        (f"host=db.{REF}.supabase.co dbname=postgres user=postgres sslmode=verify-full requiressl=1", "requiressl_not_allowed"),
        (f"postgresql://postgres:pw@db.{REF}.supabase.co/postgres?sslmode=verify-full&target_session_attrs=any", "target_session_attrs_not_allowed"),
    ],
)
def test_blocked_parameters_rejected(raw, reason):
    with pytest.raises(preflight.ValidationError) as exc:
        preflight.validate_connection(raw, REF, {})
    assert exc.value.reason == reason


@pytest.mark.parametrize(
    "raw",
    [
        f"host=db.{REF}.supabase.co host=db.{OTHER}.supabase.co dbname=postgres user=postgres sslmode=verify-full",
        f"host=db.{REF}.supabase.co dbname=postgres user=postgres sslmode=verify-full sslmode=verify-full",
        f"postgresql://postgres:pw@db.{REF}.supabase.co/postgres?sslmode=verify-full&sslmode=verify-full",
        f"postgresql://postgres:pw@db.{REF}.supabase.co/postgres?sslmode=verify-full&host=db.{OTHER}.supabase.co",
    ],
)
def test_duplicate_or_conflicting_parameters_rejected(raw):
    with pytest.raises(preflight.ValidationError) as exc:
        preflight.validate_connection(raw, REF, {})
    assert exc.value.reason in {"duplicate_parameter", "connection_parameter_conflict"}


@pytest.mark.parametrize(
    "raw",
    [
        f"host=db.{REF}.supabase.co,db.{OTHER}.supabase.co dbname=postgres user=postgres sslmode=verify-full",
        f"postgresql://postgres:pw@db.{REF}.supabase.co,db.{OTHER}.supabase.co/postgres?sslmode=verify-full",
    ],
)
def test_multiple_hosts_rejected(raw):
    with pytest.raises(preflight.ValidationError) as exc:
        preflight.validate_connection(raw, REF, {})
    assert exc.value.reason == "multiple_hosts_not_allowed"


@pytest.mark.parametrize("sslmode", ["disable", "allow", "prefer", "require", "verify-ca", ""])
def test_sslmode_must_be_verify_full(sslmode):
    raw = _direct_uri(sslmode=sslmode)
    with pytest.raises(preflight.ValidationError) as exc:
        preflight.validate_connection(raw, REF, {})
    assert exc.value.reason == "sslmode_must_be_verify_full"


def test_sslmode_missing_rejected():
    raw = f"postgresql://postgres:pw@db.{REF}.supabase.co:5432/postgres"
    with pytest.raises(preflight.ValidationError) as exc:
        preflight.validate_connection(raw, REF, {})
    assert exc.value.reason == "sslmode_must_be_verify_full"


def test_wrong_project_destination_rejected():
    with pytest.raises(preflight.ValidationError) as exc:
        preflight.validate_connection(_direct_uri(host=f"db.{OTHER}.supabase.co"), REF, {})
    assert exc.value.reason == "project_ref_mismatch"


@pytest.mark.parametrize(
    "host",
    [
        "localhost",
        "127.0.0.1",
        "[::1]",
        "db.example.com",
        "evil-supabase.co",
        f"db.{REF}.supabase.co.evil.com",
    ],
)
def test_unverifiable_or_non_supabase_destinations_rejected(host):
    raw = _direct_uri(host=host)
    with pytest.raises(preflight.ValidationError) as exc:
        preflight.validate_connection(raw, REF, {})
    assert exc.value.reason in {"destination_not_supported", "host_missing", "invalid_port"}


def test_pooler_username_must_identify_project():
    raw = _pooler_uri(user="postgres")
    with pytest.raises(preflight.ValidationError) as exc:
        preflight.validate_connection(raw, REF, {})
    assert exc.value.reason == "pooler_project_unidentified"

    raw = _pooler_uri(user=f"postgres.{OTHER}")
    with pytest.raises(preflight.ValidationError) as exc:
        preflight.validate_connection(raw, REF, {})
    assert exc.value.reason == "project_ref_mismatch"


def test_direct_user_must_match_host_project():
    raw = _direct_uri(user="postgres.other")
    with pytest.raises(preflight.ValidationError) as exc:
        preflight.validate_connection(raw, REF, {})
    assert exc.value.reason == "direct_user_mismatch"


def test_expected_ref_and_required_fields():
    with pytest.raises(preflight.ValidationError) as exc:
        preflight.validate_connection(_direct_uri(), "", {})
    assert exc.value.reason == "expected_project_ref_not_set"
    with pytest.raises(preflight.ValidationError) as exc:
        preflight.validate_connection(_direct_uri(), "BAD REF", {})
    assert exc.value.reason == "invalid_expected_project_ref"
    with pytest.raises(preflight.ValidationError) as exc:
        preflight.validate_connection("", REF, {})
    assert exc.value.reason == "database_url_not_set"


def test_dbname_port_and_timeout_validation():
    with pytest.raises(preflight.ValidationError) as exc:
        preflight.validate_connection(_direct_uri(dbname="otherdb"), REF, {})
    assert exc.value.reason == "dbname_must_be_postgres"
    with pytest.raises(preflight.ValidationError) as exc:
        preflight.validate_connection(_direct_uri(port="99999"), REF, {})
    assert exc.value.reason == "invalid_port"
    raw = (
        f"host=db.{REF}.supabase.co dbname=postgres user=postgres "
        "sslmode=verify-full connect_timeout=abc"
    )
    with pytest.raises(preflight.ValidationError) as exc:
        preflight.validate_connection(raw, REF, {})
    assert exc.value.reason == "invalid_connect_timeout"
