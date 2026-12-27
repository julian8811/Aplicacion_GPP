# Feature: Layout and composition polish (Playwright-driven)

Branch: `feat/logic-functioning-fixes` · Delivery strategy: `ask-on-risk` · Checks: `cd frontend && npm run build`; Playwright layout audit (`/tmp/opencode/layout_audit.js`) at 1440×900 and 390×844; screenshots reviewed.

## Specs

### S1 — Desktop composition
- Page headers are consistent and responsive: titles/actions never collide; action rows wrap when needed (Results, Action Plan, Schedules, Templates, History, Recommendations, Compare, Benchmarking).
- Results page uses a balanced bento summary (gauge + PA + PO in one 3-column row) with priority badge in the header; PA/PO charts sit side-by-side on xl; charts keep readable aspect labels (wider Y axis) and do not cause tooltip overflow.
- Settings uses the available width (`max-w-5xl`) with Notifications and Connected Accounts paired in a 2-card row and Branding full-width below; no double/triple card padding.
- Templates filter row is compact and wraps; template cards show clean metadata (no truncated raw UUID as creator) and no redundant inner padding.
- Primary content never sits under the fixed header; content padding/width remain consistent (`max-w-[1440px]`, 44×38 desktop).

### S2 — Mobile composition (390×844)
- Zero horizontal page overflow on all main routes (dashboard, results with/without id, wizard, evaluate, action-plans, history, benchmarking, templates, schedules, compare, recommendations, settings).
- Action Plan table scrolls inside its card with a visible hint; summary counts wrap instead of clipping.
- Templates filter buttons wrap and stay inside the card; header action wraps correctly.
- Schedules header stacks title/subtitle and action; schedule cards stack actions under content on small screens.
- Wizard progress stepper fits mobile (steps flex, connectors hidden below sm, labels wrap within column; no overflow).
- History search placeholder fits, filter card avoids extra top padding, table has horizontal-scroll hint; wide tables scroll internally, never the page.
- Guest header stays compact: guest badge hidden on <sm, "Iniciar sesión" button nowrap and readable.
- Bottom nav remains clear of content (pb-24) with no overlap.

### S3 — Verification
- Playwright audit reports overflow=0 and no header overlap on all audited pages for desktop and mobile; only intentionally scrollable tables exceed viewport width inside their own scroll container.
- Build passes; screenshots of results/settings/templates/action-plans/schedules/dashboard/history/wizard reviewed before/after.
- Risk line recorded; internal review decides whether an independent verifier is needed (UI/layout-only, item 6).

## Tasks

- T1 · S1+S2 · inline · done — responsive headers, Results bento summary/charts, Settings 5-col split, Templates filters/cards, Schedules header/cards, Action Plan table/summary, History hints, guest header, wizard stepper, chart overflow guards.
- T2 · S3 · inline · done — Playwright layout audit before/after, screenshots, build.

## Log

- L1 (2026-12-27, verbatim user request): "mejora la diagramación de la aplacación usando playwrigth"
- L2 Baseline audit: desktop overflow 0 everywhere; mobile overflow Action Plan 52px (summary row), Templates 37px (filter buttons), plus Results tooltip overflow (132px) and Wizard stepper overflow (107px) found after adding detailed routes; cramped mobile header guest badge/link; Settings narrow max-w-3xl; Results gauge card oversized; Schedules mobile header squeezed.
- L3 After fixes: Playwright audit 1440×900 and 390×844 shows overflow=0 and underHeader=false on all audited routes (dashboard, results, results-detail, wizard, evaluate, action-plans, history, benchmarking, templates, schedules, compare, recommendations, settings); wide table elements are contained by scroll wrappers; build green.
