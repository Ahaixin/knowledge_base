"""导入服务的鉴权业务路由：文档目录、上传与进度归属校验、文档管理。"""

from __future__ import annotations

import json
import os
import shutil
import uuid
from datetime import datetime
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse

from app.auth.dependencies import get_auth_repository, get_current_user
from app.auth.rbac import (
    DOC_TYPES,
    ROLES,
    VISIBILITIES,
    can_manage,
    can_upload,
    filter_visible_docs,
)
from app.clients.minio_utils import get_minio_client
from app.clients.milvus_utils import get_milvus_client
from app.clients.mongo_auth_utils import AuthRepository
from app.core.logger import logger
from app.import_process.agent.main_graph import kb_import_app
from app.import_process.agent.state import get_default_state
from app.utils.escape_milvus_string_utils import escape_milvus_string
from app.utils.path_util import PROJECT_ROOT
from app.utils.task_utils import (
    add_done_task,
    add_running_task,
    get_done_task_list,
    get_running_task_list,
    get_task_status,
    update_task_status,
)

router = APIRouter(tags=["导入与文档管理"])


def _parse_allowed_roles(raw: str | None) -> list[str]:
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail="allowed_roles 须为 JSON 数组字符串") from exc
    if not isinstance(parsed, list) or not all(isinstance(r, str) and r in ROLES for r in parsed):
        raise HTTPException(status_code=400, detail="allowed_roles 仅允许包含 admin/director/teacher/student")
    return parsed


def _validate_doc_policy(doc_type: str, visibility: str, allowed_roles: list[str]) -> None:
    if doc_type not in DOC_TYPES:
        raise HTTPException(status_code=400, detail="无效的 doc_type")
    if visibility not in VISIBILITIES:
        raise HTTPException(status_code=400, detail="无效的 visibility")
    if visibility == "role" and not allowed_roles:
        raise HTTPException(status_code=400, detail="可见范围为 role 时必须指定 allowed_roles")


def run_graph_task(
    task_id: str,
    local_dir: str,
    local_file_path: str,
    *,
    doc_id: str,
    doc_type: str,
    visibility: str,
    allowed_roles: list[str],
    owner_id: str,
    owner_username: str,
    department: str,
    repo: AuthRepository,
) -> None:
    """带资源归属的 LangGraph 后台任务。"""
    try:
        update_task_status(task_id, "processing")
        init_state = get_default_state()
        init_state.update(
            {
                "task_id": task_id,
                "local_dir": local_dir,
                "local_file_path": local_file_path,
                "doc_id": doc_id,
                "doc_type": doc_type,
                "visibility": visibility,
                "allowed_roles": allowed_roles,
                "owner_id": owner_id,
                "department": department,
            }
        )
        final_state = None
        for event in kb_import_app.stream(init_state):
            for node_name, _ in event.items():
                logger.info(f"[{task_id}] LangGraph节点执行完成：{node_name}")
                add_done_task(task_id, node_name)
                final_state = _
        repo.update_document(
            doc_id,
            {
                "status": "completed",
                "chunk_count": len((final_state or {}).get("chunks") or []),
                "item_name": (final_state or {}).get("item_name", ""),
            }
        )
        update_task_status(task_id, "completed")
        logger.info(f"[{task_id}] LangGraph全流程执行完毕，任务完成")
    except Exception as e:
        update_task_status(task_id, "failed")
        repo.update_document(doc_id, {"status": "failed"})
        logger.error(f"[{task_id}] LangGraph全流程执行失败，异常信息：{str(e)}", exc_info=True)


