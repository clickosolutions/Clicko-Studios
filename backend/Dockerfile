# Clicko Studios API (FastAPI). Build from the repository root:
#   docker build -f backend/Dockerfile -t clicko-studios .
# Media, speech, vision and LLM jobs run in their own worker images under workers/.
FROM python:3.11-slim-bookworm

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates dumb-init ffmpeg fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 10001 --create-home clicko

# Same layout as the worker images: modules resolve the repository root as /opt/clicko.
WORKDIR /opt/clicko
COPY backend/requirements.txt ./backend/requirements.txt
COPY backend/requirements-surface-tracking.txt ./backend/requirements-surface-tracking.txt
RUN pip install --no-cache-dir --requirement backend/requirements.txt --requirement backend/requirements-surface-tracking.txt
COPY backend/app ./backend/app
COPY backend/alembic ./backend/alembic
COPY backend/alembic.ini ./backend/alembic.ini
COPY docs/studios/knowledge/reference-evidence ./docs/studios/knowledge/reference-evidence
COPY workers/direction-render/package-lock.json ./workers/direction-render/package-lock.json
RUN install -d -o clicko -g clicko /var/lib/clicko

ENV PYTHONPATH="/opt/clicko/backend" \
    ENVIRONMENT="production" \
    FFMPEG_PATH="/usr/bin/ffmpeg" \
    FFPROBE_PATH="/usr/bin/ffprobe"

USER clicko
WORKDIR /opt/clicko/backend
EXPOSE 8000
ENTRYPOINT ["/usr/bin/dumb-init", "--"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health/ready', timeout=4).status == 200 else 1)"
CMD ["uvicorn", "app.studio_app:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
