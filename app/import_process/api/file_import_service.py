"""文件导入服务：挂载共享鉴权路由与权限化导入路由。"""

import os

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse

from app.auth.dependencies import configure_cors
from app.auth.routes import router as auth_router
from app.auth.stats_routes import router as stats_router
from app.core.logger import logger
from app.import_process.api.auth_import_routes import router as import_auth_router
from app.utils.path_util import PROJECT_ROOT

app = FastAPI(
    title="File Import Service",
    description="Web service for uploading files to Knowledge Base (PDF/MD → 解析 → 切分 → 向量化 → Milvus/KG入库)",
)

# 跨域来源收敛为 CORS_ORIGINS，禁止 "*" 无条件开放
configure_cors(app)
app.include_router(auth_router)
app.include_router(import_auth_router)
app.include_router(stats_router)


@app.get("/import.html", response_class=FileResponse)
async def get_import_page():
    """返回旧版文件导入页面（仅静态页面，无数据权限）。"""
    html_abs_path = PROJECT_ROOT / "app/import_process/page/import.html"
    logger.info(f"前端页面访问，文件绝对路径：{html_abs_path}")
    if not os.path.exists(html_abs_path):
        logger.error(f"前端页面文件不存在，路径：{html_abs_path}")
        raise HTTPException(status_code=404, detail="import.html page not found")
    return FileResponse(path=html_abs_path, media_type="text/html")


if __name__ == "__main__":
    logger.info("File Import Service 服务启动中...")
    uvicorn.run(app=app, host="127.0.0.1", port=8000)
