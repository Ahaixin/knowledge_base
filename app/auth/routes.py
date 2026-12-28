"""共享认证路由：/api/auth/*，可由导入服务或查询服务挂载。"""

from __future__ import annotations

import re
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel, Field

from app.auth.dependencies import get_current_user, require_admin, validate_role_value, _client_ip
from app.auth.rbac import DOC_TYPES, ROLES, VISIBILITIES
from app.auth.security import (
    create_access_token,
    hash_password,
    verify_dummy_password,
    verify_password,
)
from app.auth.dependencies import get_auth_repository
from app.clients.mongo_auth_utils import AuthRepository
from app.clients.minio_utils import delete_object, generate_presigned_get_url, put_bytes

RepoDep = Depends(get_auth_repository)

router = APIRouter(prefix="/api/auth", tags=["认证"])

_USERNAME_RE = re.compile(r"^[a-zA-Z0-9_.-]{3,32}$")
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class RegisterRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=32)
    password: str = Field(..., min_length=8, max_length=128)
    email: str = Field(..., min_length=5, max_length=120)
    display_name: str = Field(default="", max_length=64)
    department: str = Field(default="", max_length=64)


class UserOut(BaseModel):
    user_id: str
    username: str
    email: str
    display_name: str
    role: str
    department: str
    is_active: bool
    created_at: Any
    last_login_at: Any
    avatar_url: str | None = None


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


def _validate_credentials(username: str, password: str) -> None:
    if not _USERNAME_RE.match(username):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="用户名须为 3-32 位字母、数字、下划线、点或连字符",
        )
    if len(password) < 8:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="密码长度至少 8 位")


@router.post("/register", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def register(
    body: RegisterRequest,
    request: Request,
    repo: AuthRepository = RepoDep,
) -> dict[str, Any]:
    """学生自助注册；系统强制角色为 student，忽略任何 role 字段。"""
    _validate_credentials(body.username, body.password)
    if not _EMAIL_RE.match(body.email):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="邮箱格式不正确")
    if repo.username_exists(body.username):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="用户名已被占用")
    if repo.email_exists(body.email):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="邮箱已被注册")

    user = repo.create_user(
        username=body.username,
        email=body.email,
        hashed_password=hash_password(body.password),
        role="student",
        display_name=body.display_name.strip(),
        department=body.department.strip(),
    )
    repo.log_audit(
        actor_id=user["user_id"],
        actor_username=user["username"],
        action="register",
        target_type="user",
        target_id=user["user_id"],
        detail="学生自助注册",
        ip=_client_ip(request),
    )
    return user


@router.post("/login", response_model=TokenOut)
def login(
    request: Request,
    form: OAuth2PasswordRequestForm = Depends(),
    repo: AuthRepository = RepoDep,
) -> dict[str, Any]:
    raw = repo.find_by_username(form.username)
    if raw is None:
        verify_dummy_password(form.password)
        repo.log_audit(
            actor_id="",
            actor_username=form.username,
            action="login_failed",
            target_type="user",
            detail="用户名不存在",
            ip=_client_ip(request),
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="用户名或密码错误"
        )
    if not verify_password(form.password, raw.get("hashed_password")):
        repo.log_audit(
            actor_id=raw.get("user_id", ""),
            actor_username=form.username,
            action="login_failed",
            target_type="user",
            target_id=raw.get("user_id", ""),
            detail="密码错误",
            ip=_client_ip(request),
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="用户名或密码错误"
        )
    if not raw.get("is_active", True):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="账号已被停用")

    repo.update_last_login(raw["user_id"])
    token = create_access_token(raw["user_id"], extra_claims={"tv": int(raw.get("token_version", 0) or 0)})
    user = {
        "user_id": raw["user_id"],
        "username": raw["username"],
        "email": raw.get("email"),
        "display_name": raw.get("display_name") or raw["username"],
        "role": raw["role"],
        "department": raw.get("department") or "",
        "is_active": True,
        "created_at": raw.get("created_at"),
        "last_login_at": raw.get("last_login_at"),
        "avatar_url": _avatar_url(raw),
    }
    repo.log_audit(
        actor_id=user["user_id"],
        actor_username=user["username"],
        action="login",
        target_type="user",
        target_id=user["user_id"],
        ip=_client_ip(request),
    )
    return {"access_token": token, "token_type": "bearer", "user": user}


@router.get("/me", response_model=UserOut)
def me(
    user: dict[str, Any] = Depends(get_current_user),
    repo: AuthRepository = RepoDep,
) -> dict[str, Any]:
    raw = repo.find_by_user_id(user["user_id"])
    if raw is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="用户不存在")
    return _user_out(raw)


