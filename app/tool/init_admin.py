"""初始化首个管理员账号（幂等）。

用法：PYTHONPATH=. uv run python -m app.tool.init_admin
读取 ADMIN_USERNAME / ADMIN_PASSWORD，不设默认弱口令。
"""

from __future__ import annotations

import os
import sys

from dotenv import load_dotenv

load_dotenv()

from app.auth.security import hash_password  # noqa: E402
from app.clients.mongo_auth_utils import get_auth_repository  # noqa: E402


def main() -> int:
    username = os.getenv("ADMIN_USERNAME", "").strip()
    password = os.getenv("ADMIN_PASSWORD", "")
    if not username or not password:
        print("错误：请先在 .env 或环境变量中配置 ADMIN_USERNAME 与 ADMIN_PASSWORD", file=sys.stderr)
        return 1
    if len(password) < 8:
        print("错误：ADMIN_PASSWORD 长度至少 8 位", file=sys.stderr)
        return 1

    repo = get_auth_repository()
    existing = repo.find_by_username(username)
    if existing is not None:
        if existing.get("role") != "admin" or not existing.get("is_active", True):
            repo.db["users"].update_one(
                {"user_id": existing["user_id"]},
                {"$set": {"role": "admin", "is_active": True}},
            )
            print(f"已将账号 {username} 设为启用状态的管理员")
        else:
            print(f"管理员账号 {username} 已存在，无需初始化")
        return 0

    email = os.getenv("ADMIN_EMAIL", "").strip() or f"{username}@localhost.invalid"
    if repo.email_exists(email):
        print("错误：ADMIN_EMAIL 对应邮箱已被占用", file=sys.stderr)
        return 1

    repo.create_user(
        username=username,
        email=email,
        hashed_password=hash_password(password),
        role="admin",
        display_name="系统管理员",
        department="",
        is_active=True,
    )
    repo.log_audit(
        actor_id="",
        actor_username=username,
        action="init_admin",
        target_type="user",
        detail="初始化管理员账号",
    )
    print(f"管理员账号 {username} 创建成功")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
