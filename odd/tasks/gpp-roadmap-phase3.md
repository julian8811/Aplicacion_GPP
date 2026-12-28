# Feature: GPP roadmap Phase 3A (training/competence, document acknowledgments, improvement assistant)

Branch: `feat/gpp-roadmap-phase3` (from Phase 2 HEAD `b0fd079`) · Delivery strategy: `ask-on-risk` · Test runners: backend `python -m compileall -q app main.py && python -m pytest -q`; frontend `npm run build` + Playwright functional/layout audit; Docker seam smoke.

## Specs

### S1 — Training & Competence
- Migration `supabase/migrations/011_roadmap_phase3.sql` (idempotent) + `backend/supabase_schema.sql` create `training_records`:
  `id UUID PK default gen_random_uuid()`, `owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE`, `course_name TEXT NOT NULL`, `participant_name TEXT NOT NULL`, `role TEXT`, `category TEXT`, `modality TEXT DEFAULT 'presencial' CHECK IN ('presencial','virtual','mixta')`, `provider TEXT`, `planned_date DATE`, `completion_date DATE`, `hours INTEGER NOT NULL DEFAULT 0 CHECK (hours >= 0)`, `status TEXT DEFAULT 'planificado' CHECK IN ('planificado','en_curso','completado','cancelado')`, `score INTEGER CHECK (score >= 0 AND score <= 100)`, `certificate_url TEXT`, `observations TEXT`, `created_at`, `updated_at` timestamptz default now(). Index on owner_id; RLS enabled with own select/insert/update/delete policies (`owner_id = (SELECT auth.uid())`).
- Backend `/api/training` CRUD (`GET /training`, `POST /training`, `GET/PUT/DELETE /training/{id}`), ownership 404, list `created_at` desc. Create defaults modality `presencial`, hours 0, status `planificado`; nullable fields clear on update; explicit null for `course_name`, `participant_name`, `modality`, `hours`, `status` rejected 422; validation enums, hours >= 0, score 0..100 when present (422).
- Frontend `/training` ("Formación y Competencias") in sidebar group "Personas" (item "Formación"): summary counts by status, total hours, average score of completed records; filters status/modality; cards with course, participant, role, category, modality, provider, planned/completion dates, hours, status badge, score, certificate link, observations; create/edit modal all fields (score empty -> null, hours numeric), delete confirm, empty state. Guest parity.

### S2 — Document acknowledgments (acuses de lectura)
- Table `document_acknowledgments` in migration 011 + base schema: `id UUID PK`, `owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE`, `document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE`, `reader_name TEXT NOT NULL`, `reader_email TEXT`, `notes TEXT`, `acknowledged_at TIMESTAMPTZ NOT NULL DEFAULT now()`. Indexes owner_id, document_id; RLS own policies.
- Backend:
  - `GET /api/documents/{document_id}/acknowledgments` (owned document else 404; list owner+document ordered `acknowledged_at` desc).
  - `POST /api/documents/{document_id}/acknowledgments` (owned document else 404; body `reader_name` required min 1, optional `reader_email`/`notes`; backend sets owner_id/document_id/`acknowledged_at` = now ISO; explicit null for `reader_name` rejected 422; return created row).
  - `DELETE /api/document-acknowledgments/{ack_id}` ownership 404; returns `{message}`.
  - Every document response from `/api/documents` list/get/create/update/new-version includes integer `acknowledgments_count` (0 for new rows; computed count of owned acknowledgments for existing rows).
  - Document delete manually deletes its owned acknowledgments first (cascade parity in fake DB); update `delete` behavior/tests preserved.
- Frontend DocumentsPage: each row shows `Acuses: N` and button "Ver acuses" opening a modal that lists acknowledgments (reader, email, date, notes, delete) and includes a form to register one (`reader_name`, `reader_email`, `notes`) calling the API; counts refresh after add/delete; deleting a document removes its acks (guest parity). Responsive; empty state "Sin acuses registrados".
- Guest adapter/seed parity: seeded acknowledgments for a seeded document, CRUD/count/cascade exactly matching backend.