@router.post("/logout")
def logout(
    user: dict[str, Any] = Depends(get_current_user),
    repo: AuthRepository = RepoDep,
) -> dict[str, Any]:
    """JWT 无状态，登出由前端移除 token；服务端仅记录审计。"""
    repo.log_audit(
        actor_id=user["user_id"],
        actor_username=user["username"],
        action="logout",
        target_type="user",
        target_id=user["user_id"],
    )
    return {"ok": True}


_AVATAR_MIME_TO_EXT = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
}
_AVATAR_MAX_BYTES = 2 * 1024 * 1024


def _avatar_url(raw: dict[str, Any]) -> str | None:
    """头像对象存在时生成短时效预签名 URL；MinIO 不可用时返回 None 由前端回退首字母。"""
    obj = raw.get("avatar_object")
    if not obj:
        return None
    try:
        return generate_presigned_get_url(obj, expires_seconds=3600)
    except Exception:
        return None


def _user_out(raw: dict[str, Any]) -> dict[str, Any]:
    return {
        "user_id": raw["user_id"],
        "username": raw["username"],
        "email": raw.get("email"),
        "display_name": raw.get("display_name") or raw["username"],
        "role": raw["role"],
        "department": raw.get("department") or "",
        "is_active": bool(raw.get("is_active", True)),
        "created_at": raw.get("created_at"),
        "last_login_at": raw.get("last_login_at"),
        "avatar_url": _avatar_url(raw),
    }


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)


class ProfileUpdateRequest(BaseModel):
    display_name: str | None = Field(default=None, max_length=64)
    department: str | None = Field(default=None, max_length=64)


@router.patch("/me", response_model=UserOut)
def update_me(
    body: ProfileUpdateRequest,
    user: dict[str, Any] = Depends(get_current_user),
    repo: AuthRepository = RepoDep,
) -> dict[str, Any]:
    updates: dict[str, Any] = {}
    if body.display_name is not None:
        display_name = body.display_name.strip()
        if not display_name:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="显示名称不能为空")
        updates["display_name"] = display_name
    if body.department is not None:
        updates["department"] = body.department.strip()
    repo.update_user_profile(user["user_id"], updates)
    updated = repo.find_by_user_id(user["user_id"])
    if updated is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="用户不存在")
    repo.log_audit(
        actor_id=user["user_id"],
        actor_username=user["username"],
        action="profile_update",
        target_type="user",
        target_id=user["user_id"],
        detail=",".join(sorted(updates.keys())),
    )
    return _user_out(updated)


@router.post("/avatar", response_model=UserOut)
async def upload_avatar(
    file: UploadFile = File(...),
    user: dict[str, Any] = Depends(get_current_user),
    repo: AuthRepository = RepoDep,
) -> dict[str, Any]:
    mime = (file.content_type or "").split(";")[0].strip().lower()
    ext = _AVATAR_MIME_TO_EXT.get(mime)
    if not ext:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="仅支持 jpeg/png/webp 图片")
    data = await file.read()
    if not data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="头像文件为空")
    if len(data) > _AVATAR_MAX_BYTES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="头像大小不能超过 2MB")
    raw = repo.find_by_user_id(user["user_id"]) or {}
    old_obj = raw.get("avatar_object")
    new_obj = f"avatars/{user['user_id']}.{ext}"
    if not put_bytes(new_obj, data, mime):
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="头像上传失败，请稍后重试")
    if old_obj and old_obj != new_obj:
        delete_object(old_obj)
    repo.update_user_avatar(user["user_id"], new_obj)
    updated = repo.find_by_user_id(user["user_id"]) or raw
    repo.log_audit(
        actor_id=user["user_id"],
        actor_username=user["username"],
        action="avatar_update",
        target_type="user",
        target_id=user["user_id"],
        detail=new_obj,
    )
    return _user_out(updated)


@router.delete("/avatar", response_model=UserOut)
def remove_avatar(
    user: dict[str, Any] = Depends(get_current_user),
    repo: AuthRepository = RepoDep,
) -> dict[str, Any]:
    raw = repo.find_by_user_id(user["user_id"])
    if raw is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="用户不存在")
    old_obj = raw.get("avatar_object")
    if old_obj:
        delete_object(old_obj)
    repo.update_user_avatar(user["user_id"], None)
    updated = repo.find_by_user_id(user["user_id"]) or raw
    repo.log_audit(
        actor_id=user["user_id"],
        actor_username=user["username"],
        action="avatar_delete",
        target_type="user",
        target_id=user["user_id"],
    )
    return _user_out(updated)


