"""阶段 1：鉴权与 RBAC 单元测试（不依赖外部数据库）。"""

from __future__ import annotations

import os

import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("JWT_SECRET_KEY", "unit-test-secret-key-not-for-production")
os.environ.setdefault("ACCESS_TOKEN_EXPIRE_MINUTES", "480")

from app.auth import rbac  # noqa: E402
from app.auth.dependencies import get_current_user  # noqa: E402
import app.auth.dependencies as auth_deps  # noqa: E402
import app.auth.routes as auth_routes  # noqa: E402
from app.auth.routes import router  # noqa: E402
from app.auth.security import (  # noqa: E402
    InvalidTokenError,
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)
from fastapi import FastAPI  # noqa: E402


class FakeRepo:
    """测试替身：不涉及真实 MongoDB。"""

    def __init__(self):
        self.users = {}
        self.audits = []

    def username_exists(self, username):
        return any(u["username"] == username for u in self.users.values())

    def email_exists(self, email):
        return any(u["email"] == email for u in self.users.values())

    def create_user(self, **kwargs):
        import uuid

        uid = str(uuid.uuid4())
        user = {
            "user_id": uid,
            "username": kwargs["username"],
            "email": kwargs["email"],
            "display_name": kwargs.get("display_name") or kwargs["username"],
            "role": kwargs["role"],
            "department": kwargs.get("department") or "",
            "is_active": kwargs.get("is_active", True),
            "created_at": "now",
            "last_login_at": None,
            "hashed_password": kwargs["hashed_password"],
        }
        self.users[uid] = user
        return {k: v for k, v in user.items() if k != "hashed_password"}

    def find_by_username(self, username):
        return next((u for u in self.users.values() if u["username"] == username), None)

    def find_by_user_id(self, user_id):
        return self.users.get(user_id)

    def update_last_login(self, user_id):
        self.users[user_id]["last_login_at"] = "now"

    def log_audit(self, **kwargs):
        self.audits.append(kwargs)


@pytest.fixture
def app_client():
    app = FastAPI()
    fake_repo = FakeRepo()
    app.dependency_overrides[auth_deps.get_auth_repository] = lambda: fake_repo
    app.include_router(router)

    @app.get("/protected")
    def protected(user=__import__("fastapi").Depends(get_current_user)):
        return {"username": user["username"], "role": user["role"]}

    return TestClient(app)


def test_password_hash_and_verify():
    hashed = hash_password("SecurePass123!")
    assert hashed != "SecurePass123!"
    assert verify_password("SecurePass123!", hashed) is True
    assert verify_password("WrongPass123!", hashed) is False
    assert verify_password("anything", None) is False


def test_jwt_sign_and_verify():
    token = create_access_token("user-001", {"role": "director"})
    payload = decode_access_token(token)
    assert payload["sub"] == "user-001"
    assert payload["role"] == "director"
    assert payload["iss"] == "knowledge-base"

    with pytest.raises(InvalidTokenError):
        decode_access_token(token + "tampered")
    with pytest.raises(InvalidTokenError):
        decode_access_token(create_access_token("u", expires_delta=__import__("datetime").timedelta(seconds=-10)))


@pytest.mark.parametrize(
    "role,doc_type,expected",
    [
        ("admin", "outline", True),
        ("director", "outline", True),
        ("director", "lesson_plan", True),
        ("director", "question_bank", True),
        ("teacher", "outline", False),
        ("teacher", "lesson_plan", True),
        ("teacher", "question_bank", True),
        ("teacher", "other", True),
        ("student", "lesson_plan", False),
        ("student", "other", False),
    ],
)
def test_can_upload_matrix(role, doc_type, expected):
    assert rbac.can_upload({"role": role, "is_active": True}, doc_type) is expected


@pytest.mark.parametrize(
    "role,visibility,allowed_roles,owner_id,expected",
    [
        ("admin", "private", [], "someone", True),
        ("director", "private", [], "someone", False),
        ("student", "public", [], "someone", True),
        ("student", "role", ["student"], "someone", True),
        ("student", "role", ["teacher"], "someone", False),
        ("teacher", "role", ["teacher", "director"], "someone", True),
        ("director", "private", [], "u1", True),
        ("student", "private", [], "u1", True),
    ],
)
def test_can_read_matrix(role, visibility, allowed_roles, owner_id, expected):
    user = {"user_id": "u1", "role": role, "is_active": True}
    doc = {
        "doc_id": "d1",
        "owner_id": owner_id,
        "visibility": visibility,
        "allowed_roles": allowed_roles,
    }
    assert rbac.can_read(user, doc) is expected


def test_inactive_user_denied_everywhere():
    user = {"user_id": "u1", "role": "admin", "is_active": False}
    assert rbac.can_read(user, {"visibility": "public"}) is False
    assert rbac.can_upload(user, "outline") is False
    assert rbac.can_manage_users(user) is False


def test_visible_doc_ids():
    user = {"user_id": "u1", "role": "teacher", "is_active": True}
    docs = [
        {"doc_id": "d1", "visibility": "public", "owner_id": "other"},
        {"doc_id": "d2", "visibility": "private", "owner_id": "other"},
        {"doc_id": "d3", "visibility": "role", "allowed_roles": ["teacher"], "owner_id": "other"},
        {"doc_id": "d4", "visibility": "private", "owner_id": "u1"},
    ]
    assert rbac.visible_doc_ids(user, docs) == ["d1", "d3", "d4"]


def test_unauthenticated_protected_route_returns_401(app_client):
    resp = app_client.get("/protected")
    assert resp.status_code == 401


def test_forged_token_rejected(app_client):
    resp = app_client.get("/protected", headers={"Authorization": "Bearer forged.token.value"})
    assert resp.status_code == 401


def test_valid_token_but_missing_user_rejected(app_client):
    token = create_access_token("ghost-user")
    resp = app_client.get("/protected", headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 401


def test_register_login_and_role_forcing(app_client):
    resp = app_client.post(
        "/api/auth/register",
        json={
            "username": "student01",
            "password": "StrongPassword1",
            "email": "student01@example.com",
            "role": "admin",
        },
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["role"] == "student"

    login_resp = app_client.post(
        "/api/auth/login", data={"username": "student01", "password": "StrongPassword1"}
    )
    assert login_resp.status_code == 200, login_resp.text
    token = login_resp.json()["access_token"]
    assert login_resp.json()["user"]["role"] == "student"

    me_resp = app_client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_resp.status_code == 200
    assert me_resp.json()["username"] == "student01"

    protected_resp = app_client.get("/protected", headers={"Authorization": f"Bearer {token}"})
    assert protected_resp.status_code == 200
    assert protected_resp.json()["role"] == "student"
