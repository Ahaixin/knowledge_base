"""阶段 3：查询链路权限化单测（依赖注入替身，不连接外部服务）。"""

from __future__ import annotations

import sys
import types
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.auth.dependencies import get_auth_repository, get_current_user
from app.query_process.api.query_service import app


USERS = {
    "u_admin": {"user_id": "u_admin", "username": "admin", "role": "admin", "is_active": True},
    "u_student": {"user_id": "u_student", "username": "stu", "role": "student", "is_active": True},
    "u_teacher": {"user_id": "u_teacher", "username": "tea", "role": "teacher", "is_active": True},
}

DOCS = [
    {
        "doc_id": "doc_pub",
        "doc_type": "lesson_plan",
        "visibility": "public",
        "allowed_roles": [],
        "owner_id": "u_admin",
    },
    {
        "doc_id": "doc_role",
        "doc_type": "question_bank",
        "visibility": "role",
        "allowed_roles": ["teacher"],
        "owner_id": "u_admin",
    },
    {
        "doc_id": "doc_priv",
        "doc_type": "outline",
        "visibility": "private",
        "allowed_roles": [],
        "owner_id": "u_admin",
    },
]


class FakeRepo:
    def __init__(self):
        self.sessions: dict[str, dict[str, Any]] = {}

    def list_documents(self) -> list[dict[str, Any]]:
        return DOCS

    def create_session(self, session_id: str, user_id: str) -> dict[str, Any]:
        self.sessions[session_id] = {"session_id": session_id, "user_id": user_id}
        return self.sessions[session_id]

    def get_session(self, session_id: str) -> dict[str, Any] | None:
        return self.sessions.get(session_id)

    def touch_session(self, session_id: str) -> None:
        return None


@pytest.fixture
def client():
    fake_repo = FakeRepo()
    app.dependency_overrides[get_auth_repository] = lambda: fake_repo
    try:
        yield TestClient(app), fake_repo
    finally:
        app.dependency_overrides.clear()


def test_anonymous_query_and_stream_history_rejected(client):
    c, _ = client
    app.dependency_overrides.pop(get_current_user, None)
    assert c.post("/api/query/query", json={"query": "test"}).status_code == 401
    assert c.get("/api/query/stream/s1").status_code == 401
    assert c.get("/api/query/history/s1").status_code == 401
    assert c.delete("/api/query/history/s1").status_code == 401
    app.dependency_overrides[get_current_user] = lambda: USERS["u_student"]


@pytest.fixture
def authed_client(client):
    c, repo = client
    app.dependency_overrides[get_current_user] = lambda: USERS["u_student"]
    return c, repo


def test_session_owner_isolation(authed_client):
    c, repo = authed_client
    repo.create_session("secret-session", "u_admin")
    assert c.get("/api/query/history/secret-session").status_code == 403
    assert c.get("/api/query/stream/secret-session").status_code == 403
    assert c.post("/api/query/query", json={"query": "hi", "session_id": "secret-session"}).status_code == 403
    assert c.delete("/api/query/history/secret-session").status_code == 403


def test_visible_doc_whitelist_injected(monkeypatch, authed_client):
    c, _ = authed_client
    captured = {}

    def fake_invoke(state):
        captured.update(state)

    monkeypatch.setattr("app.query_process.api.query_service.query_app.invoke", fake_invoke)
    resp = c.post("/api/query/query", json={"query": "课程大纲"})
    assert resp.status_code == 200
    assert captured["user_id"] == "u_student"
    assert captured["user_role"] == "student"
    assert captured["visible_doc_ids"] == ["doc_pub"]


def test_embedding_search_filters_by_visible_docs(monkeypatch):
    from app.query_process.agent.nodes import node_search_embedding as node

    captured = {}

    def fake_create(dense_vector, sparse_vector, expr, limit):
        captured["expr"] = expr
        return ["dense_req", "sparse_req"]

    def fake_hybrid(client, collection_name, reqs, ranker_weights, norm_score, limit, output_fields):
        captured["output_fields"] = output_fields
        return [[
            {"entity": {"chunk_id": 1, "doc_id": "doc_pub", "content": "allowed"}},
            {"entity": {"chunk_id": 2, "doc_id": "doc_priv", "content": "secret"}},
        ]]

    monkeypatch.setattr(node, "create_hybrid_search_requests", fake_create)
    monkeypatch.setattr(node, "hybrid_search", fake_hybrid)
    monkeypatch.setattr(node, "get_milvus_client", lambda: object())
    monkeypatch.setattr(node, "generate_embeddings", lambda texts: {"dense": [[0.1]], "sparse": [{}]})
    monkeypatch.setattr(node, "add_running_task", lambda *a, **k: None)
    monkeypatch.setattr(node, "add_done_task", lambda *a, **k: None)

    state = {
        "session_id": "s1",
        "is_stream": False,
        "rewritten_query": "大纲",
        "item_names": ["产品A"],
        "visible_doc_ids": ["doc_pub"],
    }
    res = node.node_search_embedding(state)
    assert 'doc_id in ["doc_pub"]' in captured["expr"]
    assert "doc_id" in captured["output_fields"]
    assert len(res["embedding_chunks"]) == 1
    assert res["embedding_chunks"][0]["entity"]["doc_id"] == "doc_pub"

    # 白名单为空时彻底短路，不调用 Milvus
    calls = []
    monkeypatch.setattr(node, "create_hybrid_search_requests", lambda *a, **k: calls.append(1))
    state["visible_doc_ids"] = []
    assert node.node_search_embedding(state) == {"embedding_chunks": []}
    assert not calls


