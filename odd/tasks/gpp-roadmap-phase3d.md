# Feature: GPP roadmap Phase 3D (API tokens and webhooks)

Branch: `feat/gpp-roadmap-phase3d` (from Phase 3C HEAD `aa6d0d3`) · Delivery strategy: `ask-on-risk` · Test runners: backend `python -m compileall -q app main.py && python -m pytest -q`; frontend `npm run build` + Playwright functional/layout audit; Docker seam smoke.

## Specs

### S1 — Personal API tokens
- Migration `supabase/migrations/013_roadmap_phase3d.sql` (idempotent) + `backend/supabase_schema.sql`:
  - `api_tokens`: `id UUID PK`, `owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE`, `name TEXT NOT NULL`, `token_hash TEXT NOT NULL UNIQUE`, `token_prefix TEXT NOT NULL`, `last_used_at TIMESTAMPTZ`, `revoked_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ DEFAULT now()`. Index owner_id; RLS own policies (4).
  - `webhooks`: `id UUID PK`, `owner_id` FK cascade, `name TEXT NOT NULL`, `url TEXT NOT NULL`, `secret TEXT NOT NULL`, `events JSONB NOT NULL DEFAULT '[]'::jsonb`, `active BOOLEAN NOT NULL DEFAULT true`, `created_at`, `updated_at`. Index owner_id; RLS own policies (4).
  - `webhook_deliveries`: `id UUID PK`, `owner_id` FK cascade, `webhook_id UUID NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE`, `event TEXT NOT NULL`, `payload JSONB NOT NULL DEFAULT '{}'::jsonb`, `status_code INTEGER`, `success BOOLEAN NOT NULL DEFAULT false`, `error TEXT`, `created_at TIMESTAMPTZ DEFAULT now()`. Indexes owner_id, webhook_id; RLS own policies (4).
- Backend `/api-tokens` router prefix `/api-tokens` (register in router.py):
  - `GET /api-tokens`: list own ordered created_at desc; responses include `id, owner_id, name, token_prefix, last_used_at, revoked_at, created_at, is_active` (is_active = revoked_at is None); NEVER return `token` or `token_hash` on list.
  - `POST /api-tokens`: body `{name}` required min 1 (blank/null 422); generate plaintext token `"gpp_" + secrets.token_urlsafe(32)`; store `token_hash = sha256(plaintext.encode()).hexdigest()`, `token_prefix = plaintext[:12]`, owner_id; response = record plus `token` (plaintext, shown once).
  - `DELETE /api-tokens/{id}`: ownership 404; revokes by setting `revoked_at` = now ISO if not already set (idempotent); returns updated record (no token/hash).
  - Token management endpoints reject API-token auth: if `user.get("auth_method") == "api_token"` → 403 `API tokens cannot manage API tokens`.
- Token authentication (`backend/app/core/dependencies.py` `get_current_user`): when Bearer token starts with `gpp_`, look up `api_tokens` via server `get_db()` by `token_hash = sha256(token)`; must exist and `revoked_at` null else 401 `Invalid or expired token`; update `last_used_at` now ISO (best effort); resolve profile role/email/establishment_name exactly like JWT path (safe fallback role `editor`), return user dict `{id: owner_id, email, role, establishment_name, auth_method: "api_token"}`. JWT path behavior unchanged. Existing endpoints remain accessible with valid token; revoked/unknown token 401.
- Frontend `/api-tokens` ("Tokens de API") in sidebar Sistema (item "Tokens de API", icon KeyRound): summary active/revoked; list tokens with name, prefix, created/last used/revoked dates, status badge; create modal (name); on create show plaintext token once in highlighted box with copy button and warning it won't be shown again; revoke confirmation; empty state; responsive. Guest parity (seeded token + create/list/revoke, plaintext shown once, no real auth).

### S2 — Webhooks and event dispatch
- `backend/app/webhooks.py`:
  - `SUPPORTED_EVENTS = ["evaluation.created","action_plan.created","action_plan.updated","nonconformity.created","nonconformity.updated","document.approved"]`.
  - `deliver_webhook(url, secret, event, payload, timeout=3.0) -> (status_code|None, success: bool, error|None)`: body = compact JSON UTF-8 of `{"id": uuid4 hex, "event": event, "created_at": now ISO, "data": payload}`; signature = lowercase hex HMAC-SHA256 of raw body with secret; request headers `Content-Type: application/json`, `X-GPP-Event: event`, `X-GPP-Signature: sha256=<hex>`; POST via urllib with timeout. Success only for 2xx status. HTTPError → (code, False, f"HTTP {code}"); other exceptions → (None, False, exception class name truncated ≤500 chars); never raise.
  - `dispatch_event(supabase, owner_id, event, payload)`: query owner webhooks; for each active webhook whose `events` contains event, call `deliver_webhook` and insert `webhook_deliveries` row with owner_id, webhook_id, event, payload, status_code, success, error, created_at now ISO; wrap select/deliver/insert in try/except so webhook failures never break the triggering request; return list of delivery rows.