### S3 — Improvement Assistant (deterministic rules, human-review suggestions)
- New pure helper `backend/app/assistant.py` + router `backend/app/api/assistant.py` prefix `/assistant` (auth required):
  - `POST /api/assistant/action-plan-draft`: body `{evaluation_id?: str, aspect?: str}`. Resolve owned evaluation (given id: owner check else 404; omitted: latest owned by `fecha` desc; none → 404 `Evaluation not found`). Compute PA/PO breakdowns; aspect = provided trimmed (must exist in breakdown else 422) or the aspect with lowest pct (ties: first in PA then PO aspect order); use `build_maturity` info for that aspect; recommendation = first value in `MATRIZ_RECOMENDACIONES[aspect]` or generic `"Definir y ejecutar acciones de mejora sobre este aspecto para aumentar su nivel de madurez."`. Return exact contract:
    ```
    { "source": "reglas", "evaluation_id", "aspect", "current_pct" (round1), "maturity_code",
      "rationale": "Sugerencia generada a partir de la brecha del aspecto y el catálogo de recomendaciones.",
      "draft": { "title": "Fortalecer {aspect}", "action": recommendation,
        "why": next_level ? "El aspecto {aspect} está en {pct}% (nivel {code}) y requiere {gap} puntos para avanzar al siguiente nivel."
                          : "El aspecto {aspect} está en {pct}% (nivel {code}) y conviene sostener las prácticas actuales.",
        "where": "Proceso relacionado con {aspect}", "how": recommendation, "how_much": "Por definir",
        "responsible": "Líder del proceso", "progress": 0, "due_date": today+30 days ISO (YYYY-MM-DD) } }
    ```
  - `POST /api/assistant/summary`: body `{evaluation_id?: str}` (198 same resolution/404). Compute breakdowns, maturity, `build_compliance`. Query owner's risks, nonconformities, action_plans, documents. Metrics: `general_pct` (round1), `maturity_code`, `maturity_label`, `overall_compliance` (standards overall_pct), `open_nonconformities` (status != cerrada), `high_open_risks` (type riesgo, `risk_level` in critico/alto using same thresholds, status in abierto/en_tratamiento), `pending_actions` (status lower not in completada/completado/completed/done), `current_documents` (status vigente). Number formatting helper `fmt`: integer values as `"75"`, otherwise one decimal `"75.5"`. `summary` exact: `"La evaluación alcanza {general_pct}% (nivel {maturity_code} {maturity_label}) y el cumplimiento ISO referencial es {overall_compliance}%. Hay {open_nonconformities} no conformidades abiertas, {high_open_risks} riesgos altos o críticos abiertos y {pending_actions} planes de acción pendientes."`. `highlights`: `["Fortaleza principal: {best} ({best_pct}%).", "Mayor brecha: {worst} ({worst_pct}%)."]` (best/worst by pct, ties first in aspect order). `priorities`: up to 3 weakest aspects with pct < 60 sorted pct asc then aspect order, each first recommendation (or generic). Return `{source:"reglas", evaluation_id, summary, highlights, priorities, metrics}`.
  - `POST /api/assistant/root-cause`: body `{title: str min 1, description?: str}` (blank title 422). Return exact:
    ```
    { "source": "reglas", "method": "5_porques",
      "five_whys": ["¿Qué ocurrió y dónde se detectó?", "¿Por qué se produjo esa situación?", "¿Por qué no se detectó a tiempo?", "¿Por qué el control existente no lo evitó?", "¿Qué práctica o estándar falta y debe definirse?"],
      "root_cause_guess": "Falta de estandarización del proceso y control insuficiente de registros.",
      "ishikawa_category": "metodo",
      "corrective_action": "Estandarizar y documentar el control relacionado con: {title.strip()}.",
      "preventive_action": "Definir un control preventivo y verificar su eficacia en la próxima revisión." }
    ```
- Frontend `/assistant` ("Asistente de Mejora") in sidebar Principal (item "Asistente"): evaluation selector (sorted desc, default latest, link to results), optional aspect select ("Aspecto con mayor brecha" default + PA/PO aspect options); buttons/cards:
  - "Generar resumen" → shows summary text, highlights, priorities and metrics chips (general %, ISO %, open NCs, high risks, pending actions, current docs).
  - "Proponer plan de acción" → shows draft fields (title, action, why, where, how, how_much, responsible, due_date, progress) with copy button and link to `/action-plans`, note about human review.
  - "Sugerir causa raíz" form (title required + description) → shows 5 whys list, root cause guess, Ishikawa category, corrective/preventive actions, link to `/nonconformities`, note about human review.
  - Graceful empty/loading/error states, Spanish UI; guest parity with same deterministic results (mirror helper functions in guestData/guestApi including evaluation resolution latest).

