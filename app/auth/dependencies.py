"""FastAPI 鉴权依赖：两个业务服务共用。"""

from __future__ import annotations

from typing import Any

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer

from app.auth.config import auth_config
from app.auth.rbac import can_manage_users, is_valid_role
from app.auth.security import InvalidTokenError, decode_access_token
import app.clients.mongo_auth_utils as mongo_auth_utils

def get_auth_repository() -> Any:
    """可覆写的仓储依赖入口，便于单元测试替身注入。"""
    return mongo_auth_utils.get_auth_repository()

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else ""


async def get_current_user(
    request: Request,
    token: str | None = Depends(oauth2_scheme),
    repo: Any = Depends(get_auth_repository),
) -> dict[str, Any]:
    """解析 Bearer JWT 并回查 MongoDB 确认用户存在且已激活。"""
    credentials_error = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="未登录或登录已过期，请重新登录",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if not token:
        raise credentials_error
    try:
        payload = decode_access_token(token)
    except InvalidTokenError as exc:
        raise credentials_error from exc

    user_id = payload.get("sub")
    if not user_id:
        raise credentials_error
    raw_user = repo.find_by_user_id(str(user_id))
    if raw_user is None:
        raise credentials_error
    if not raw_user.get("is_active", True):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="账号已被停用，请联系管理员"
        )
    changed_at = raw_user.get("password_changed_at")
    if changed_at is not None:
        # 改密码时 token_version +1；旧令牌缺少 tv 或版本不匹配一律失效。
        current_version = int(raw_user.get("token_version", 0) or 0)
        token_version = payload.get("tv")
        if token_version is None or int(token_version) != current_version:
            raise credentials_error
    user = {
        "user_id": raw_user["user_id"],
        "username": raw_user["username"],
        "email": raw_user.get("email"),
        "display_name": raw_user.get("display_name") or raw_user["username"],
        "role": raw_user.get("role"),
        "department": raw_user.get("department") or "",
        "is_active": bool(raw_user.get("is_active", True)),
    }
    request.state.user = user
    return user


def require_roles(*roles: str):
    """角色白名单依赖；返回依赖工厂。"""
    allowed = set(roles)

    def _checker(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        if user.get("role") not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN, detail="当前角色无权执行此操作"
            )
        return user

    return _checker


def require_admin(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    if not can_manage_users(user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="仅管理员可执行此操作")
    return user


def validate_role_value(role: str) -> str:
    if not is_valid_role(role):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="无效的角色类型")
    return role


def configure_cors(app: Any) -> None:
    """收敛 CORS，不再使用 allow_origins=['*']。"""
    from fastapi.middleware.cors import CORSMiddleware

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(auth_config.cors_origins),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
