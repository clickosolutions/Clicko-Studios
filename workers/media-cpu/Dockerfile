FROM debian:bookworm-slim

USER root
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates dumb-init ffmpeg fonts-dejavu-core python3 python3-pip python3-venv \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 10001 --create-home clicko

WORKDIR /opt/clicko
COPY backend/requirements.txt ./backend/requirements.txt
RUN python3 -m venv /opt/clicko/venv \
    && /opt/clicko/venv/bin/pip install --no-cache-dir --requirement backend/requirements.txt
COPY backend/requirements-edit-analysis-linux-x86_64.lock ./backend/requirements-edit-analysis.lock
RUN python3 -m venv /opt/clicko/edit-analysis \
    && /opt/clicko/edit-analysis/bin/pip install --no-cache-dir --only-binary=:all: --require-hashes --requirement backend/requirements-edit-analysis.lock
COPY backend/app ./backend/app
COPY docs/studios/knowledge/reference-evidence ./docs/studios/knowledge/reference-evidence
COPY workers/media-cpu/worker.manifest.json ./worker-manifest.json
COPY workers/media-cpu/blender.manifest.json ./blender-worker-manifest.json
RUN install -d -o clicko -g clicko /var/lib/clicko /tmp/clicko-media

ENV PATH="/opt/clicko/venv/bin:${PATH}" \
    PYTHONPATH="/opt/clicko/backend" \
    OBJECT_STORAGE_BACKEND="s3" \
    STUDIO_ISOLATED_QUEUES_ENABLED="true" \
    STUDIO_WORKER_MANIFEST_PATH="/opt/clicko/worker-manifest.json" \
    STUDIO_WORKER_CAPABILITY="media_cpu" \
    CLICKO_EDIT_ANALYSIS_PYTHON="/opt/clicko/edit-analysis/bin/python" \
    FFMPEG_PATH="/usr/bin/ffmpeg" \
    FFPROBE_PATH="/usr/bin/ffprobe" \
    TMPDIR="/tmp/clicko-media"

USER clicko
WORKDIR /opt/clicko/backend
ENTRYPOINT ["/usr/bin/dumb-init", "--"]
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
    CMD celery -A app.celery_app:celery_app inspect ping --destination "celery@$HOSTNAME" --timeout 5 | grep -q pong
CMD ["celery", "-A", "app.celery_app:celery_app", "worker", "--loglevel=INFO", "--queues=studio.media.cpu", "--concurrency=1", "--prefetch-multiplier=1"]