- Endpoints router prefix `/webhooks` (`backend/app/api/webhooks.py`, auth; ownership 404):
  - `GET /webhooks`: list own ordered created_at desc; every webhook response includes all fields (`id, owner_id, name, url, secret, events, active, created_at, updated_at`) plus `deliveries_count` int = count own deliveries for that webhook.
  - `POST /webhooks`: body `{name min1, url, events, active?=true}`; url must be http/https with non-empty netloc (422 otherwise); events must be non-empty unique list subset of SUPPORTED_EVENTS (422 otherwise; normalize dedupe preserving order); backend generates `secret = "whsec_" + secrets.token_hex(16)` (client-supplied secret ignored); defaults active true; response includes deliveries_count 0.
  - `GET/PUT/DELETE /webhooks/{id}`: ownership 404. PUT accepts optional name/url/events/active; explicit null for any supplied field rejected 422; validate url/events/active bool; preserve secret; returns row with deliveries_count. DELETE deletes own deliveries for webhook first (fake-DB cascade parity), then webhook.
  - `POST /webhooks/{id}/test`: ownership 404; deliver event `webhook.test` with payload `{"message":"Prueba de webhook GPP","webhook_id": id}` even if inactive; insert delivery row; return delivery record `{id, owner_id, webhook_id, event, payload, status_code, success, error, created_at}`.
  - `GET /webhooks/{id}/deliveries`: ownership webhook 404; list own deliveries for webhook ordered created_at desc.
- Dispatch event integrations (call after successful write, no behavior change on failure):
  - `evaluations.py create_evaluation`: event `evaluation.created`, payload `{evaluation_id, general_pct, pa_pct, po_pct, site_id, public_link_id}` from inserted row (missing keys → null).
  - `action_plans.py create_action_plan`: event `action_plan.created`; update_action_plan: event `action_plan.updated`; payload `{action_plan_id, evaluation_id, status, progress, title}` (title = row title or action or ""; use returned row; missing fields null).
  - `nonconformities.py` create: `nonconformity.created`; update: `nonconformity.updated`; payload `{nonconformity_id, title, status, severity, source, closed_at}`.
  - `documents.py`: create when status == vigente and update when supplied status becomes vigente → `document.approved`; payload `{document_id, code, title, version, status}` from returned row.
  - All dispatch calls must tolerate fake-DB tables missing and exceptions.
- Frontend `/webhooks` ("Webhooks") in sidebar Sistema (item "Webhooks", icon Webhook): summary active/inactive; list cards with name, url, active badge, event chips, deliveries count, secret masked/copy secret button; actions Probar (POST test → toast success/fail + refresh), Ver entregas (modal listing deliveries event/status/status_code/success/error/created_at), Editar, Eliminar (confirm); create/edit modal fields name, url, event checkboxes (6 supported events, at least one), active checkbox, secret shown read-only in edit with copy; empty state; responsive.
- Guest parity: guestData/guestApi state/seeds for apiTokens (one seeded active), webhooks (one active subscribed to sample events + maybe one inactive), webhookDeliveries; support `/api-tokens` list/create/revoke with token plaintext once/hash-like prefix and no token in list; `/webhooks` CRUD/url+events validation/test/deliveries/counts/cascade/secret generation; simulate guest dispatch for the six events (create delivery rows with status_code 200, success true, same payload shapes) when the corresponding guest mutations succeed (evaluation create, action plan create/update, NC create/update, document create/update to vigente) for active matching webhooks; test delivery logs success true status 200.

### S3 — Verification & delivery
- Migration 013 idempotent with RLS on 3 tables + base schema parity; backend tests for tokens (create/hash/prefix/list/revoke/auth with token/revoked/unknown/management 403/last_used_at), webhooks (CRUD/validation/secret/deliveries_count/test/deliveries/cascade/HMAC headers/body/status/error handling/dispatch event payloads & failure isolation), schema/migration contract; existing 203 tests stay green.
- Frontend build green; Playwright guest checks tokens create/copy/revoke, webhooks create/test/ver deliveries/delete/copy secret, overflow 0 at 1440/1920/390 and no console errors.
- Independent verifier: migration 013/RLS PostgreSQL, token auth security (hash-only storage, prefix, revocation, privilege boundaries, no token leak in lists/logs), webhook secret/URL validation/HMAC payload/signature/error sanitization/dispatch isolation/deliveries authorization, guest/backend parity.
- Out of scope: MCP endpoint, advanced permissions/invitations/approval flows, webhook retries/background queue, SSRF allowlist, real external delivery in tests (deliver_webhook mocked), applying migrations to real Supabase.

## Tasks

- T1 · S1–S2(backend), migration 013/base schema, tests · delegated (gentle-ai-worker A) · pending — surfaces `backend/**`, `supabase/**`.
- T2 · S1–S2(frontend) pages/hooks/sidebar/routes/guest parity · delegated (gentle-ai-worker B) · pending — surfaces `frontend/**`.
- T3 · S3 · inline · pending — parent seam review, commits, Docker rebuild, Playwright verification, independent verifier.

## Log

- L1 (2026-12-28, verbatim user request): "sigue"
- L2 Decision: next roadmap block = API tokens (personal access tokens with hashed storage + Bearer auth) and webhooks (CRUD, HMAC-signed deliveries, test/delivery log, dispatch on six domain events). Branch `feat/gpp-roadmap-phase3d` from `aa6d0d3`. MCP + advanced permissions remain for subsequent blocks.
- L3 Contract: exact token/hash/prefix/auth/revocation rules, webhook URL/events/secret/delivery payload/signature/dispatch payloads and guest parity in S1–S2; existing endpoint outputs/behaviors unchanged except added dispatch side effects and token auth support.
