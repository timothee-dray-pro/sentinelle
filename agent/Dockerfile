FROM python:3.15-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY sentinelle_agent ./sentinelle_agent
COPY agent.docker.yaml ./agent.yaml
# /var/log/sentinelle is a volume shared with the simulator (uid 10002) which writes the logs:
# both images give it the same owner so the volume is writable whichever container mounts it first.
RUN useradd --system --uid 10001 agent \
    && mkdir -p /var/lib/sentinelle /var/log/sentinelle \
    && chown agent /var/lib/sentinelle \
    && chown 10002 /var/log/sentinelle
USER agent
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD ["python", "-m", "sentinelle_agent", "healthcheck", "--config", "agent.yaml"]
CMD ["python", "-m", "sentinelle_agent", "run", "--config", "agent.yaml"]
