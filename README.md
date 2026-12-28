# GPP · Gestión Por Procesos

Aplicación web para evaluar, visualizar y dar seguimiento a la **Gestión Por Procesos (GPP)** del Colegio Mayor de Antioquia. Incluye evaluación por matrices administrativas y operativas, resultados con gráficos, planes de acción, benchmarking, plantillas, programación de recordatorios y exportación a PDF/Excel.

Además incorpora los módulos de las **Fases 1 y 2** del roadmap: madurez N1–N5, mapa de procesos, planes de acción 5W2H con vistas Tabla/Kanban/Gantt, dashboard analítico, cumplimiento ISO 9001 referencial, riesgos y oportunidades, no conformidades/CAPA, auditorías internas con hallazgos, control documental con versiones y evaluación de proveedores. La **Fase 3A** suma formación/competencias, acuses de lectura documental y un asistente de mejora determinista (resumen, borrador de plan de acción y análisis de causa raíz). La **Fase 3B** agrega sedes/unidades y autoevaluación pública mediante enlaces con token y formulario anónimo. La **Fase 3C** suma subida de archivos a Storage y LLM opcional para el asistente; la **Fase 3D** agrega tokens personales de API y webhooks firmados (HMAC) con despacho de eventos; la **Fase 3E** incorpora invitaciones/roles (con rol `viewer` de solo lectura) y un servidor MCP JSON-RPC de solo lectura. Todo está disponible también en modo invitado con datos de ejemplo.

## Stack

- **Backend:** FastAPI + Uvicorn sobre Python 3.12, con Supabase (PostgreSQL/Auth) y generación de reportes con `fpdf2` y `openpyxl`.
- **Frontend:** React 18 + Vite 6 + TypeScript + Tailwind CSS, con React Router, TanStack Query y Recharts.
- **Datos y autenticación:** Supabase (Auth + Row Level Security).
- **Contenedores:** Docker multi-stage; backend sobre `python:3.12-slim` y frontend estático servido por `nginx-unprivileged:1.27-alpine`.
- **Verificación:** `pytest` para el backend y `npm run build` (TypeScript + Vite) para el frontend.

## Estructura del repositorio

```
backend/            API FastAPI (main.py, app/, tests/), esquema SQL y requirements.txt
frontend/           Aplicación React/Vite (src/, public/, nginx.conf, Dockerfile)
supabase/           Migraciones SQL de Supabase
docs/, openspec/    Documentación y especificaciones del proyecto
Dockerfile          Imagen de producción del backend (contexto raíz)
docker-compose.yml  Backend (8000) + frontend (8080)
```

## Módulos de gestión (Fases 1 y 2)

| Ruta | Módulo | Backend |
| --- | --- | --- |
| `/results` | Madurez N1–N5 por aspecto y brecha al siguiente nivel | `GET /api/evaluations/{id}` (`maturity`) |
| `/processes` | Mapa/ficha de procesos (PA/PO, responsable, criticidad) | `/api/processes` |
| `/action-plans` | Planes 5W2H con avance, evidencia y vistas Tabla/Kanban/Gantt | `/api/action-plans` |
| `/compliance` | Cumplimiento ISO 9001 referencial por capítulos 4–10 | `GET /api/standards/{evaluation_id}` |
| `/risks` | Riesgos y oportunidades con matriz 5×5 y riesgo residual | `/api/risks` |
| `/nonconformities` | No conformidades/CAPA, 5 Porqués o Ishikawa y cierre | `/api/nonconformities` |
| `/audits` | Auditorías internas, hallazgos y conversión a no conformidad | `/api/audits`, `/api/audit-findings` |
| `/documents` | Control documental con versiones, aprobación, obsolescencia, acuses de lectura y subida de archivos a Storage | `/api/documents`, `/api/document-acknowledgments`, `/api/uploads` |
| `/suppliers` | Evaluación y ranking de proveedores | `/api/suppliers` |
| `/training` | Formación y competencias: cursos, participantes, horas y calificación | `/api/training` |
| `/assistant` | Asistente de mejora (reglas deterministas o LLM opcional; resumen, plan propuesto, causa raíz) | `/api/assistant` |
| `/sites` | Sedes y unidades organizativas | `/api/sites` |
| `/links` | Enlaces de autoevaluación pública (token, expiración, envíos) | `/api/links` |
| `/self-assessment/:token` | Formulario público anónimo de autoevaluación (7 aspectos) | `/api/public/links/{token}` |
| `/api-tokens` | Tokens personales de API (se muestran una sola vez, hash en BD) | `/api/api-tokens` |
| `/webhooks` | Webhooks firmados con HMAC, prueba y registro de entregas | `/api/webhooks` |
| `/team` | Equipo e invitaciones por rol (admin/editor/viewer) | `/api/invitations` |
| `/accept-invitation/:token` | Aceptación pública de invitación por token | `/api/invitations/token/{token}` |
| MCP `/api/mcp` | Servidor MCP JSON-RPC 2.0 de solo lectura (JWT o token de API) | `/api/mcp` |

