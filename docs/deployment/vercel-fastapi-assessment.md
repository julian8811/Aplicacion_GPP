# FastAPI backend on Vercel — viability assessment (untested)

**Status:** analysis only. No Vercel Python function was created, built, or
deployed, and no compatibility claim is made. Nothing in this document was
verified against a live Vercel project.

## Current repository state

- The **frontend** is a static Vite build (`frontend/`, `npm run build` -> `dist`)
  with SPA rewrites in `frontend/vercel.json`; it is a good fit for Vercel with
  Root Directory `frontend`.
- The **backend** is a FastAPI/Uvicorn app served as a long-running container:
  root `Dockerfile` (Python 3.12, non-root, healthcheck `/health`) and
  `railway.json` (port 8080, health `/health`). It is written for a persistent
  worker process, not for serverless execution.
- There is **no backend Vercel entrypoint** (`api/index.py`) and no routing
  configuration that maps `/api/*` to a Python function. The root `vercel.json`
  currently rewrites every path to `/index.html`, which would shadow any API
  function if used for the backend.
- `backend/main.py` validates `SUPABASE_URL` and `SUPABASE_ANON_KEY` at import
  time and fails if they are missing; this is acceptable for functions only if
  environment variables are configured for every environment.

## What would be required to attempt Vercel serverless

1. A separate Vercel project (or separate deployment root) with an ASGI entry
   module (for example `api/index.py` exporting `app`) and `vercel.json`
   rewrites for `/api/(.*)` and `/health`.
2. Separate frontend/backend projects: the frontend cannot share the root
   `vercel.json` rewrite rule with an API function.
3. Configuration of all backend environment variables per environment
   (Preview/Production) without exposing server secrets as `VITE_*`.
4. Adjustments for Vercel Function limits (duration, memory, payload size) and
   removal/avoidance of assumptions about persistent disk, processes, and
   in-memory state.
5. A staging deployment and live smoke tests before making any compatibility
   claim. None of these steps have been executed.

## Limitations and risks (unverified)

- **No compatibility test:** Python runtime version, ASGI handling, dependency
  bundling, cold starts, and request/response formats have not been tested on
  Vercel. `fpdf2`, `openpyxl`, `pandas`, and `numpy` may affect bundle size and
  cold-start time; limits were not measured.
- **Uploads and payload size:** the backend accepts multipart uploads up to
  5 MiB and reads them into memory (bounded to 5 MiB + 1 byte after this
  hardening). Serverless platforms commonly enforce request body limits below
  that (Vercel's function payload limit must be verified for the selected
  plan). Uploads would likely need direct-to-Supabase Storage uploads with
  short-lived signed upload URLs rather than passing files through the
  function.
- **Persistent local filesystem:** `backend/app/api/drafts.py` stores JSON drafts
  under `backend/drafts/`. Serverless filesystems are ephemeral/read-only outside
  temporary space, so drafts would be lost or fail there without moving to
  database/Storage storage.
- **Long-running/synchronous work:** webhook delivery (`timeout=3s`) and
  optional LLM calls (`LLM_TIMEOUT_SECONDS`, default 20s) run synchronously in a
  request. Serverless function duration limits and client timeouts could cut
  them off; a background queue/job would be needed for reliability.
- **In-memory rate limiting:** the new public-route rate limiter is per process
  and in-memory. On serverless it is not shared across concurrent instances and
  is best-effort only; an edge/WAF or shared store is required for real limits.
- **Environment/secret hygiene:** `SUPABASE_SERVICE_KEY`, `LLM_API_KEY`,
  `RESEND_API_KEY`, and `GOOGLE_CLIENT_SECRET` are server-only and must never be
  configured as `VITE_*`. Reports/PDF generation rely on environment branding
  and storage; each environment needs its own settings.
- **Database migrations and cron:** migrations `001`–`014` are SQL files, not
  Vercel-managed; scheduled reminders use Supabase `pg_cron` migrations, not
  Vercel Cron. Neither is executed by a backend serverless deployment.
- **Healthcheck semantics:** `/health` can exist, but serverless platforms do
  not use container healthchecks/restart policies like Railway; long-running
  workers (`WEB_CONCURRENCY`) do not apply.

## Recommended path (no changes made here)

- Deploy the **frontend** to Vercel (`frontend/` root, `npm run build`, output
  `dist`, SPA rewrites) with build-time `VITE_API_URL`, `VITE_SUPABASE_URL`,
  `VITE_SUPABASE_ANON_KEY`.
- Deploy the **backend** as a container on Railway (or another long-running
  container host) using the existing `Dockerfile`/`railway.json`, with
  `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_KEY`, `CORS_ORIGINS`,
  optional `SUPABASE_STORAGE_BUCKET` (private bucket + signed URLs),
  `UPLOAD_SIGNED_URL_TTL`, LLM/Resend/Google variables as needed, and
  `SUPABASE_DB_PASSWORD` only for migration administration.
- Only revisit Vercel Functions for the backend as a separate, tested
  adaptation (ASGI entrypoint, direct-to-Storage uploads, no local drafts,
  async webhooks/LLM, shared rate limiting, staging smoke tests).

## Environment variable names (values not included)

- Frontend Vercel build: `VITE_API_URL`, `VITE_SUPABASE_URL`,
  `VITE_SUPABASE_ANON_KEY`.
- Backend: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_KEY`,
  `CORS_ORIGINS`, `PORT`, `WEB_CONCURRENCY`, `SUPABASE_STORAGE_BUCKET`,
  `UPLOAD_SIGNED_URL_TTL`, `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`,
  `LLM_TIMEOUT_SECONDS`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`,
  `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `VERCEL_URL`,
  `RAILWAY_PUBLIC_DOMAIN` (initial owner is explicit SQL bootstrap, not an env var).
- Migration administration only: `SUPABASE_DB_PASSWORD` (or an authorized
  Supabase access token/DB connection).
