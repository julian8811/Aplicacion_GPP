# Feature: GPP roadmap Phase 3E (MCP server and invitations/roles with viewer read-only guard)

Branch: `feat/gpp-roadmap-phase3e` (from Phase 3D HEAD `2ec64f6`) · Delivery strategy: `ask-on-risk` · Test runners: backend `python -m compileall -q app main.py && python -m pytest -q`; frontend `npm run build` + Playwright functional/layout audit; Docker seam smoke.

## Specs

### S1 — Invitations, roles and viewer read-only enforcement
- Migration `supabase/migrations/014_roadmap_phase3e.sql` (idempotent) + `backend/supabase_schema.sql` create `invitations`:
  `id UUID PK default gen_random_uuid()`, `owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE`, `email TEXT NOT NULL`, `role TEXT DEFAULT 'editor' CHECK IN ('admin','editor','viewer')`, `token TEXT NOT NULL UNIQUE`, `status TEXT DEFAULT 'pendiente' CHECK IN ('pendiente','aceptada','revocada')`, `expires_at DATE`, `accepted_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ DEFAULT now()`. Indexes owner_id, unique token; RLS own policies (4).
- Roles: add `viewer` to `VALID_ROLES` in `backend/app/auth/router.py` and `backend/app/core/dependencies.py`; profile role resolution accepts owner/admin/editor/viewer, fallback editor. JWT and API-token user resolution behave consistently.
- Viewer read-only guard in `get_current_user` (`core/dependencies.py`): add optional FastAPI `Request` param (default None so direct calls still work). If resolved role is `viewer` and request is present with method in POST/PUT/PATCH/DELETE and path is NOT exempt (`/api/auth/`, `/api/invitations/token/`, `/api/mcp`), raise 403 `Read-only role`. GET/HEAD/OPTIONS allowed. Public endpoints unaffected. Both JWT and API-token viewers denied mutations except exemptions.
- Backend `/api/invitations` router (register in router.py):
  - Management endpoints (`GET /invitations`, `POST /invitations`, `DELETE /invitations/{id}`) require `user.get("role") in ("owner","admin")` else 403 `Insufficient permissions`.
  - `GET /invitations`: list own (owner_id = user id) ordered created_at desc; responses include `id, owner_id, email, role, token, status, expires_at, accepted_at, created_at, is_expired` where `is_expired = bool(expires_at) and expires_at < today ISO date`.
  - `POST /invitations`: body `{email min1, role?='editor' Literal['admin','editor','viewer'], expires_at?: str}`; validate email regex `^[^@\s]+@[^@\s]+\.[^@\s]+$` (422), normalize email lower/strip; expires_at if supplied must be valid ISO date `YYYY-MM-DD` and >= today (422 otherwise); reject existing own `pendiente` invitation with same normalized email (422 `Pending invitation already exists`); generate `token = secrets.token_urlsafe(24)` (client token/owner/status ignored); insert with owner_id user id, status pendiente; return record + is_expired.
  - `DELETE /invitations/{id}`: ownership owner_id=user id 404; if status `aceptada` → 422 `Invitation already accepted`; else set status `revocada` (idempotent); return record + is_expired.
  - Public `GET /invitations/token/{token}` (NO auth): lookup by token → 404 `Invitation not found`; return ONLY `{email, role, status, expires_at, valid}` (valid = status pendiente and not expired; never owner_id/token).
  - `POST /invitations/token/{token}/accept` (auth; exempt from viewer guard): lookup → 404; if status != pendiente or expired → 422 `Invitation is not valid`; current user email (user.get("email") or "").strip().lower() must equal invitation email lower else 403 `Invitation email does not match current user`; update profile role to invitation role (update profiles where id=user id; if no row returned, upsert `{id, email, role}` on conflict id best-effort), update invitation status `aceptada` + accepted_at now ISO; return `{message: "Invitation accepted", role: <role>}`.
- Frontend:
  - `/team` ("Equipo e Invitaciones") in sidebar Sistema (item "Equipo", UserPlus icon): create modal (email, role select admin/editor/viewer with labels/descriptions, optional expires_at date), list invitations email/role badge/status badge (pendiente/aceptada/revocada/expirada using is_expired)/expires/created, actions copy link (`${origin}/accept-invitation/${token}` + `?mode=guest` when guest mode), revoke confirm; empty state; responsive.
  - `/accept-invitation/:token` OUTSIDE ProtectedRoute (no sidebar/auth): public invite info; shows role/email/status/expiry/valid; invalid/expired/revoked/accepted state message; if valid and user authenticated (real or guest): "Aceptar invitación" button calls accept; success shows `Rol actualizado a <role>` and link to dashboard; if not authenticated: message `Inicia sesión con {email} para aceptar` and link to `/login`. Works in guest mode with seeded token `demo-invitation` (email `guest@local`, role `editor`) so reload works.
  - Guest parity: guestData/guestApi state/seed invitations (include `demo-invitation`, plus another sample maybe revoked/expired), handlers for list/create/delete/public GET/accept matching validation/status codes/duplicate/expiry/ownership and profile role update; no real RBAC enforcement required in guest adapter (UI guest is owner). Copy link adds ?mode=guest in guest.