El dashboard muestra tendencia, radar de aspectos y un resumen del sistema de gestión. Las evaluaciones pueden asociarse opcionalmente a una sede y las enviadas desde enlaces públicos quedan registradas en el historial con su respondiente. El modo invitado (`?mode=guest`) replica validaciones, reglas de negocio y datos de ejemplo sin requerir Supabase. Las sugerencias del asistente son orientativas (`source: reglas` o `source: llm` si está configurado un proveedor) y requieren revisión humana antes de convertirlas en planes o no conformidades. Los archivos de Documentos se suben al bucket configurado; en modo invitado la subida se simula localmente con una URL temporal.

## Migraciones de Supabase

Las migraciones están en `supabase/migrations/` y deben aplicarse en orden. Para habilitar las Fases 1 y 2 en un proyecto Supabase existente es obligatorio aplicar:

- `009_roadmap_phase1.sql`: tabla `processes` (con RLS) y campos 5W2H/progreso/evidencia/fecha de inicio en `action_plans`.
- `010_roadmap_phase2.sql`: tablas `risks`, `nonconformities`, `audits`, `audit_findings`, `documents` y `suppliers` (con RLS por propietario, índices y restricciones).
- `011_roadmap_phase3.sql`: tablas `training_records` y `document_acknowledgments` (con RLS por propietario).
- `012_roadmap_phase3b.sql`: tablas `sites` y `public_links` (con RLS), y columnas `site_id`, `public_link_id` y `respondent_name` en `evaluations`.
- `013_roadmap_phase3d.sql`: tablas `api_tokens`, `webhooks` y `webhook_deliveries` (con RLS).
- `014_roadmap_phase3e.sql`: tabla `invitations` (con RLS).

Todas las migraciones de roadmap son idempotentes y seguras de re-ejecutar. Los tokens de API se envían como `Authorization: Bearer gpp_...` (solo se guarda su hash SHA-256); los webhooks reciben eventos firmados con `X-GPP-Signature: sha256=<HMAC-SHA256 del cuerpo>`. Los envíos del formulario público se insertan desde el backend usando el cliente de servidor, por lo que en producción se requiere `SUPABASE_SERVICE_KEY`. Aplicarlas con la CLI de Supabase (`supabase db push`) o ejecutando el SQL en el editor del proyecto. El esquema base para instalaciones nuevas está en `backend/supabase_schema.sql`.

## MCP, roles e invitaciones

- **MCP JSON-RPC 2.0:** `POST /api/mcp` con `Authorization: Bearer <JWT o token gpp_...>`. Soporta `initialize`, `notifications/initialized`, `ping`, `tools/list` y `tools/call` con herramientas de solo lectura y alcance del propietario: `get_summary`, `list_nonconformities`, `list_risks` y `list_action_plans`.
  ```bash
  # Inicializar sesión MCP
  curl -X POST "$API_URL/api/mcp" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
    -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'

  # Listar herramientas disponibles
  curl -X POST "$API_URL/api/mcp" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
    -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'

  # Invocar get_summary (sin evaluation_id usa la última evaluación del propietario)
  curl -X POST "$API_URL/api/mcp" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
    -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_summary","arguments":{}}}'
  ```
