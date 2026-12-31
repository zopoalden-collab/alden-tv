FROM node:22-alpine AS frontend
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY index.html vite.config.js ./
COPY public ./public
COPY src ./src
RUN npm run build

FROM python:3.12-slim
WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    ALDEN_HOST=0.0.0.0 \
    ALDEN_PORT=8000

COPY requirements.txt ./
RUN pip install -r requirements.txt

COPY alden_server.py ./
COPY alden ./alden
COPY streams ./streams
COPY tools ./tools
COPY data ./data
COPY THIRD_PARTY_NOTICES.md README.md ./
COPY --from=frontend /app/dist ./dist

RUN python3 -m compileall -q alden_server.py alden streams

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD python3 -c "import os, sys, urllib.request; p = (os.environ.get('PORT') or '').strip() or (os.environ.get('ALDEN_PORT') or '').strip(); p = p if p.isdigit() and 1 <= int(p) <= 65535 else '8000'; r = urllib.request.urlopen(f'http://127.0.0.1:{p}/api/health', timeout=4); code = r.status; r.close(); sys.exit(0 if 200 <= code < 300 else 1)"
CMD ["python3", "alden_server.py"]
