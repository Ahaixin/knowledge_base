# 掌柜智库应用服务镜像
# 基于 python:3.13-slim，使用 uv 同步 uv.lock 保证依赖可复现
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_LINK_MODE=copy \
    PROJECT_ROOT=/app

WORKDIR /app

RUN sed -i 's|deb.debian.org|mirrors.aliyun.com|g; s|security.debian.org|mirrors.aliyun.com|g' /etc/apt/sources.list.d/debian.sources \
    && apt-get update && apt-get install -y --no-install-recommends \
    curl \
    build-essential \
    && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --python 3.13

COPY app ./app
COPY prompts ./prompts
COPY doc ./doc

ENV PATH="/app/.venv/bin:$PATH"

EXPOSE 8000 8001

CMD ["python", "-m", "app.query_process.api.query_service"]