- **Roles:** `owner`, `admin` y `editor` pueden operar; `viewer` es de solo lectura (bloquea POST/PUT/PATCH/DELETE salvo login, aceptación de invitación y MCP). Las invitaciones se gestionan desde `/team` por `owner`/`admin`; el invitado acepta en `/accept-invitation/:token` con su correo. No comparte datos entre usuarios: cada cuenta sigue siendo dueña de sus registros.

## Inicio rápido (desarrollo local)

Requisitos: Python 3.12+, Node.js 20+ (Docker usa Node 22) y `npm`.

### Backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # completar SUPABASE_URL y SUPABASE_ANON_KEY
uvicorn main:app --reload --port 8000
```

El backend valida al arrancar que `SUPABASE_URL` y `SUPABASE_ANON_KEY` estén definidos; si faltan, el proceso no inicia. Healthcheck: `GET http://localhost:8000/health`.

### Frontend

```bash
cd frontend
npm ci
cp .env.example .env   # completar VITE_API_URL, VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY
npm run dev
```

El servidor de desarrollo de Vite corre en `http://localhost:5173` y reenvía `/api` hacia `http://localhost:8000`.

### Verificación

```bash
cd backend && python -m compileall -q app main.py && python -m pytest -q
cd frontend && npm run build
```

El backend incluye pruebas de propiedad/RLS, reglas de negocio de todos los módulos, reportes PDF/Excel y contrato de migraciones; el frontend se valida con TypeScript + build y pruebas funcionales Playwright en modo invitado.

## Variables de entorno

### Backend

| Variable | Requerida | Descripción |
| --- | --- | --- |
| `SUPABASE_URL` | Sí | URL del proyecto Supabase. |
| `SUPABASE_ANON_KEY` | Sí | Clave anónima pública de Supabase. |
| `SUPABASE_SERVICE_KEY` | Recomendada | Clave service-role para operaciones de servidor con verificación de propiedad; no exponer al cliente. |
| `BOOTSTRAP_OWNER_EMAIL` | Eliminada | Ya no se usa: `POST /api/auth/signup` está deshabilitado (403); el `owner` inicial se asigna solo con `public.bootstrap_owner(user_id, email)` tras verificar el correo en Supabase Auth. |
| `CORS_ORIGINS` | Opcional | Orígenes permitidos separados por coma (por ejemplo `http://localhost:8080,https://app.example.com`). |
| `PORT` | Opcional | Puerto HTTP del backend; por defecto `8080` (Railway lo inyecta automáticamente). |
| `WEB_CONCURRENCY` | Opcional | Número de workers de Uvicorn; por defecto `2`. |
| `RESEND_API_KEY` | Opcional | Habilita el envío de correos con Resend; si está vacío, los envíos quedan deshabilitados. |
| `RESEND_FROM_EMAIL` | Opcional | Remitente de los correos; por defecto `onboarding@resend.dev`. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Opcional | Credenciales para inicio de sesión con Google. |
| `VERCEL_URL` / `RAILWAY_PUBLIC_DOMAIN` | Opcional | Dominios públicos que se agregan automáticamente a CORS. |
| `SUPABASE_DB_PASSWORD` | Opcional | Contraseña de base de datos solo para tareas administrativas. |
| `SUPABASE_STORAGE_BUCKET` | Opcional | Bucket privado de Supabase Storage para archivos subidos desde Documentos (por defecto `gpp-files`; requiere bucket privado y URLs firmadas). |
| `LLM_API_KEY` | Opcional | Clave de un proveedor compatible con OpenAI. Si está vacía, el asistente usa reglas deterministas. |
| `LLM_BASE_URL` | Opcional | URL base del proveedor LLM (por defecto `https://api.openai.com/v1`). |
| `LLM_MODEL` | Opcional | Modelo a usar (por defecto `gpt-4o-mini`). |
| `LLM_TIMEOUT_SECONDS` | Opcional | Timeout de llamadas LLM en segundos (por defecto `20`). |

### Frontend (build-time)

| Variable | Descripción |
| --- | --- |
| `VITE_API_URL` | URL pública de la API (`http://localhost:8000` en local). |
| `VITE_SUPABASE_URL` | URL del proyecto Supabase. |
| `VITE_SUPABASE_ANON_KEY` | Clave anónima pública de Supabase. |

