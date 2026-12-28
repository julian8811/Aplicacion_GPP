# Feature: GPP roadmap Phase 3C (Supabase Storage uploads and optional LLM provider for the assistant)

Branch: `feat/gpp-roadmap-phase3c` (from Phase 3B HEAD `d7d0b12`) · Delivery strategy: `ask-on-risk` · Test runners: backend `python -m compileall -q app main.py && python -m pytest -q`; frontend `npm run build` + Playwright functional/layout audit; Docker seam smoke.

## Specs

### S1 — File uploads to Supabase Storage
- Config (`backend/app/config.py`, `backend/.env.example`): add `supabase_storage_bucket: str = "gpp-files"`. Uploads must not store secrets in repo.
- Backend endpoint `POST /api/uploads` (auth required `get_current_user`), multipart form: `file` (required `UploadFile`), optional `folder` form field (`^[a-z0-9_-]{1,30}$`, default `general`; invalid → 422). Rules:
  - Allowed extensions (case-insensitive) and content types: `pdf` application/pdf, `png` image/png, `jpg`/`jpeg` image/jpeg, `webp` image/webp, `xlsx` application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, `xls` application/vnd.ms-excel, `docx` application/vnd.openxmlformats-officedocument.wordprocessingml.document, `doc` application/msword, `csv` text/csv, `txt` text/plain. Unsupported extension → 422 `Unsupported file type`; empty file (0 bytes) → 422 `File is empty`; size > 5 MiB (`5 * 1024 * 1024`) → 413 `File too large`.
  - Path = `{user_id}/{folder}/{uuid4().hex}{ext}` (never trust client filename for path; sanitize original basename for response only). Upload bytes to storage bucket from settings via `get_db()` storage (`client.storage.from_(bucket).upload(path, content, {"content-type": content_type})`; adapt to installed supabase-py signature). Obtain public URL via `storage.get_public_url(path)` (normalize dict `{"publicUrl": ...}` or string). Any storage/config/upload error → 503 `Storage unavailable` (never leak internal error details or keys).
  - Response `{ "path", "url", "bucket", "filename" (safe basename), "content_type", "size" }`.
- Frontend: reusable `useUpload` hook (`useUpload.ts`) calling `POST /api/uploads` with `FormData` (do not force JSON content-type) and returning the response. In `DocumentsPage` create/edit modal next to the existing `file_url` input add a "Subir archivo" file input/button (`id="doc-file-upload"`, accept allowed extensions) that uploads the chosen file, sets `form.file_url = response.url`, shows uploading state/toast errors, and preserves manual URL input. Guest adapter: `POST /api/uploads` reads `FormData` file, applies same extension/size/empty validation (422/413) and returns same response shape with bucket `guest`, path `guest/{folder}/{uuid}.{ext}`, and a browser object URL (`URL.createObjectURL`; fallback data URL). Backend tests fake storage (success path/content-type/url, invalid extension, empty, >5MB, invalid folder, storage failure 503, unauthenticated 401, path includes owner id/extension); frontend build/Playwright upload guest.
- Docs: README env table and `.env.example` note bucket requirement + Storage policies (bucket must exist; uploads use backend server client, service key recommended).

### S2 — Optional LLM provider for the improvement assistant
- Config additions (`backend/app/config.py`, `backend/.env.example`): `llm_api_key: str = ""`, `llm_base_url: str = "https://api.openai.com/v1"`, `llm_model: str = "gpt-4o-mini"`, `llm_timeout_seconds: float = 20.0`.
- New `backend/app/llm.py`:
  - `generate_json(system_prompt: str, user_prompt: str) -> Optional[dict]`: return `None` immediately when `llm_api_key` is empty. Otherwise POST JSON to `{llm_base_url.rstrip('/')}/chat/completions` with headers `Authorization: Bearer <key>`, `Content-Type: application/json`, body `{model, messages:[{"role":"system",...},{"role":"user",...}], temperature:0.2}`, timeout seconds; parse `choices[0].message.content`, strip markdown code fences, `json.loads`; return dict only. Any network/HTTP/timeout/parse/shape error returns `None` (never raise, never log key).
  - Tests monkeypatch HTTP layer (urllib) and settings; no real network.
