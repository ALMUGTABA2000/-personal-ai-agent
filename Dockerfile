FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 WEB_DIR=/app/web
WORKDIR /app
COPY agent_python/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt && mkdir -p /app/web
COPY agent_python/ ./
COPY index.html app.js config.js styles.css manifest.webmanifest ./web/
COPY assets/ ./web/assets/
EXPOSE 8000
CMD ["sh", "-c", "uvicorn app.api:app --host 0.0.0.0 --port ${PORT:-8000}"]
