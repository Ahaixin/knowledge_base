"""个人资料 / 头像 / 改密码 / 数据看板统计 接口单测（不依赖外部服务）。"""

from __future__ import annotations

import os
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

os.environ.setdefault("JWT_SECRET_KEY", "unit-test-secret-key-not-for-production")
os.environ.setdefault("ACCESS_TOKEN_EXPIRE_MINUTES", "480")

import app.auth.dependencies as auth_deps  # noqa: E402
import app.auth.routes as auth_routes  # noqa: E402
from app.auth.rbac import can_read  # noqa: E402
from app.auth.routes import router as auth_router  # noqa: E402
from app.auth.security import hash_password  # noqa: E402
from app.auth.stats_routes import router as stats_router  # noqa: E402


class FakeRepo:
    def __init__(self):
        self.users: dict[str, dict] = {}
        self.audits: list[dict] = []
        self.documents: list[dict] = []
        self.sessions: list[dict] = []
        self.messages: list[dict] = []

    # ---- 用户 ----
    def username_exists(self, username):
        return any(u["username"] == username for u in self.users.values())

    def email_exists(self, email):
        return any(u["email"] == email for u in self.users.values())

    def create_user(self, **kwargs):
        uid = str(uuid.uuid4())
        user = {
            "user_id": uid,
            "username": kwargs["username"],
            "email": kwargs["email"],
            "display_name": kwargs.get("display_name") or kwargs["username"],
            "role": kwargs["role"],
            "department": kwargs.get("department") or "",
            "is_active": kwargs.get("is_active", True),
            "created_at": "2026-12-01T00:00:00+00:00",
            "last_login_at": None,
            "hashed_password": kwargs["hashed_password"],
            "avatar_object": None,
        }
        self.users[uid] = user
        return {k: v for k, v in user.items() if k != "hashed_password"}

    def find_by_username(self, username):
        return next((u for u in self.users.values() if u["username"] == username), None)

    def find_by_user_id(self, user_id):
        return self.users.get(user_id)

    def update_last_login(self, user_id):
        self.users[user_id]["last_login_at"] = "now"

    def update_user_password(self, user_id, hashed_password):
        if user_id not in self.users:
            return False
        self.users[user_id]["hashed_password"] = hashed_password
        self.users[user_id]["password_changed_at"] = datetime.now(timezone.utc)
        self.users[user_id]["token_version"] = int(self.users[user_id].get("token_version", 0) or 0) + 1
        return True

    def update_user_profile(self, user_id, updates):
        if user_id not in self.users:
            return False
        for key in ("display_name", "department"):
            if key in updates:
                self.users[user_id][key] = updates[key]
        return True

    def update_user_avatar(self, user_id, avatar_object):
        if user_id not in self.users:
            return False
        self.users[user_id]["avatar_object"] = avatar_object
        return True

    def list_users(self):
        return [
            {k: v for k, v in u.items() if k not in {"hashed_password"}}
            for u in self.users.values()
        ]

    def log_audit(self, **kwargs):
        self.audits.append(kwargs)

    # ---- 统计 ----
    def stats_for_user(self, user_id):
        docs = [d for d in self.documents if d.get("owner_id") == user_id]
        q = [m for m in self.messages if m.get("user_id") == user_id and m.get("role") == "user"]
        return {
            "documents": {
                "total": len(docs),
                "by_type": {"lesson_plan": len(docs)},
                "by_status": {"completed": len(docs)},
                "chunk_total": sum(d.get("chunk_count", 0) for d in docs),
            },
            "questions": {"total": len(q), "sessions": len(q)},
            "trend": [{"date": "2026-12-28", "count": len(q)}],
            "recent_documents": docs[:5],
        }

    def stats_library(self, user):
        docs = [d for d in self.documents if can_read(user, d)]
        by_type: dict[str, int] = {}
        for d in docs:
            by_type[d.get("doc_type", "other")] = by_type.get(d.get("doc_type", "other"), 0) + 1
        return {
            "total": len(docs),
            "by_type": by_type,
            "by_visibility": {},
            "by_status": {},
            "chunk_total": 0,
            "recent_documents": docs,
        }

    def stats_system(self):
        by_role: dict[str, int] = {}
        for u in self.users.values():
            by_role[u["role"]] = by_role.get(u["role"], 0) + 1
        return {
            "users": {
                "total": len(self.users),
                "active": sum(1 for u in self.users.values() if u.get("is_active", True)),
                "by_role": by_role,
            },
            "documents": {
                "total": len(self.documents),
                "by_type": {},
                "by_visibility": {},
                "by_status": {},
                "chunk_total": 0,
                "item_names": 0,
            },
            "qa": {"sessions": 0, "questions": len(self.messages), "trend": [{"date": "2026-12-28", "count": 0}] * 7},
            "recent_documents": self.documents[:5],
            "recent_audit_logs": self.audits[:5],
        }


