from pathlib import Path
import uuid
import uvicorn
from fastapi import APIRouter, Depends, FastAPI, BackgroundTasks, HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field
from typing import Any

from app.auth.dependencies import configure_cors, get_auth_repository, get_current_user
from app.auth.rbac import filter_visible_docs
from app.auth.routes import router as auth_router
from app.utils.task_utils import *
from app.utils.sse_utils import create_sse_queue, SSEEvent, sse_generator
from app.clients.mongo_history_utils import *
from app.query_process.agent.main_graph import query_app


# 定义fastapi对象
app = FastAPI(title="query service", description="掌柜智库查询服务！")
# 跨域来源收敛为 CORS_ORIGINS，禁止 "*" 无条件开放
configure_cors(app)
app.include_router(auth_router)

router = APIRouter(tags=["查询与会话"])
RepoDep = Depends(get_auth_repository)
UserDep = Depends(get_current_user)


def _verify_session_owner(session_id: str, user: dict[str, Any], repo) -> None:
    """校验会话归属，防止通过猜测 session_id 读取他人历史或流式通道。"""
    session = repo.get_session(session_id)
    if session and session.get("user_id") and session["user_id"] != user["user_id"]:
        raise HTTPException(status_code=403, detail="无权访问该会话")


def _visible_doc_ids(user: dict[str, Any], repo) -> list[str]:
    return [str(d["doc_id"]) for d in filter_visible_docs(user, repo.list_documents()) if d.get("doc_id")]


# 返回chat.html页面
@app.get("/chat.html")
async def chat():
    current_dir_parent_path = Path(__file__).absolute().parent.parent
    chat_html_path = current_dir_parent_path / "page" / "chat.html"
    if not chat_html_path.exists():
        raise HTTPException(status_code=404, detail=f"没有查询到页面，地址为：{chat_html_path}！")
    return FileResponse(chat_html_path)


# 定义接口接收的数据结构
class QueryRequest(BaseModel):
    """查询请求数据结构"""
    query: str = Field(..., description="查询内容")
    session_id: str = Field(None, description="会话ID")
    is_stream: bool = Field(False, description="是否流式返回")


@app.get("/health")
async def health():
    return {"ok": True}


def run_query_graph(
    session_id: str,
    user_query: str,
    is_stream: bool = True,
    user: dict[str, Any] | None = None,
    visible_doc_ids: list[str] | None = None,
):
    print(f"开始流程图处理...{session_id} {user_query} {is_stream}")
    default_state = {
        "original_query": user_query,
        "session_id": session_id,
        "is_stream": is_stream,
        "user_id": (user or {}).get("user_id", ""),
        "user_role": (user or {}).get("role", ""),
        "visible_doc_ids": visible_doc_ids if visible_doc_ids is not None else [],
    }
    try:
        query_app.invoke(default_state)
        update_task_status(session_id, TASK_STATUS_COMPLETED, is_stream)
    except Exception as e:
        print(f"流程执行异常: {e}")
        update_task_status(session_id, TASK_STATUS_FAILED, is_stream)
        if is_stream:
            push_to_session(session_id, SSEEvent.ERROR, {"error": str(e)})
    finally:
        if is_stream:
            push_to_session(session_id, SSEEvent.CLOSE, {})


@router.post("/api/query/query")
async def query(
    background_tasks: BackgroundTasks,
    request: QueryRequest,
    user: dict[str, Any] = UserDep,
    repo=RepoDep,
):
    user_query = request.query
    session_id = request.session_id if request.session_id else str(uuid.uuid4())
    _verify_session_owner(session_id, user, repo)
    repo.create_session(session_id, user["user_id"])
    repo.touch_session(session_id)

    visible_ids = _visible_doc_ids(user, repo)
    is_stream = request.is_stream
    if is_stream:
        create_sse_queue(session_id)
    update_task_status(session_id, TASK_STATUS_PROCESSING, is_stream)

    if is_stream:
        background_tasks.add_task(run_query_graph, session_id, user_query, is_stream, user, visible_ids)
        return {"message": "结果正在处理中...", "session_id": session_id}

    run_query_graph(session_id, user_query, is_stream, user, visible_ids)
    answer = get_task_result(session_id, "answer", "")
    return {"message": "处理完成！", "session_id": session_id, "answer": answer, "done_list": []}


@router.get("/api/query/stream/{session_id}")
async def stream(session_id: str, request: Request, user: dict[str, Any] = UserDep, repo=RepoDep):
    _verify_session_owner(session_id, user, repo)
    return StreamingResponse(
        sse_generator(session_id, request),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/api/query/sessions")
async def list_user_sessions(
    limit: int = 50,
    user: dict[str, Any] = UserDep,
    repo=RepoDep,
):
    """列出当前用户的会话，按最近活跃时间倒序。"""
    items = repo.list_sessions(user["user_id"], limit=limit)
    for item in items:
        item["_id"] = str(item.get("_id")) if item.get("_id") is not None else ""
        first = get_recent_messages(item["session_id"], limit=1, user_id=user["user_id"])
        item["first_query"] = first[0].get("text", "") if first else ""
    return {"items": items, "total": len(items)}


@router.get("/api/query/history/{session_id}")
async def history(
    session_id: str,
    limit: int = 50,
    user: dict[str, Any] = UserDep,
    repo=RepoDep,
):
    _verify_session_owner(session_id, user, repo)
    try:
        records = get_recent_messages(session_id, limit=limit, user_id=user["user_id"])
        items = []
        for r in records:
            items.append({
                "_id": str(r.get("_id")) if r.get("_id") is not None else "",
                "session_id": r.get("session_id", ""),
                "role": r.get("role", ""),
                "text": r.get("text", ""),
                "rewritten_query": r.get("rewritten_query", ""),
                "item_names": r.get("item_names", []),
                "ts": r.get("ts"),
            })
        return {"session_id": session_id, "items": items}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"history error: {e}")


@router.delete("/api/query/history/{session_id}")
async def clear_chat_history(session_id: str, user: dict[str, Any] = UserDep, repo=RepoDep):
    _verify_session_owner(session_id, user, repo)
    count = clear_history(session_id, user_id=user["user_id"])
    return {"message": "History cleared", "deleted_count": count}


app.include_router(router)


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8001)
