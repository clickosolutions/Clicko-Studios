# Build from the repository root. The base contains only the Blender executable and its libraries.
ARG BLENDER_BASE=clicko-blender:local
FROM ${BLENDER_BASE}
WORKDIR /opt/clicko-blender
COPY workers/blender/render_queue.py .
COPY backend/app/providers/studios/blender_render_entry.py .
RUN install -d -o 10001 -g 10001 /exchange
ENV CLICKO_BLENDER_SPOOL=/exchange HOME=/tmp BLENDER_USER_CONFIG=/tmp/blender-config
USER 10001:10001
HEALTHCHECK --interval=5s --timeout=3s CMD ["/usr/bin/python3", "render_queue.py", "--check"]
ENTRYPOINT ["/usr/bin/python3", "render_queue.py"]