- Assistant integration (`backend/app/api/assistant.py`, import `generate_json` at module level for monkeypatching):
  - Always compute the deterministic result first. If `generate_json` returns valid structured data, return it with `source: "llm"` and keep deterministic identity fields; otherwise return deterministic result with `source: "reglas"` unchanged (all existing tests must stay green with empty key).
  - `action-plan-draft`: prompt includes evaluation aspect/pct/maturity/recommendation/gap/due_date and asks JSON `{title, action, why, where, how, how_much, responsible, progress, due_date, rationale}`. Valid when all string fields non-empty (title/action/why/where/how/how_much/responsible/rationale), `progress` int 0..100, `due_date` valid ISO date string (`YYYY-MM-DD`); valid ⇒ `source:"llm"`, `rationale` from LLM, `draft` fields from LLM; `evaluation_id/aspect/current_pct/maturity_code` remain deterministic.
  - `summary`: prompt includes deterministic summary/highlights/priorities/metrics and asks JSON `{summary, highlights, priorities}`. Valid when summary non-empty string, highlights and priorities are lists of strings (highlights non-empty); valid ⇒ `source:"llm"`, replace summary/highlights/priorities; `metrics` and `evaluation_id` remain deterministic.
  - `root-cause`: prompt includes title/description and asks JSON `{five_whys, root_cause_guess, ishikawa_category, corrective_action, preventive_action}`. Valid when `five_whys` list of exactly 5 non-empty strings, `root_cause_guess`/`corrective_action`/`preventive_action` non-empty strings, `ishikawa_category` in ('mano_de_obra','metodo','maquina','material','medicion','medio_ambiente'); valid ⇒ `source:"llm"`, those fields from LLM, `method:"5_porques"`.
  - Invalid/unavailable LLM output silently falls back to deterministic rules.
- Frontend `AssistantPage`: show a source badge on each generated result (`Fuente: Reglas deterministas` when `source === 'reglas'`, `Fuente: IA (LLM)` when `source === 'llm'`), preserve existing result content/links/notes. Guest mode always returns `source: 'reglas'` (unchanged deterministic parity).
- Docs: README env table includes LLM vars (optional, empty disables LLM and uses deterministic rules) and Storage bucket.

### S3 — Verification & delivery
- Backend tests for uploads and LLM (no real network/storage; fakes/monkeypatch); existing 149 tests stay green. Frontend build green; Playwright guest checks for document file upload setting `file_url` and assistant source badge; overflow 0 at 1440/1920/390 and no console errors.
- Independent verifier: upload security (size/type/empty/folder/path/auth/no error leak/fake storage success and 503), config/secret hygiene, LLM fallback/valid/invalid/malformed/timeout/no-key behavior, assistant contract preservation, guest/backend upload parity.
- Out of scope: API tokens/webhooks/MCP, advanced permissions/invitations/approval flows, deleting Storage objects, virus scanning, streaming/live LLM UI, real LLM calls in automated tests.

## Tasks

- T1 · S1–S2(backend), config/.env.example, backend tests · delegated (gentle-ai-worker A) · pending — surfaces `backend/**`.
- T2 · S1–S2(frontend): useUpload, DocumentsPage upload, AssistantPage source badge, guest upload parity · delegated (gentle-ai-worker B) · pending — surfaces `frontend/**`.
- T3 · S3 · inline · pending — parent seam review, commits, Docker rebuild, Playwright verification, independent verifier, docs.

## Log

- L1 (2026-12-28, verbatim user request): "sigue con los pendientes"
- L2 Decision: next pending block = Supabase Storage uploads + optional OpenAI-compatible LLM for assistant. Branch `feat/gpp-roadmap-phase3c` from `d7d0b12`. Remaining after this: API tokens/webhooks/MCP, advanced permissions/invitations, apply migrations on real Supabase/deploy.
- L3 Contract: exact upload validation/response/error rules and LLM schemas/fallback in S1–S2; no migration needed; guest mirrors upload validation/response shape and keeps deterministic assistant `source:"reglas"`.
