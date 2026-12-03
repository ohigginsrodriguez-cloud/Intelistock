FROM python:3.12-slim AS dependencies

ENV VIRTUAL_ENV=/opt/venv
ENV PATH="$VIRTUAL_ENV/bin:$PATH"

RUN python -m venv "$VIRTUAL_ENV"
COPY backend/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir --timeout 120 --retries 5 -r /tmp/requirements.txt
# Installers and bundled test suites are not needed by the running application.
RUN python -m pip uninstall -y pip setuptools wheel \
    && find "$VIRTUAL_ENV" -type d \( -name tests -o -name __pycache__ \) \
       -prune -exec rm -rf {} +

FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    VIRTUAL_ENV=/opt/venv \
    PATH="/opt/venv/bin:$PATH"

WORKDIR /app
COPY --from=dependencies /opt/venv /opt/venv
RUN groupadd --system app && useradd --system --gid app app
COPY --chown=app:app backend/ .
RUN mkdir -p /app/ml/models && chown -R app:app /app/ml/models
USER app

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3)"
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