### S2 — MCP server (JSON-RPC 2.0 over HTTP)
- New `backend/app/api/mcp.py` router prefix `/mcp`, registered in router.py; `POST /api/mcp` requires `get_current_user` (JWT or API token; viewer allowed — exempt from viewer guard).
- JSON-RPC 2.0 envelope: request dict with `jsonrpc:"2.0"`, `method:str`, optional `params`, `id`. Invalid request (non-dict body / wrong jsonrpc / missing/non-string method) → `{"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Invalid Request"}}`. Unknown method → error `-32601 "Method not found"` with request id. Use HTTP 200 JSON for JSON-RPC errors (auth is HTTP 401 before).
- Methods:
  - `initialize` → result `{"protocolVersion":"2024-11-05","capabilities":{"tools":{}},"serverInfo":{"name":"gpp","version":"1.0.0"}}`.
  - `notifications/initialized` → result `{}`; `ping` → result `{}`.
  - `tools/list` → result `{"tools":[...]}` with exact tool names and input schemas (type object, properties, required []):
    - `get_summary`: property `evaluation_id` string; calls deterministic assistant summary for owned evaluation (given id owner check else latest owned by fecha desc; none/missing/foreign → tool result `isError:true` text `Evaluation not found`). Uses `build_summary` with owner's risks/nonconformities/action_plans/documents (same shape as `/api/assistant/summary`, `source:"reglas"`).
    - `list_nonconformities`: property `status` string optional; list own nonconformities ordered created_at desc; if status provided filter case-insensitive exact.
    - `list_risks`: properties `status` string, `type` string optional; list own risks ordered created_at desc with computed risk fields (`inherent_score`, `risk_level`, `residual_score`, `residual_level` consistent with `/api/risks`); filters status/type case-insensitive.
    - `list_action_plans`: properties `status` string, `evaluation_id` string optional; list own action_plans; optional filters exact status case-insensitive / evaluation_id exact.
  - `tools/call`: params must be object with `name` string and optional `arguments` object (non-object/unknown keys ignored? non-dict arguments → error -32602 `Invalid arguments`; wrong argument value types → -32602 `Invalid arguments`; unknown tool name → error -32602 `Unknown tool: <name>`). Tool success → `{"content":[{"type":"text","text": json.dumps(result, ensure_ascii=False)}],"isError":false}`; domain error (get_summary evaluation not found/foreign) → content text `"Evaluation not found"` and `isError:true`.
  - All tools owner-scoped via `owner_id = user["id"]`; never return other owners' rows; read-only (no mutations).
- Docs: README adds MCP section with endpoint/auth and JSON-RPC examples (`initialize`, `tools/list`, `tools/call` for `get_summary`), plus invitations/roles description and migration 014.

### S3 — Verification & delivery
- Migration 014 idempotent with RLS + base schema parity; backend tests: invitations CRUD/permissions owner-admin vs editor/viewer 403/duplicate/expiry/revoke/public GET no-leak/accept email mismatch 403/invalid 422/expired 422/success updates role; viewer guard blocks mutating endpoints except exemptions while GET allowed and JWT/API-token both enforce; MCP JSON-RPC invalid/unknown/initialize/notifications/ping/tools list/call all tools/ownership/filters/errors/viewer+API-token auth; schema/migration contract. Existing 242 tests stay green.
- Frontend build green; Playwright guest checks invitations create/copy/revoke, accept `/accept-invitation/demo-invitation?mode=guest` success role updated, invalid token error, overflow 0 at 1440/1920/390 and no console errors.
- Independent verifier: migration 014/RLS PostgreSQL, invitation security/role escalation boundaries/public token leak/viewer guard coverage (both JWT/token, exempt paths, all mutating methods), MCP JSON-RPC/ownership/tool outputs/errors/auth, guest parity.
- Out of scope: cross-user data sharing/workspaces (invitations manage roles within the same Supabase project; each user still owns their data), email delivery of invitations, OAuth/MCP SSE/stdio transport, applying migrations to real Supabase.

## Tasks

- T1 · S1–S2(backend), migration 014/base schema, tests · delegated (gentle-ai-worker A) · pending — surfaces `backend/**`, `supabase/**`.
- T2 · S1(frontend): InvitationsPage, AcceptInvitationPage, hooks/sidebar/routes/guest parity · delegated (gentle-ai-worker B) · pending — surfaces `frontend/**`.
- T3 · S3 · inline · pending — parent seam review, commits, Docker rebuild, Playwright verification, independent verifier, docs.

## Log

- L1 (2026-12-28, verbatim user request): "trabaja sobre todos los pendientes"
- L2 Decision: final roadmap block = MCP JSON-RPC server + invitations/roles with viewer read-only guard. Branch `feat/gpp-roadmap-phase3e` from `2ec64f6`. Cross-user workspace sharing, email sending, MCP SSE/stdio and real Supabase migration application remain explicitly out of scope. After delivery: push/PR pending branches 3C–3E.
- L3 Contract: exact invitation validation/status/role/accept rules, viewer guard exemptions, MCP JSON-RPC methods/tools/errors and guest parity in S1–S2; no existing endpoint outputs changed except viewer role enforcement.
