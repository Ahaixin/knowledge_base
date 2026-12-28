"""企业级权限体系的 MongoDB 访问封装（用户、文档目录、会话归属、审计日志）。"""

from __future__ import annotations

import os
import uuid
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from typing import Any

from dotenv import load_dotenv
from pymongo import ASCENDING, DESCENDING, MongoClient
from pymongo.database import Database

load_dotenv()


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


@lru_cache(maxsize=1)
def get_auth_db() -> Database | None:
    """沿用现有 MONGO_URL / MONGO_DB_NAME，单例复用连接。"""
    mongo_url = os.getenv("MONGO_URL")
    db_name = os.getenv("MONGO_DB_NAME")
    if not mongo_url or not db_name:
        return None
    client: MongoClient = MongoClient(mongo_url, serverSelectionTimeoutMS=5000)
    db = client[db_name]
    # 启动时一次性确保索引存在（幂等）
    db["users"].create_index([("username", ASCENDING)], unique=True)
    db["users"].create_index([("email", ASCENDING)], unique=True)
    db["documents"].create_index([("doc_id", ASCENDING)], unique=True)
    db["documents"].create_index([("owner_id", ASCENDING), ("created_at", DESCENDING)])
    db["documents"].create_index([("task_id", ASCENDING)])
    db["documents"].create_index([("item_name", ASCENDING)])
    db["sessions"].create_index([("session_id", ASCENDING)], unique=True)
    db["sessions"].create_index([("user_id", ASCENDING), ("last_active_at", DESCENDING)])
    db["audit_logs"].create_index([("ts", DESCENDING)])
    db["audit_logs"].create_index([("actor_id", ASCENDING), ("ts", DESCENDING)])
    db["chat_message"].create_index([("user_id", ASCENDING), ("ts", DESCENDING)])
    return db


def _public_user(doc: dict[str, Any]) -> dict[str, Any]:
    return {
        "user_id": doc.get("user_id"),
        "username": doc.get("username"),
        "email": doc.get("email"),
        "display_name": doc.get("display_name") or doc.get("username"),
        "role": doc.get("role"),
        "department": doc.get("department") or "",
        "is_active": bool(doc.get("is_active", True)),
        "created_at": doc.get("created_at"),
        "last_login_at": doc.get("last_login_at"),
        "avatar_object": doc.get("avatar_object"),
    }