### S4 — Verification & delivery
- Migration 011 idempotent with RLS on `training_records` and `document_acknowledgments` (+ base schema parity); backend tests for CRUD/ownership/validation/acuses/count/cascade/assistant exact contracts and guest/backend parity; existing 102 tests stay green.
- Frontend build green; Playwright guest checks for `/training` CRUD/filters/score, `/documents` acuses modal add/delete/count/cascade, `/assistant` summary/draft/root-cause, overflow 0 at 1440/1920/390 and no console errors.
- Independent verifier for high-risk items: migration 011/schema/RLS on real scratch PostgreSQL, ownership/cross-reference, acuse/cascade/count rules, assistant contracts and guest/backend parity.
- Out of scope for this block: multi-site, public self-assessment links, external API/webhooks/MCP, document file uploads/Storage, real LLM provider integration (assistant remains deterministic rules with `source:"reglas"`).

## Tasks

- T1 · S1–S3(backend), migration 011/base schema, tests · delegated (gentle-ai-worker A) · done — commit `302c4db`; migration 011 (training + acknowledgments RLS), training CRUD, document acks/counts/cascade, deterministic assistant endpoints, 16 new tests (118 total green). Route trigger: parallel units in one turn; surfaces `backend/**`, `supabase/**`.
- T2 · S1–S3(frontend) pages/hooks/sidebar/routes/guest parity · delegated (gentle-ai-worker B) · done — commit `ab11bdb`; TrainingPage, Documents ack modal/counts, AssistantPage, hooks, sidebar/routes, guest parity, build green. Route trigger: parallel units in one turn; surfaces `frontend/**`.
- T3 · S4 · inline · done — parent seam review, Docker rebuild, Playwright 28/28 green (1440/1920/390 overflow=0, no console errors), independent verifier PASS with 4 regression probes added (commit `d53e19d`; backend 122 tests green).

## Log

- L1 (2026-12-28, verbatim user request): "sigue"
- L2 Decision: continue with next roadmap block (Formación/competencias, acuses de lectura documental, Asistente de mejora determinista) on branch `feat/gpp-roadmap-phase3` from Phase 2 HEAD `b0fd079`. Remaining Phase 3 items (multi-site, public self-assessment, API/webhooks/MCP, uploads/Storage, real LLM) stay out of scope for this block.
- L3 Contract: exact schemas/endpoints/computed/count/cascade rules and deterministic assistant templates in S1–S3 above; guest adapter mirrors all endpoints/validation/outputs.
- L4 Verification (parent): backend compileall + 118 tests green; frontend build green; Docker local rebuilt; Playwright 28/28 checks passed (training create/edit/filter/delete, documents acuses count/modal/create/delete, assistant summary/action draft/root cause/links, overflow 0 at 1440/1920/390, no console errors).
- L5 Independent verifier: PASS — migration 011/base schema applied twice on scratch PostgreSQL 16 (both tables, CHECKs/FKs/indexes, 8 RLS policies, own/foreign access, document delete cascade acks), ownership/validation/acks/counts/cascade and existing document flows PASS, assistant contracts/ownership/aspect 422/latest resolution/metrics PASS, guest/backend parity exact across seeded and synthetic evaluations, backend 118 tests + frontend build green. No blockers. Advisories: ack INSERT RLS checks owner_id only (direct Supabase client could reference another user's document_id; backend API blocks with owner-doc 404); guest trims names/accepts numeric role/email/notes vs backend validation; pre-existing guest PA/PO matrix subset. Added 4 verifier probes as `backend/tests/test_roadmap_phase3_verifier_probes.py` (backend now 122 passed). README updated with Phase 3A modules and migration 011. Remaining rollout items: multi-site, public self-assessment links, API/webhooks/MCP, uploads/Storage, real LLM provider.
