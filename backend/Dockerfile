# Build from repository root:
#   docker build -f backend/Dockerfile .

FROM node:22-alpine AS frontend
WORKDIR /fe
COPY frontend/package.json frontend/package-lock.json /fe/
RUN npm ci
COPY frontend/ /fe/
RUN npm run build

FROM python:3.12-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends gcc libc6-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY backend/requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt

COPY backend/ /app/
COPY --from=frontend /fe/dist /frontend/dist
RUN gcc -std=c11 -Wall -Wextra -shared -fPIC -O2 -o /app/allocator.so /app/allocator.c

ENV PORT=5000
ENV FRONTEND_DIST=/frontend/dist
EXPOSE 5000

# Single worker ensures every HTTP request shares the same in-memory C pool.
# Shell form honors Render/platform dynamic $PORT.
CMD ["sh", "-c", "exec gunicorn -b 0.0.0.0:${PORT:-5000} --workers 1 --threads 4 app:app"]
