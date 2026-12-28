"""阶段 2：导入权限化单元测试（FakeRepo，不依赖外部数据库）。"""

from __future__ import annotations

import os
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.auth import dependencies as auth_deps
from app.auth.rbac import can_read, can_upload, filter_visible_docs
from app.import_process.agent.nodes import node_import_milvus
from app.import_process.api.auth_import_routes import router as import_router
from app.auth.routes import router as auth_router


class FakeRepo:
    def __init__(self) -> None:
        self.users: dict[str, dict[str, Any]] = {}
        self.documents: dict[str, dict[str, Any]] = {}
        self.audits: list[dict[str, Any]] = []

    def find_by_user_id(self, user_id: str):
        return self.users.get(user_id)

    def get_document_by_task(self, task_id: str):
        for doc in self.documents.values():
            if doc.get("task_id") == task_id:
                return doc
        return None

    def get_document(self, doc_id: str):
        return self.documents.get(doc_id)

    def list_documents(self, limit: int = 300):
        return list(self.documents.values())

    def update_document(self, doc_id: str, updates: dict[str, Any]):
        doc = self.documents.get(doc_id)
        if doc is not None:
            doc.update({k: v for k, v in updates.items() if k != "doc_id"})
        return doc

    def delete_document(self, doc_id: str):
        return self.documents.pop(doc_id, None) is not None

    def log_audit(self, **kwargs):
        self.audits.append(kwargs)


def make_client(role: str, repo: FakeRepo) -> TestClient:
    from app.auth.security import create_access_token

    repo.users[f"u-{role}"] = {
        "user_id": f"u-{role}",
        "username": role,
        "role": role,
        "is_active": True,
        "department": "",
    }
    token = create_access_token(f"u-{role}")
    app = FastAPI()
    app.dependency_overrides[auth_deps.get_auth_repository] = lambda: repo
    app.include_router(auth_router)
    app.include_router(import_router)
    client = TestClient(app)
    client.headers.update({"Authorization": f"Bearer {token}"})
    return client


@pytest.mark.parametrize(
    "role,doc_type,expected",
    [
        ("admin", "outline", True),
        ("director", "outline", True),
        ("teacher", "outline", False),
        ("teacher", "lesson_plan", True),
        ("teacher", "question_bank", True),
        ("student", "lesson_plan", False),
    ],
)
def test_upload_role_matrix(role: str, doc_type: str, expected: bool):
    assert can_upload({"role": role}, doc_type) is expected


def test_upload_policy_enforced_by_api():
    repo = FakeRepo()
    teacher = make_client("teacher", repo)
    resp = teacher.post(
        "/api/import/upload",
        data={"doc_type": "outline", "visibility": "private"},
        files=[("files", ("demo.md", b"# demo", "text/markdown"))],
    )
    assert resp.status_code == 403

    admin = make_client("admin", repo)
    resp = admin.post(
        "/api/import/upload",
        data={"doc_type": "outline", "visibility": "role", "allowed_roles": "[]"},
        files=[("files", ("demo.md", b"# demo", "text/markdown"))],
    )
    assert resp.status_code == 400


def test_status_and_document_ownership():
    repo = FakeRepo()
    repo.documents["doc-1"] = {
        "doc_id": "doc-1",
        "task_id": "task-1",
        "owner_id": "u-director",
        "visibility": "private",
        "allowed_roles": [],
        "doc_type": "outline",
    }
    director = make_client("director", repo)
    student = make_client("student", repo)
    admin = make_client("admin", repo)

    assert director.get("/api/import/status/task-1").status_code == 200
    assert student.get("/api/import/status/task-1").status_code == 403
    assert admin.get("/api/import/status/task-1").status_code == 200
    assert student.patch("/api/import/documents/doc-1", json={"visibility": "public"}).status_code == 403
    assert director.patch("/api/import/documents/doc-1", json={"visibility": "public"}).status_code == 200
    assert repo.documents["doc-1"]["visibility"] == "public"


def test_visible_docs_matrix():
    docs = [
        {"doc_id": "d-pub", "visibility": "public", "allowed_roles": [], "owner_id": "x"},
        {"doc_id": "d-role", "visibility": "role", "allowed_roles": ["teacher"], "owner_id": "x"},
        {"doc_id": "d-priv", "visibility": "private", "allowed_roles": [], "owner_id": "other"},
    ]
    assert {d["doc_id"] for d in filter_visible_docs({"role": "student", "user_id": "s"}, docs)} == {"d-pub"}
    assert {d["doc_id"] for d in filter_visible_docs({"role": "teacher", "user_id": "t"}, docs)} == {"d-pub", "d-role"}
    assert {d["doc_id"] for d in filter_visible_docs({"role": "admin", "user_id": "a"}, docs)} == {"d-pub", "d-role", "d-priv"}
    assert can_read({"role": "student", "user_id": "s"}, docs[2]) is False


def test_milvus_idempotency_uses_doc_id(monkeypatch):
    calls: list[tuple[str, str]] = []
    inserted: list[list[dict[str, Any]]] = []

    class FakeMilvus:
        def has_collection(self, collection_name: str):
            return True

        def delete(self, collection_name: str, filter: str):
            calls.append((collection_name, filter))

        def flush(self, collection_name: str):
            pass

        def insert(self, collection_name: str, data: list[dict[str, Any]]):
            inserted.append(data)
            return {"insert_count": len(data), "ids": list(range(len(data)))}

    monkeypatch.setattr(node_import_milvus, "get_milvus_client", lambda: FakeMilvus())
    state = {
        "task_id": "t",
        "doc_id": "abc-123",
        "doc_type": "lesson_plan",
        "visibility": "role",
        "allowed_roles": ["teacher"],
        "owner_id": "u-1",
        "chunks": [{"content": "x", "item_name": "H3C LA2608", "dense_vector": [0.1], "sparse_vector": {1: 0.5}}],
    }
    node_import_milvus.node_import_milvus(state)
    assert calls and 'doc_id == "abc-123"' in calls[0][1]
    assert inserted[0][0]["doc_id"] == "abc-123"
    assert inserted[0][0]["visibility"] == "role"
