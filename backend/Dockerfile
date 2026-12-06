# MarsVision AI — FastAPI backend as a container (used by Render, see ../render.yaml).
FROM python:3.12-slim

WORKDIR /app
# Dependencies first: Docker re-uses this slow layer until requirements-deploy.txt changes.
COPY requirements-deploy.txt .
RUN pip install --no-cache-dir -r requirements-deploy.txt

COPY . .
# The host sets $PORT; 8000 is the fallback for running the image by hand.
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