@router.post("/api/import/upload")
async def upload_files(
    background_tasks: BackgroundTasks,
    files: list[UploadFile] = File(...),
    doc_type: str = Form("other"),
    visibility: str = Form("private"),
    allowed_roles: str = Form("[]"),
    user: dict[str, Any] = Depends(get_current_user),
    repo: AuthRepository = Depends(get_auth_repository),
):
    """鉴权上传：按角色限制资料类型，生成 doc_id 并登记资源目录。"""
    roles = _parse_allowed_roles(allowed_roles)
    _validate_doc_policy(doc_type, visibility, roles)
    if not can_upload(user, doc_type):
        raise HTTPException(status_code=403, detail="当前角色无权录入该资料类型")

    date_based_root_dir = os.path.join(PROJECT_ROOT / "output", datetime.now().strftime("%Y%m%d"))
    minio_pdf_base_dir = os.getenv("MINIO_PDF_DIR", "pdf_files")
    minio_bucket_name = os.getenv("MINIO_BUCKET_NAME", "kb-import-bucket")
    task_ids: list[str] = []
    doc_ids: list[str] = []

    for file in files:
        task_id = str(uuid.uuid4())
        doc_id = str(uuid.uuid4())
        task_ids.append(task_id)
        doc_ids.append(doc_id)
        file_title = os.path.splitext(os.path.basename(file.filename or ""))[0]
        add_running_task(task_id, "upload_file")

        task_local_dir = os.path.join(date_based_root_dir, task_id)
        os.makedirs(task_local_dir, exist_ok=True)
        local_file_abs_path = os.path.join(task_local_dir, os.path.basename(file.filename or "upload"))
        with open(local_file_abs_path, "wb") as file_buffer:
            shutil.copyfileobj(file.file, file_buffer)

        minio_object_name = f"{minio_pdf_base_dir}/{doc_id}/{os.path.basename(file.filename or 'upload')}"
        try:
            minio_client = get_minio_client()
            if minio_client is None:
                raise RuntimeError("MinIO 客户端初始化失败")
            minio_client.fput_object(
                bucket_name=minio_bucket_name,
                object_name=minio_object_name,
                file_path=local_file_abs_path,
                content_type=file.content_type,
            )
        except Exception as e:
            logger.warning(f"[{task_id}] 文件上传MinIO失败，将继续本地处理：{e}")

        repo.create_document(
            {
                "doc_id": doc_id,
                "file_title": file_title,
                "doc_type": doc_type,
                "visibility": visibility,
                "allowed_roles": roles,
                "owner_id": user["user_id"],
                "owner_username": user["username"],
                "department": user.get("department", ""),
                "minio_pdf_object": minio_object_name,
                "task_id": task_id,
                "status": "pending",
            }
        )
        repo.log_audit(
            actor_id=user["user_id"],
            actor_username=user["username"],
            action="upload",
            target_type="document",
            target_id=doc_id,
            detail=f"{doc_type}/{visibility}: {file_title}",
        )
        add_done_task(task_id, "upload_file")
        background_tasks.add_task(
            run_graph_task,
            task_id,
            task_local_dir,
            local_file_abs_path,
            doc_id=doc_id,
            doc_type=doc_type,
            visibility=visibility,
            allowed_roles=roles,
            owner_id=user["user_id"],
            owner_username=user["username"],
            department=user.get("department", ""),
            repo=repo,
        )

    return {
        "code": 200,
        "message": f"Files uploaded successfully, total: {len(files)}",
        "task_ids": task_ids,
        "doc_ids": doc_ids,
    }


@router.get("/api/import/status/{task_id}")
def get_task_progress(
    task_id: str,
    user: dict[str, Any] = Depends(get_current_user),
    repo: AuthRepository = Depends(get_auth_repository),
):
    doc = repo.get_document_by_task(task_id)
    if doc is not None and not can_manage(user, doc):
        raise HTTPException(status_code=403, detail="无权查看他人导入任务")
    return {
        "code": 200,
        "task_id": task_id,
        "doc_id": doc.get("doc_id") if doc else None,
        "status": get_task_status(task_id),
        "done_list": get_done_task_list(task_id),
        "running_list": get_running_task_list(task_id),
    }


@router.get("/api/import/documents")
def list_documents(
    user: dict[str, Any] = Depends(get_current_user),
    repo: AuthRepository = Depends(get_auth_repository),
):
    docs = filter_visible_docs(user, repo.list_documents())
    for doc in docs:
        doc["can_manage"] = can_manage(user, doc)
    return {"items": docs, "total": len(docs)}


