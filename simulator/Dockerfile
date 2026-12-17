FROM python:3.15-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY sentinelle_simulator ./sentinelle_simulator
RUN useradd --system --create-home --uid 10002 simulator \
    && mkdir -p /var/log/sentinelle /var/lib/sentinelle/ground-truth \
    && chown simulator /var/log/sentinelle /var/lib/sentinelle/ground-truth
ENV SIMULATOR_LOG_DIR=/var/log/sentinelle SIMULATOR_TRUTH_DIR=/var/lib/sentinelle/ground-truth
USER simulator
EXPOSE 5001
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD ["python", "-c", "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:5001/ready', timeout=2).status == 200 else 1)"]
CMD ["gunicorn", "--bind", "0.0.0.0:5001", "--workers", "1", "--threads", "4", "--access-logfile", "-", "sentinelle_simulator.app:build()"]