class FakeMinio:
    def __init__(self):
        self.objects: dict[str, bytes] = {}
        self.put_calls = 0

    def put_bytes(self, object_name, data, content_type):
        self.put_calls += 1
        self.objects[object_name] = data
        return True

    def delete_object(self, object_name):
        self.objects.pop(object_name, None)
        return True

    def generate_presigned_get_url(self, object_name, expires_seconds=300):
        return f"https://example.invalid/{object_name}?sig=test"


@pytest.fixture
def env():
    repo = FakeRepo()
    minio = FakeMinio()
    app = FastAPI()
    app.dependency_overrides[auth_deps.get_auth_repository] = lambda: repo
    app.include_router(auth_router)
    app.include_router(stats_router)
    return TestClient(app), repo, minio


@pytest.fixture(autouse=True)
def _patch_minio(monkeypatch, env):
    _, _, minio = env
    monkeypatch.setattr(auth_routes, "put_bytes", minio.put_bytes)
    monkeypatch.setattr(auth_routes, "delete_object", minio.delete_object)
    monkeypatch.setattr(auth_routes, "generate_presigned_get_url", minio.generate_presigned_get_url)
    yield


def _register_and_login(client, username="stu_01", password="InitPass123"):
    r = client.post(
        "/api/auth/register",
        json={"username": username, "password": password, "email": f"{username}@ex.com"},
    )
    assert r.status_code == 201, r.text
    r = client.post("/api/auth/login", data={"username": username, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["access_token"], r.json()["user"]


def _make_user(repo, username, role, password="InitPass123"):
    return repo.create_user(
        username=username,
        email=f"{username}@ex.com",
        hashed_password=hash_password(password),
        role=role,
    )


def _token(client, username, password="InitPass123"):
    r = client.post("/api/auth/login", data={"username": username, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


# ---------------- 改密码 ----------------


def test_change_password_invalidates_old_token(env):
    client, repo, _ = env
    old_token, user = _register_and_login(client)
    time.sleep(1.1)
    r = client.post(
        "/api/auth/change-password",
        headers={"Authorization": f"Bearer {old_token}"},
        json={"current_password": "InitPass123", "new_password": "NewPass456"},
    )
    assert r.status_code == 200, r.text
    assert r.json() == {"ok": True}
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {old_token}"}).status_code == 401
    new_token = _token(client, "stu_01", "NewPass456")
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {new_token}"}).status_code == 200
    assert any(a["action"] == "password_change" for a in repo.audits)


def test_change_password_rejects_wrong_current_password(env):
    client, _, _ = env
    token, _ = _register_and_login(client)
    r = client.post(
        "/api/auth/change-password",
        headers={"Authorization": f"Bearer {token}"},
        json={"current_password": "WrongPass999", "new_password": "NewPass456"},
    )
    assert r.status_code == 400
    assert r.json()["detail"] == "当前密码不正确"
    assert _token(client, "stu_01", "InitPass123")


def test_change_password_rejects_short_new_password(env):
    client, _, _ = env
    token, _ = _register_and_login(client)
    r = client.post(
        "/api/auth/change-password",
        headers={"Authorization": f"Bearer {token}"},
        json={"current_password": "InitPass123", "new_password": "short"},
    )
    assert r.status_code == 422


# ---------------- 资料与头像 ----------------


def test_update_profile_and_avatar(env):
    client, repo, minio = env
    token, _ = _register_and_login(client)
    headers = {"Authorization": f"Bearer {token}"}

    r = client.patch("/api/auth/me", headers=headers, json={"display_name": "张三丰", "department": "教务处"})
    assert r.status_code == 200, r.text
    assert r.json()["display_name"] == "张三丰"
    assert r.json()["department"] == "教务处"

    r = client.post(
        "/api/auth/avatar",
        headers=headers,
        files={"file": ("a.png", b"\x89PNG\r\n\x1a\nfake", "image/png")},
    )
    assert r.status_code == 200, r.text
    assert r.json()["avatar_url"].startswith("https://example.invalid/avatars/")

    me = client.get("/api/auth/me", headers=headers).json()
    assert me["avatar_url"].startswith("https://example.invalid/avatars/")

    r = client.delete("/api/auth/avatar", headers=headers)
    assert r.status_code == 200
    assert r.json()["avatar_url"] is None
    assert not minio.objects


def test_avatar_replaces_old_object_and_rejects_bad_input(env):
    client, _, minio = env
    token, user = _register_and_login(client)
    headers = {"Authorization": f"Bearer {token}"}

    bad = client.post("/api/auth/avatar", headers=headers, files={"file": ("a.txt", b"hello", "text/plain")})
    assert bad.status_code == 400
    assert bad.json()["detail"] == "仅支持 jpeg/png/webp 图片"

    big = client.post(
        "/api/auth/avatar",
        headers=headers,
        files={"file": ("big.png", b"0" * (2 * 1024 * 1024 + 1), "image/png")},
    )
    assert big.status_code == 400
    assert big.json()["detail"] == "头像大小不能超过 2MB"
    assert minio.put_calls == 0

    first = client.post("/api/auth/avatar", headers=headers, files={"file": ("a.png", b"pngdata", "image/png")})
    assert first.status_code == 200
    second = client.post("/api/auth/avatar", headers=headers, files={"file": ("b.jpg", b"jpgdata", "image/jpeg")})
    assert second.status_code == 200
    assert list(minio.objects.keys()) == [f"avatars/{user['user_id']}.jpg"]


def test_profile_update_rejects_empty_display_name(env):
    client, _, _ = env
    token, _ = _register_and_login(client)
    r = client.patch("/api/auth/me", headers={"Authorization": f"Bearer {token}"}, json={"display_name": "  "})
    assert r.status_code == 400
    assert r.json()["detail"] == "显示名称不能为空"


# ---------------- 数据看板 ----------------


def _seed_docs(repo, users):
    now = datetime.now(timezone.utc)
    repo.documents = [
        {"doc_id": "d_pub", "file_title": "公开大纲", "doc_type": "outline", "visibility": "public", "allowed_roles": [], "owner_id": users["director"]["user_id"], "status": "completed", "chunk_count": 3, "created_at": now},
        {"doc_id": "d_role", "file_title": "主任教案", "doc_type": "lesson_plan", "visibility": "role", "allowed_roles": ["director", "teacher"], "owner_id": users["director"]["user_id"], "status": "completed", "chunk_count": 2, "created_at": now},
        {"doc_id": "d_priv", "file_title": "教师私密教案", "doc_type": "lesson_plan", "visibility": "private", "allowed_roles": [], "owner_id": users["teacher"]["user_id"], "status": "completed", "chunk_count": 5, "created_at": now},
    ]


def test_dashboard_student_forbidden(env):
    client, repo, _ = env
    _make_user(repo, "stu_a", "student")
    token = _token(client, "stu_a")
    r = client.get("/api/stats/dashboard", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 403
    assert r.json()["detail"] == "当前角色无权查看数据看板"


def test_dashboard_teacher_only_mine(env):
    client, repo, _ = env
    users = {r: _make_user(repo, f"u_{r}", r) for r in ("admin", "director", "teacher")}
    _seed_docs(repo, users)
    token = _token(client, "u_teacher")
    r = client.get("/api/stats/dashboard", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["role"] == "teacher"
    assert data["scope"] == ["mine"]
    assert "library" not in data and "system" not in data
    assert data["mine"]["documents"]["total"] == 1
    assert data["mine"]["documents"]["chunk_total"] == 5


def test_dashboard_director_library_excludes_foreign_private(env):
    client, repo, _ = env
    users = {r: _make_user(repo, f"u_{r}", r) for r in ("admin", "director", "teacher")}
    _seed_docs(repo, users)
    token = _token(client, "u_director")
    data = client.get("/api/stats/dashboard", headers={"Authorization": f"Bearer {token}"}).json()
    assert data["scope"] == ["mine", "library"]
    assert "system" not in data
    assert data["library"]["total"] == 2
    titles = [d["file_title"] for d in data["library"]["recent_documents"]]
    assert "教师私密教案" not in titles
    assert "公开大纲" in titles


def test_dashboard_admin_has_system(env):
    client, repo, _ = env
    users = {r: _make_user(repo, f"u_{r}", r) for r in ("admin", "director", "teacher", "teacher2")}
    repo.users[users["teacher2"]["user_id"]]["role"] = "teacher"
    _seed_docs(repo, users)
    repo.messages.append({"user_id": users["admin"]["user_id"], "role": "user", "ts": time.time()})
    token = _token(client, "u_admin")
    data = client.get("/api/stats/dashboard", headers={"Authorization": f"Bearer {token}"}).json()
    assert data["scope"] == ["mine", "system"]
    assert data["system"]["users"]["by_role"]["teacher"] == 2
    assert len(data["system"]["qa"]["trend"]) == 7

# ---------------- 仓储真实实现（内存假库） ----------------


class _FakeCursor:
    def __init__(self, items):
        self._items = list(items)
        self.docs = self._items

    def sort(self, key, direction=-1):
        self._items.sort(key=lambda x: x.get(key) or "", reverse=direction == -1)
        return self

    def limit(self, n):
        self._items = self._items[:n]
        return self

    def __iter__(self):
        return iter(self._items)


class _FakeCollection:
    def __init__(self, docs=None):
        self.docs = list(docs or [])

    def find(self, query=None, projection=None):
        query = query or {}
        result = []
        for d in self.docs:
            if all(d.get(k) == v for k, v in query.items()):
                item = {k: v for k, v in d.items() if k != "_id"}
                result.append(item)
        return _FakeCursor(result)

    def count_documents(self, query):
        return len(list(self.find(query)))

    def update_one(self, query, update):
        matched = 0
        for d in self.docs:
            if all(d.get(k) == v for k, v in query.items()):
                d.update(update.get("$set", {}))
                matched += 1
        return type("R", (), {"matched_count": matched})()


class _FakeDB(dict):
    pass


def test_repository_stats_real_aggregation():
    from app.clients.mongo_auth_utils import AuthRepository

    now = datetime.now(timezone.utc)
    db = _FakeDB()
    db["users"] = _FakeCollection([
        {"user_id": "u1", "username": "a", "role": "admin", "is_active": True},
        {"user_id": "u2", "username": "b", "role": "director", "is_active": False},
    ])
    db["documents"] = _FakeCollection([
        {"doc_id": "d1", "file_title": "公开", "doc_type": "outline", "visibility": "public", "allowed_roles": [], "owner_id": "u2", "status": "completed", "chunk_count": 4, "created_at": now, "item_name": "X"},
        {"doc_id": "d2", "file_title": "私密", "doc_type": "lesson_plan", "visibility": "private", "allowed_roles": [], "owner_id": "u3", "status": "failed", "chunk_count": 0, "created_at": now - timedelta(days=1), "item_name": ""},
        {"doc_id": "d3", "file_title": "角色", "doc_type": "lesson_plan", "visibility": "role", "allowed_roles": ["director"], "owner_id": "u2", "status": "completed", "chunk_count": 1, "created_at": now, "item_name": "X"},
    ])
    db["sessions"] = _FakeCollection([{"session_id": "s1", "user_id": "u1"}])
    db["chat_message"] = _FakeCollection([
        {"user_id": "u1", "role": "user", "ts": now.timestamp()},
        {"user_id": "u1", "role": "assistant", "ts": now.timestamp()},
        {"user_id": "u2", "role": "user", "ts": (now - timedelta(days=10)).timestamp()},
    ])
    db["audit_logs"] = _FakeCollection([{"ts": now, "action": "login", "actor_username": "a"}])

    repo = AuthRepository(db=db)
    mine = repo.stats_for_user("u1")
    assert mine["questions"] == {"total": 1, "sessions": 1}
    assert mine["trend"][-1]["count"] == 1 and len(mine["trend"]) == 7

    director = {"user_id": "u2", "username": "b", "role": "director", "is_active": True}
    library = repo.stats_library(director)
    assert library["total"] == 2  # d2 为他人 private，不可见

    system = repo.stats_system()
    assert system["users"] == {"total": 2, "active": 1, "by_role": {"admin": 1, "director": 1}}
    assert system["documents"]["total"] == 3
    assert system["documents"]["item_names"] == 1
    assert system["qa"]["questions"] == 2
    assert system["recent_audit_logs"][0]["action"] == "login"

    # 老用户无 password_changed_at 不影响；公开/角色/私有的读取范围与 rbac 一致
    assert can_read(director, {"visibility": "public", "owner_id": "u2"}) is True