@router.patch("/api/import/documents/{doc_id}")
async def update_document(
    doc_id: str,
    request: Request,
    doc_type: str | None = None,
    visibility: str | None = None,
    allowed_roles: str | None = None,
    user: dict[str, Any] = Depends(get_current_user),
    repo: AuthRepository = Depends(get_auth_repository),
):
    doc = repo.get_document(doc_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="文档不存在")
    if not can_manage(user, doc):
        raise HTTPException(status_code=403, detail="无权修改该文档")
    body = await request.json() if request.headers.get("content-length") not in (None, "0") else {}
    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail="请求体须为 JSON 对象")
    doc_type = body.get("doc_type", doc_type)
    visibility = body.get("visibility", visibility)
    raw_roles = body.get("allowed_roles", body.get("allowedRoles"))
    if raw_roles is not None:
        allowed_roles = json.dumps(raw_roles) if isinstance(raw_roles, list) else str(raw_roles)
    roles = _parse_allowed_roles(allowed_roles) if allowed_roles is not None else doc.get("allowed_roles", [])
    new_type = doc_type if doc_type is not None else doc["doc_type"]
    new_visibility = visibility if visibility is not None else doc["visibility"]
    _validate_doc_policy(new_type, new_visibility, roles)
    if not can_upload(user, new_type):
        raise HTTPException(status_code=403, detail="当前角色无权设置该资料类型")
    updated = repo.update_document(
        doc_id,
        {"doc_type": new_type, "visibility": new_visibility, "allowed_roles": roles},
    )
    repo.log_audit(
        actor_id=user["user_id"],
        actor_username=user["username"],
        action="update_document_policy",
        target_type="document",
        target_id=doc_id,
        detail=f"{new_type}/{new_visibility}",
    )
    return updated


@router.delete("/api/import/documents/{doc_id}")
def delete_document(
    doc_id: str,
    user: dict[str, Any] = Depends(get_current_user),
    repo: AuthRepository = Depends(get_auth_repository),
):
    """级联删除 Milvus 切片与商品名、MinIO 对象及文档目录记录。"""
    doc = repo.get_document(doc_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="文档不存在")
    if not can_manage(user, doc):
        raise HTTPException(status_code=403, detail="无权删除该文档")

    safe_doc_id = escape_milvus_string(doc_id)
    for collection in (
        os.environ.get("CHUNKS_COLLECTION"),
        os.environ.get("ITEM_NAME_COLLECTION"),
    ):
        if not collection:
            continue
        try:
            client = get_milvus_client()
            if client and client.has_collection(collection_name=collection):
                client.delete(collection_name=collection, filter=f'doc_id == "{safe_doc_id}"')
        except Exception as e:
            logger.error(f"删除文档 {doc_id} 时清理 Milvus 集合 {collection} 失败：{e}", exc_info=True)

    minio_client = get_minio_client()
    bucket_name = os.getenv("MINIO_BUCKET_NAME", "kb-import-bucket")
    prefix = doc.get("minio_pdf_object")
    if minio_client and prefix:
        try:
            for obj in minio_client.list_objects(bucket_name, prefix=prefix, recursive=True):
                minio_client.remove_object(bucket_name, obj.object_name)
            img_prefix = f"{os.getenv('MINIO_IMG_DIR', 'upload-images')}/{doc_id}"
            for obj in minio_client.list_objects(bucket_name, prefix=img_prefix, recursive=True):
                minio_client.remove_object(bucket_name, obj.object_name)
        except Exception as e:
            logger.error(f"删除文档 {doc_id} 时清理 MinIO 失败：{e}", exc_info=True)

    repo.delete_document(doc_id)
    repo.log_audit(
        actor_id=user["user_id"],
        actor_username=user["username"],
        action="delete_document",
        target_type="document",
        target_id=doc_id,
        detail=doc.get("file_title", ""),
    )
    return {"ok": True, "doc_id": doc_id}