@router.post("/change-password")
def change_password(
    body: ChangePasswordRequest,
    user: dict[str, Any] = Depends(get_current_user),
    repo: AuthRepository = RepoDep,
) -> dict[str, Any]:
    raw = repo.find_by_user_id(user["user_id"])
    if raw is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="用户不存在")
    if not verify_password(body.current_password, raw.get("hashed_password")):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="当前密码不正确")
    if len(body.new_password) < 8:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="新密码长度至少 8 位")
    repo.update_user_password(user["user_id"], hash_password(body.new_password))
    repo.log_audit(
        actor_id=user["user_id"],
        actor_username=user["username"],
        action="password_change",
        target_type="user",
        target_id=user["user_id"],
    )
    return {"ok": True}


class AdminCreateUserRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=32)
    password: str = Field(..., min_length=8, max_length=128)
    email: str = Field(..., min_length=5, max_length=120)
    display_name: str = Field(default="", max_length=64)
    department: str = Field(default="", max_length=64)
    role: str = Field(default="student")


class AdminUpdateUserRequest(BaseModel):
    role: str | None = None
    is_active: bool | None = None


@router.get("/admin/users", response_model=list[UserOut])
def admin_list_users(
    admin: dict[str, Any] = Depends(require_admin),
    repo: AuthRepository = RepoDep,
) -> list[dict[str, Any]]:
    """管理员查看全量用户。"""
    return [_user_out(u) for u in repo.list_users()]


@router.post("/admin/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def admin_create_user(
    body: AdminCreateUserRequest,
    request: Request,
    admin: dict[str, Any] = Depends(require_admin),
    repo: AuthRepository = RepoDep,
) -> dict[str, Any]:
    """管理员创建主任/教师/学生账号；不允许创建 admin（防提权）。"""
    _validate_credentials(body.username, body.password)
    if not _EMAIL_RE.match(body.email):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="邮箱格式不正确")
    role = validate_role_value(body.role)
    if role == "admin":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="不允许通过此接口创建管理员账号")
    if repo.username_exists(body.username):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="用户名已被占用")
    if repo.email_exists(body.email):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="邮箱已被注册")
    user = repo.create_user(
        username=body.username,
        email=body.email,
        hashed_password=hash_password(body.password),
        role=role,
        display_name=body.display_name.strip(),
        department=body.department.strip(),
    )
    repo.log_audit(
        actor_id=admin["user_id"],
        actor_username=admin["username"],
        action="create_user",
        target_type="user",
        target_id=user["user_id"],
        detail=f"role={role}",
        ip=_client_ip(request),
    )
    return _user_out(user)


@router.patch("/admin/users/{target_user_id}", response_model=UserOut)
def admin_update_user(
    target_user_id: str,
    body: AdminUpdateUserRequest,
    request: Request,
    admin: dict[str, Any] = Depends(require_admin),
    repo: AuthRepository = RepoDep,
) -> dict[str, Any]:
    """管理员调整角色或启停状态；禁止停用或降级自身。"""
    raw = repo.find_by_user_id(target_user_id)
    if raw is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="用户不存在")
    if target_user_id == admin["user_id"] and (body.is_active is False or (body.role and body.role != "admin")):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="不能停用或降级当前管理员账号")
    role = validate_role_value(body.role) if body.role is not None else None
    if role == "admin" and raw["role"] != "admin":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="不允许将用户提升为管理员")
    if role is not None:
        repo.update_user_role(target_user_id, role)
    if body.is_active is not None:
        repo.update_user_active(target_user_id, body.is_active)
    updated = repo.find_by_user_id(target_user_id) or raw
    repo.log_audit(
        actor_id=admin["user_id"],
        actor_username=admin["username"],
        action="update_user",
        target_type="user",
        target_id=target_user_id,
        detail=f"role={updated['role']} is_active={updated.get('is_active', True)}",
        ip=_client_ip(request),
    )
    return _user_out(updated)


@router.get("/admin/audit-logs")
def admin_audit_logs(
    limit: int = Query(default=100, ge=1, le=500),
    admin: dict[str, Any] = Depends(require_admin),
    repo: AuthRepository = RepoDep,
) -> dict[str, Any]:
    """管理员查看审计日志。"""
    items = repo.list_audit_logs(limit=limit)
    for item in items:
        item["_id"] = str(item.get("_id")) if item.get("_id") is not None else ""
    return {"items": items, "total": len(items)}


@router.get("/meta")
def auth_meta() -> dict[str, Any]:
    """返回前端表单可选项，避免前后端枚举漂移。"""
    return {
        "roles": sorted(ROLES),
        "doc_types": sorted(DOC_TYPES),
        "visibilities": sorted(VISIBILITIES),
    }


__all__ = ["router", "validate_role_value"]
