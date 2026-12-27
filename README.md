# GPP · Gestión Por Procesos

Aplicación web para evaluar, visualizar y dar seguimiento a la **Gestión Por Procesos (GPP)** del Colegio Mayor de Antioquia. Incluye evaluación por matrices administrativas y operativas, resultados con gráficos, planes de acción, benchmarking, plantillas, programación de recordatorios y exportación a PDF/Excel.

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

## Variables de entorno

### Backend

| Variable | Requerida | Descripción |
| --- | --- | --- |
| `SUPABASE_URL` | Sí | URL del proyecto Supabase. |
| `SUPABASE_ANON_KEY` | Sí | Clave anónima pública de Supabase. |
| `SUPABASE_SERVICE_KEY` | Recomendada | Clave service-role para operaciones de servidor con verificación de propiedad; no exponer al cliente. |
| `BOOTSTRAP_OWNER_EMAIL` | Opcional | Correo que recibe el rol `owner` en `POST /api/auth/signup`; vacío significa que todo registro nace como `editor`. |
| `CORS_ORIGINS` | Opcional | Orígenes permitidos separados por coma (por ejemplo `http://localhost:8080,https://app.example.com`). |
| `PORT` | Opcional | Puerto HTTP del backend; por defecto `8080` (Railway lo inyecta automáticamente). |
| `WEB_CONCURRENCY` | Opcional | Número de workers de Uvicorn; por defecto `2`. |
| `RESEND_API_KEY` | Opcional | Habilita el envío de correos con Resend; si está vacío, los envíos quedan deshabilitados. |
| `RESEND_FROM_EMAIL` | Opcional | Remitente de los correos; por defecto `onboarding@resend.dev`. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Opcional | Credenciales para inicio de sesión con Google. |
| `VERCEL_URL` / `RAILWAY_PUBLIC_DOMAIN` | Opcional | Dominios públicos que se agregan automáticamente a CORS. |
| `SUPABASE_DB_PASSWORD` | Opcional | Contraseña de base de datos solo para tareas administrativas. |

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
