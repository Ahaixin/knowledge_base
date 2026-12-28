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

RUN pip install --no-cache-dir -i https://pypi.tuna.tsinghua.edu.cn/simple uv==0.13.7

COPY pyproject.toml uv.lock ./
# 从锁文件导出依赖，跳过 CUDA 版 torch/nvidia 包，改用 PyTorch CPU wheel，
# 避免在无 GPU 的 Linux 服务器上拉取数 GB 的 CUDA 运行库（镜像体积大幅减小）。
RUN uv export --frozen --no-dev --no-hashes --no-emit-project -o /tmp/requirements.txt \
    && grep -vE '^(torch|torchaudio|torchvision|nvidia-|triton)' /tmp/requirements.txt > /tmp/requirements-notorch.txt \
    && uv venv --python 3.13 /app/.venv \
    && uv pip install --python /app/.venv/bin/python --no-cache --default-index https://pypi.tuna.tsinghua.edu.cn/simple -r /tmp/requirements-notorch.txt \
    && uv pip install --python /app/.venv/bin/python --no-cache --no-deps --torch-backend cpu torch==2.10.0 torchvision==0.25.0 torchaudio==2.10.0 \
    && rm -f /tmp/requirements.txt /tmp/requirements-notorch.txt

COPY app ./app
COPY prompts ./prompts
RUN mkdir -p /app/doc

ENV PATH="/app/.venv/bin:$PATH"

EXPOSE 8000 8001

CMD ["python", "-m", "app.query_process.api.query_service"]
