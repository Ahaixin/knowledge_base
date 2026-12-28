"""RBAC 权限判定唯一真源。"""

from __future__ import annotations

from typing import Any, Iterable, Literal

Role = Literal["admin", "director", "teacher", "student"]
DocType = Literal["outline", "lesson_plan", "question_bank", "other"]
Visibility = Literal["public", "role", "private"]

ROLES: frozenset[str] = frozenset({"admin", "director", "teacher", "student"})
DOC_TYPES: frozenset[str] = frozenset({"outline", "lesson_plan", "question_bank", "other"})
VISIBILITIES: frozenset[str] = frozenset({"public", "role", "private"})

ROLE_UPLOAD_TYPES: dict[str, frozenset[str]] = {
    "admin": DOC_TYPES,
    "director": DOC_TYPES,
    "teacher": frozenset({"lesson_plan", "question_bank", "other"}),
    "student": frozenset(),
}

ROLE_LABELS: dict[str, str] = {
    "admin": "管理员",
    "director": "主任",
    "teacher": "教师",
    "student": "学生",
}

DOC_TYPE_LABELS: dict[str, str] = {
    "outline": "大纲",
    "lesson_plan": "教案",
    "question_bank": "题库",
    "other": "其他",
}

VISIBILITY_LABELS: dict[str, str] = {
    "public": "公开",
    "role": "按角色授权",
    "private": "仅自己",
}


def is_valid_role(role: Any) -> bool:
    return isinstance(role, str) and role in ROLES


def is_valid_doc_type(doc_type: Any) -> bool:
    return isinstance(doc_type, str) and doc_type in DOC_TYPES


def is_valid_visibility(visibility: Any) -> bool:
    return isinstance(visibility, str) and visibility in VISIBILITIES


def can_upload(user: dict[str, Any], doc_type: str) -> bool:
    """校验角色是否允许录入指定资料类型。"""
    if not user.get("is_active", True):
        return False
    return doc_type in ROLE_UPLOAD_TYPES.get(user.get("role", ""), frozenset())


def allowed_upload_types(user: dict[str, Any]) -> frozenset[str]:
    if not user.get("is_active", True):
        return frozenset()
    return ROLE_UPLOAD_TYPES.get(user.get("role", ""), frozenset())


def can_read(user: dict[str, Any], doc: dict[str, Any]) -> bool:
    """判断用户是否可读某份文档；未激活用户一律拒绝。"""
    if not user.get("is_active", True):
        return False
    role = user.get("role")
    if role == "admin":
        return True
    if doc.get("owner_id") and doc.get("owner_id") == user.get("user_id"):
        return True
    visibility = doc.get("visibility", "private")
    if visibility == "public":
        return True
    if visibility == "role":
        allowed = doc.get("allowed_roles") or []
        return isinstance(allowed, Iterable) and role in allowed
    return False


def can_manage(user: dict[str, Any], doc: dict[str, Any]) -> bool:
    """判断用户是否可修改/删除某份文档或其可见性。"""
    if not user.get("is_active", True):
        return False
    if user.get("role") == "admin":
        return True
    return bool(doc.get("owner_id")) and doc.get("owner_id") == user.get("user_id")


def can_manage_users(user: dict[str, Any]) -> bool:
    return bool(user.get("is_active", True)) and user.get("role") == "admin"


def filter_visible_docs(user: dict[str, Any], docs: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    return [doc for doc in docs if can_read(user, doc)]


def visible_doc_ids(user: dict[str, Any], docs: Iterable[dict[str, Any]]) -> list[str]:
    """返回当前用户可见的 doc_id 白名单。"""
    return [str(doc["doc_id"]) for doc in docs if doc.get("doc_id") and can_read(user, doc)]