def test_item_name_confirm_filters_by_visible_docs(monkeypatch):
    from app.query_process.agent.nodes import node_item_name_confirm as node

    captured = {}

    def fake_create(dense_vector, sparse_vector, expr, limit):
        captured["expr"] = expr
        return ["dense_req", "sparse_req"]

    def fake_hybrid(client, collection_name, reqs, ranker_weights, limit, norm_score, output_fields):
        return [[
            {"entity": {"item_name": "公开产品", "doc_id": "doc_pub"}, "distance": 0.95},
            {"entity": {"item_name": "私密产品", "doc_id": "doc_priv"}, "distance": 0.99},
        ]]

    monkeypatch.setattr(node, "get_milvus_client", lambda: object())
    monkeypatch.setattr(node, "generate_embeddings", lambda texts: {"dense": [[0.1]], "sparse": [{}]})
    monkeypatch.setattr(node, "create_hybrid_search_requests", fake_create)
    monkeypatch.setattr(node, "hybrid_search", fake_hybrid)
    monkeypatch.setenv("ITEM_NAME_COLLECTION", "kb_item_names")

    results = node.step_4_vectorize_and_query(["产品A"], visible_doc_ids=["doc_pub"])
    assert 'doc_id in ["doc_pub"]' in captured["expr"]
    assert [m["item_name"] for m in results[0]["matches"]] == ["公开产品"]


def test_rrf_and_rerank_drop_unauthorized_chunks(monkeypatch):
    from app.query_process.agent.nodes import node_rrf, node_rerank

    state = {
        "session_id": "s1",
        "is_stream": False,
        "visible_doc_ids": ["doc_pub"],
        "embedding_chunks": [
            {"entity": {"chunk_id": 1, "doc_id": "doc_pub", "content": "allowed"}},
            {"entity": {"chunk_id": 2, "doc_id": "doc_priv", "content": "secret"}},
        ],
        "hyde_embedding_chunks": [],
    }
    monkeypatch.setattr(node_rrf, "add_running_task", lambda *a, **k: None)
    monkeypatch.setattr(node_rrf, "add_done_task", lambda *a, **k: None)
    rrf = node_rrf.node_rrf(state)
    assert len(rrf["rrf_chunks"]) == 1
    assert rrf["rrf_chunks"][0]["doc_id"] == "doc_pub"

    rerank_state = {**state, "rrf_chunks": rrf["rrf_chunks"], "rewritten_query": "测试"}
    monkeypatch.setattr(node_rerank, "add_running_task", lambda *a, **k: None)
    monkeypatch.setattr(node_rerank, "add_done_task", lambda *a, **k: None)
    reranked = node_rerank.node_rerank(rerank_state)["reranked_docs"]
    assert len(reranked) == 1
    assert reranked[0]["owner_doc_id"] == "doc_pub"


def test_image_placeholder_resolution_checks_permission(monkeypatch):
    from app.query_process.agent.nodes import node_answer_output as node

    monkeypatch.setattr(node, "generate_presigned_get_url", lambda obj, **kw: f"https://signed/{obj}")
    fake_repo = types.SimpleNamespace(list_documents=lambda: DOCS)
    monkeypatch.setattr("app.auth.dependencies.get_auth_repository", lambda: fake_repo)

    state = {
        "visible_doc_ids": ["doc_pub", "doc_priv"],
        "user_id": "u_student",
        "user_role": "student",
    }
    allowed = node._resolve_image_url("image://upload-images/doc_pub/a.jpg", state, {"doc_pub": DOCS[0], "doc_priv": DOCS[2]})
    denied = node._resolve_image_url("image://upload-images/doc_priv/b.jpg", state, {"doc_pub": DOCS[0], "doc_priv": DOCS[2]})
    assert allowed == "https://signed/upload-images/doc_pub/a.jpg"
    assert denied == "【图片】"

    # 角色授权文档：student 不可见 doc_role，teacher 可见
    teacher_state = {**state, "user_id": "u_teacher", "user_role": "teacher", "visible_doc_ids": ["doc_role"]}
    assert node._resolve_image_url("image://upload-images/doc_role/c.jpg", teacher_state, {"doc_role": DOCS[1]}) == "https://signed/upload-images/doc_role/c.jpg"
