FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Non-root runtime user; /app is owned by the app user.
RUN groupadd --system app \
    && useradd --system --gid app --no-create-home app \
    && chown app:app /app

# Dependencies first so source changes reuse the cached pip layer.
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# Application code (no secrets: .env* files are excluded by .dockerignore).
COPY --chown=app:app backend/ ./

USER app

EXPOSE 8080

# Uses only the Python standard library so it works on python:3.12-slim.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import os, urllib.request; r = urllib.request.urlopen('http://127.0.0.1:' + os.environ.get('PORT', '8080') + '/health', timeout=4); r.read(); r.close()" || exit 1

# Shell wrapper is required so Railway's $PORT and WEB_CONCURRENCY expand at runtime.
CMD sh -c "uvicorn main:app --host 0.0.0.0 --port ${PORT:-8080} --workers ${WEB_CONCURRENCY:-2}"