class AuthRepository:
    """用户、文档目录、会话与审计的集合封装。"""

    def __init__(self, db: Database | None = None) -> None:
        self._db = db if db is not None else get_auth_db()

    @property
    def db(self) -> Database:
        if self._db is None:
            raise RuntimeError("MongoDB 未配置：请检查 MONGO_URL 与 MONGO_DB_NAME")
        return self._db

    # ---------- 用户 ----------
    def find_by_username(self, username: str) -> dict[str, Any] | None:
        return self.db["users"].find_one({"username": username}, {"_id": 0})

    def find_by_user_id(self, user_id: str) -> dict[str, Any] | None:
        return self.db["users"].find_one({"user_id": user_id}, {"_id": 0})

    def email_exists(self, email: str) -> bool:
        return self.db["users"].find_one({"email": email}, {"_id": 1}) is not None

    def username_exists(self, username: str) -> bool:
        return self.db["users"].find_one({"username": username}, {"_id": 1}) is not None

    def create_user(
        self,
        *,
        username: str,
        email: str,
        hashed_password: str,
        role: str,
        display_name: str = "",
        department: str = "",
        is_active: bool = True,
    ) -> dict[str, Any]:
        doc = {
            "user_id": str(uuid.uuid4()),
            "username": username,
            "email": email,
            "hashed_password": hashed_password,
            "display_name": display_name or username,
            "role": role,
            "department": department,
            "is_active": is_active,
            "created_at": utc_now(),
            "last_login_at": None,
        }
        self.db["users"].insert_one(doc)
        return _public_user(doc)

    def update_last_login(self, user_id: str) -> None:
        self.db["users"].update_one(
            {"user_id": user_id}, {"$set": {"last_login_at": utc_now()}}
        )

    def list_users(self, limit: int = 200) -> list[dict[str, Any]]:
        return [
            _public_user(u)
            for u in self.db["users"].find({}, {"hashed_password": 0, "_id": 0}).limit(limit)
        ]

    def update_user_role(self, user_id: str, role: str) -> bool:
        result = self.db["users"].update_one({"user_id": user_id}, {"$set": {"role": role}})
        return result.matched_count > 0

    def update_user_active(self, user_id: str, is_active: bool) -> bool:
        result = self.db["users"].update_one(
            {"user_id": user_id}, {"$set": {"is_active": is_active}}
        )
        return result.matched_count > 0

    def update_user_password(self, user_id: str, hashed_password: str) -> bool:
        result = self.db["users"].update_one(
            {"user_id": user_id},
            {
                "$set": {"hashed_password": hashed_password, "password_changed_at": utc_now()},
                "$inc": {"token_version": 1},
            },
        )
        return result.matched_count > 0

    def update_user_profile(self, user_id: str, updates: dict[str, Any]) -> bool:
        safe = {k: v for k, v in updates.items() if k in {"display_name", "department"}}
        if not safe:
            return self.find_by_user_id(user_id) is not None
        safe["updated_at"] = utc_now()
        result = self.db["users"].update_one({"user_id": user_id}, {"$set": safe})
        return result.matched_count > 0

    def update_user_avatar(self, user_id: str, avatar_object: str | None) -> bool:
        result = self.db["users"].update_one(
            {"user_id": user_id},
            {"$set": {"avatar_object": avatar_object, "updated_at": utc_now()}},
        )
        return result.matched_count > 0

    # ---------- 文档目录 ----------
    def create_document(self, doc: dict[str, Any]) -> dict[str, Any]:
        payload = {
            "doc_id": doc.get("doc_id") or str(uuid.uuid4()),
            "file_title": doc.get("file_title", ""),
            "item_name": doc.get("item_name", ""),
            "doc_type": doc.get("doc_type", "other"),
            "visibility": doc.get("visibility", "private"),
            "allowed_roles": list(doc.get("allowed_roles") or []),
            "owner_id": doc.get("owner_id", ""),
            "owner_username": doc.get("owner_username", ""),
            "department": doc.get("department", ""),
            "minio_pdf_object": doc.get("minio_pdf_object"),
            "minio_image_prefix": doc.get("minio_image_prefix"),
            "task_id": doc.get("task_id"),
            "status": doc.get("status", "processing"),
            "chunk_count": int(doc.get("chunk_count", 0)),
            "created_at": utc_now(),
            "updated_at": utc_now(),
        }
        self.db["documents"].insert_one(payload)
        return payload

    def get_document(self, doc_id: str) -> dict[str, Any] | None:
        return self.db["documents"].find_one({"doc_id": doc_id}, {"_id": 0})

    def get_document_by_task(self, task_id: str) -> dict[str, Any] | None:
        return self.db["documents"].find_one({"task_id": task_id}, {"_id": 0})

    def list_documents(self, limit: int = 300) -> list[dict[str, Any]]:
        return list(self.db["documents"].find({}, {"_id": 0}).sort("created_at", DESCENDING).limit(limit))

    def update_document(self, doc_id: str, updates: dict[str, Any]) -> dict[str, Any] | None:
        safe = {k: v for k, v in updates.items() if k != "doc_id"}
        if not safe:
            return self.get_document(doc_id)
        safe["updated_at"] = utc_now()
        self.db["documents"].update_one({"doc_id": doc_id}, {"$set": safe})
        return self.get_document(doc_id)

    def delete_document(self, doc_id: str) -> bool:
        result = self.db["documents"].delete_one({"doc_id": doc_id})
        return result.deleted_count > 0

    # ---------- 会话归属 ----------
    def create_session(self, session_id: str, user_id: str) -> dict[str, Any]:
        doc = {
            "session_id": session_id,
            "user_id": user_id,
            "created_at": utc_now(),
            "last_active_at": utc_now(),
        }
        self.db["sessions"].update_one(
            {"session_id": session_id},
            {"$set": {"user_id": user_id}, "$setOnInsert": {"created_at": doc["created_at"]}},
            upsert=True,
        )
        return doc

    def get_session(self, session_id: str) -> dict[str, Any] | None:
        return self.db["sessions"].find_one({"session_id": session_id}, {"_id": 0})

    def list_sessions(self, user_id: str, limit: int = 50) -> list[dict[str, Any]]:
        return list(
            self.db["sessions"]
            .find({"user_id": user_id}, {"_id": 0})
            .sort("last_active_at", DESCENDING)
            .limit(limit)
        )

    def touch_session(self, session_id: str) -> None:
        self.db["sessions"].update_one(
            {"session_id": session_id}, {"$set": {"last_active_at": utc_now()}}
        )

    # ---------- 数据看板统计 ----------
    @staticmethod
    def _day_key(ts: Any) -> str | None:
        """把 datetime 或 epoch 秒转为 UTC 日期 YYYY-MM-DD。"""
        if ts is None:
            return None
        if isinstance(ts, (int, float)):
            return datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%d")
        if isinstance(ts, str):
            return ts[:10] if len(ts) >= 10 else None
        if isinstance(ts, datetime):
            if ts.tzinfo is None:
                ts = ts.replace(tzinfo=timezone.utc)
            return ts.astimezone(timezone.utc).strftime("%Y-%m-%d")
        return None

    @staticmethod
    def _empty_trend() -> list[dict[str, Any]]:
        today = datetime.now(timezone.utc).date()
        return [
            {"date": (today - timedelta(days=offset)).strftime("%Y-%m-%d"), "count": 0}
            for offset in range(6, -1, -1)
        ]

    @classmethod
    def _build_trend(cls, timestamps: list[Any]) -> list[dict[str, Any]]:
        trend = cls._empty_trend()
        bucket = {row["date"]: row for row in trend}
        for ts in timestamps:
            day = cls._day_key(ts)
            if day in bucket:
                bucket[day]["count"] += 1
        return trend

    @staticmethod
    def _doc_brief(doc: dict[str, Any]) -> dict[str, Any]:
        created = doc.get("created_at")
        if isinstance(created, datetime):
            created = created.isoformat()
        return {
            "doc_id": doc.get("doc_id", ""),
            "file_title": doc.get("file_title", ""),
            "doc_type": doc.get("doc_type", "other"),
            "visibility": doc.get("visibility", "private"),
            "status": doc.get("status", ""),
            "chunk_count": int(doc.get("chunk_count", 0) or 0),
            "created_at": created,
        }

    @staticmethod
    def _count_by(docs: list[dict[str, Any]], key: str) -> dict[str, int]:
        counts: dict[str, int] = {}
        for doc in docs:
            value = doc.get(key) or "unknown"
            counts[str(value)] = counts.get(str(value), 0) + 1
        return counts

    def _mine_stats(self, user_id: str) -> dict[str, Any]:
        docs = list(self.db["documents"].find({"owner_id": user_id}, {"_id": 0}))
        docs_sorted = sorted(
            docs, key=lambda d: (d.get("created_at") or datetime.min.replace(tzinfo=timezone.utc)), reverse=True
        )
        question_docs = list(
            self.db["chat_message"].find({"user_id": user_id, "role": "user"}, {"_id": 0, "ts": 1})
        )
        sessions = self.db["sessions"].count_documents({"user_id": user_id})
        return {
            "documents": {
                "total": len(docs),
                "by_type": self._count_by(docs, "doc_type"),
                "by_status": self._count_by(docs, "status"),
                "chunk_total": sum(int(d.get("chunk_count", 0) or 0) for d in docs),
            },
            "questions": {"total": len(question_docs), "sessions": sessions},
            "trend": self._build_trend([q.get("ts") for q in question_docs]),
            "recent_documents": [self._doc_brief(d) for d in docs_sorted[:5]],
        }

    def stats_for_user(self, user_id: str) -> dict[str, Any]:
        return self._mine_stats(user_id)

    def stats_library(self, user: dict[str, Any]) -> dict[str, Any]:
        from app.auth.rbac import filter_visible_docs

        all_docs = list(self.db["documents"].find({}, {"_id": 0}))
        docs = filter_visible_docs(user, all_docs)
        docs_sorted = sorted(
            docs, key=lambda d: (d.get("created_at") or datetime.min.replace(tzinfo=timezone.utc)), reverse=True
        )
        return {
            "total": len(docs),
            "by_type": self._count_by(docs, "doc_type"),
            "by_visibility": self._count_by(docs, "visibility"),
            "by_status": self._count_by(docs, "status"),
            "chunk_total": sum(int(d.get("chunk_count", 0) or 0) for d in docs),
            "recent_documents": [self._doc_brief(d) for d in docs_sorted[:5]],
        }

    def stats_system(self) -> dict[str, Any]:
        users = list(self.db["users"].find({}, {"hashed_password": 0, "_id": 0}))
        docs = list(self.db["documents"].find({}, {"_id": 0}))
        docs_sorted = sorted(
            docs, key=lambda d: (d.get("created_at") or datetime.min.replace(tzinfo=timezone.utc)), reverse=True
        )
        question_docs = list(self.db["chat_message"].find({"role": "user"}, {"_id": 0, "ts": 1}))
        sessions = self.db["sessions"].count_documents({})
        audits = []
        for a in self.db["audit_logs"].find({}, {"_id": 0}).sort("ts", DESCENDING).limit(5):
            ts = a.get("ts")
            if isinstance(ts, datetime):
                ts = ts.isoformat()
            audits.append(
                {
                    "ts": ts,
                    "action": a.get("action", ""),
                    "actor_username": a.get("actor_username", ""),
                    "target_type": a.get("target_type", ""),
                    "detail": a.get("detail", ""),
                }
            )
        return {
            "users": {
                "total": len(users),
                "active": sum(1 for u in users if u.get("is_active", True)),
                "by_role": self._count_by(users, "role"),
            },
            "documents": {
                "total": len(docs),
                "by_type": self._count_by(docs, "doc_type"),
                "by_visibility": self._count_by(docs, "visibility"),
                "by_status": self._count_by(docs, "status"),
                "chunk_total": sum(int(d.get("chunk_count", 0) or 0) for d in docs),
                "item_names": len({d.get("item_name") for d in docs if d.get("item_name")}),
            },
            "qa": {
                "sessions": sessions,
                "questions": len(question_docs),
                "trend": self._build_trend([q.get("ts") for q in question_docs]),
            },
            "recent_documents": [self._doc_brief(d) for d in docs_sorted[:5]],
            "recent_audit_logs": audits,
        }

    # ---------- 审计 ----------
    def log_audit(
        self,
        *,
        actor_id: str,
        actor_username: str,
        action: str,
        target_type: str = "",
        target_id: str = "",
        detail: str = "",
        ip: str = "",
    ) -> None:
        try:
            self.db["audit_logs"].insert_one(
                {
                    "ts": utc_now(),
                    "actor_id": actor_id,
                    "actor_username": actor_username,
                    "action": action,
                    "target_type": target_type,
                    "target_id": target_id,
                    "detail": detail,
                    "ip": ip,
                }
            )
        except Exception as exc:  # 审计失败不应阻断主流程，但记录日志
            from app.core.logger import logger

            logger.warning(f"审计日志写入失败: {exc}")

    def list_audit_logs(self, limit: int = 100) -> list[dict[str, Any]]:
        return list(self.db["audit_logs"].find({}, {"_id": 0}).sort("ts", DESCENDING).limit(limit))


@lru_cache(maxsize=1)
def get_auth_repository() -> AuthRepository:
    return AuthRepository()