Las variables `VITE_*` se incorporan al bundle **en tiempo de compilación**; cambiarlas requiere reconstruir la imagen o el bundle (`npm run build`).

## Docker y Docker Compose

Construir y levantar ambos servicios:

```bash
docker compose config -q          # valida la configuración
export SUPABASE_URL="https://tu-proyecto.supabase.co"
export SUPABASE_ANON_KEY="tu-anon-key"
export SUPABASE_SERVICE_KEY="tu-service-key"
export VITE_SUPABASE_URL="$SUPABASE_URL"
export VITE_SUPABASE_ANON_KEY="$SUPABASE_ANON_KEY"
docker compose up --build
```

También se puede usar el archivo `backend/.env` como origen de las variables de interpolación:

```bash
docker compose --env-file backend/.env up --build
```

Servicios resultantes:

- **Frontend:** `http://localhost:8080` (contenedor escucha en `8080`; rutas SPA como `/login` resuelven a `index.html`).
- **Backend:** `http://localhost:8000` (contenedor escucha en `8080`; healthcheck `GET /health`).

Notas de Docker:

- El backend usa `python:3.12-slim`, instala `backend/requirements.txt` en una capa cacheada, corre como usuario no root y expone `PORT` (por defecto `8080`) y `WEB_CONCURRENCY` (por defecto `2`). Su `HEALTHCHECK` consulta `/health` con la librería estándar de Python.
- El frontend se compila en una etapa `node:22-alpine` con `npm ci && npm run build` y se sirve con `nginx-unprivileged` (usuario no root, puerto `8080`). Los argumentos de build `VITE_API_URL`, `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` se pasan desde Compose.
- Los archivos `.env*`, `node_modules`, `dist`, `.git`, cachés y directorios de documentación quedan excluidos mediante `.dockerignore`; ninguna credencial se copia a las imágenes.
- Para cambiar un `VITE_*` en Docker hay que reconstruir la imagen (`docker compose build frontend`).

## Rendimiento

- **Backend:** capa de dependencias separada del código, `--no-cache-dir`, `PYTHONDONTWRITEBYTECODE=1`, `PYTHONUNBUFFERED=1` y workers de Uvicorn configurables (`WEB_CONCURRENCY`, 2 por defecto).
- **Frontend:** build multi-stage con `npm ci` y bundle estático sin Node en producción; gzip para HTML/CSS/JS/JSON/SVG; caché inmutable de un año para `/assets/` con hash y de 30 días para `/brand/` y `/fonts/`; `Cache-Control: no-cache` para `index.html`; fuentes Montserrat autoalojadas (sin CDN externo) y carga diferida de rutas para reducir el bundle inicial.
- **Entrega:** cabeceras `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` y `Permissions-Policy`; `client_max_body_size 5m` para permitir la carga del logo en base64.

## Despliegue (preparación)

- **Backend en Railway:** `railway.json` usa el `Dockerfile` de la raíz, el puerto inyectado por `PORT` y el healthcheck `/health`. Configurar en Railway las variables de la tabla del backend (`SUPABASE_*`, `CORS_ORIGINS`, `WEB_CONCURRENCY`, etc.).
- **Frontend en Vercel:** mantener Root Directory en `frontend` (usa `frontend/vercel.json` para las reescrituras SPA). Definir `VITE_API_URL`, `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` en el entorno de build.
- **Docker en servidor propio:** publicar `8000` solo si se necesita acceso directo a la API y servir el frontend en `8080`; pasar las credenciales en tiempo de despliegue, nunca en la imagen.

El repositorio deja la configuración preparada para estos despliegues; no incluye credenciales ni ejecuta el despliegue automáticamente.

## Notas de seguridad

- No subir archivos `.env`, claves service-role ni secretos al repositorio.
- `SUPABASE_SERVICE_KEY` es una credencial de servidor: solo debe usarse en el backend, nunca en el frontend.
- Las tablas de Supabase están protegidas con Row Level Security y las operaciones del backend verifican la propiedad de los recursos.
