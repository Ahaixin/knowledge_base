"""数据看板统计接口：按角色返回不同范围的真实统计数据。"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status

from app.auth.dependencies import get_auth_repository, get_current_user

router = APIRouter(prefix="/api/stats", tags=["数据统计"])

UserDep = Depends(get_current_user)
RepoDep = Depends(get_auth_repository)


@router.get("/dashboard")
def dashboard_stats(
    user: dict[str, Any] = UserDep,
    repo: Any = RepoDep,
) -> dict[str, Any]:
    role = user.get("role")
    if role not in {"admin", "director", "teacher"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="当前角色无权查看数据看板"
        )
    result: dict[str, Any] = {
        "role": role,
        "scope": ["mine"],
        "mine": repo.stats_for_user(user["user_id"]),
    }
    if role == "director":
        result["scope"] = ["mine", "library"]
        result["library"] = repo.stats_library(user)
    elif role == "admin":
        result["scope"] = ["mine", "system"]
        result["system"] = repo.stats_system()
    return result


__all__ = ["router"]
