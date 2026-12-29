# GPP production release

The two Vercel projects were deployed independently via CLI from main at 0499046.
A push to GitHub alone does not publish either release.

For aplicacion-gpp-api, stage backend/app and backend/main.py in an empty
directory. Put the three configuration files from this directory beside main.py.
Exclude .env* from uploads. Keep runtime requirements synchronized with backend
imports. This release omits unused pandas, numpy and test packages.
Link only to aplicacion-gpp-api. Set SUPABASE_URL, SUPABASE_ANON_KEY (the
publishable key), SUPABASE_SERVICE_KEY (production secret only) and CORS_ORIGINS
(https://aplicacion-gpp.vercel.app). Verify /health, /api/benchmarks/sectors/list
and a 401 from /api/auth/me without a session.

For aplicacion-gpp, stage frontend/ under an empty root, link the root to
aplicacion-gpp and keep the Vercel project root setting at frontend (Vite, dist).
Set VITE_API_URL=https://aplicacion-gpp-api.vercel.app, VITE_SUPABASE_URL and
VITE_SUPABASE_ANON_KEY. Never supply the service key. Check /login and deep links.

The hosted database was initialized via the guarded SQL Editor baseline through
017, with private bucket gpp-files. Do not replay bootstrap on this database.
Use forward migrations after reconciling history and backing up data.
