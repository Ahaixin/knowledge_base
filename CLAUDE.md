# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概览

企业级教学资料与设备手册知识库问答系统（掌柜智库）：React SPA + Nginx 同源入口（:80）、两个 FastAPI 服务（导入 :8000 / 查询 :8001）、两条 LangGraph 流水线（`kb_import_app` / `query_app`）、共享鉴权包 `app/auth/`（JWT + RBAC），以及 Milvus / MinIO / MongoDB 存储，支持 `docker compose` 一键编排。角色为 `admin` / `director` / `teacher` / `student`，资料类型 `outline` / `lesson_plan` / `question_bank` / `other`，可见范围 `public` / `role` / `private`。所有注释、提示词与日志以中文为主。完整说明见 `docs/01-技术架构文档.md` ~ `docs/04-启动文档.md`。

## 环境与常用命令

- 依赖管理：`uv` + `pyproject.toml` / `uv.lock`（`requires-python >= 3.11`）。**用 Python 3.13**：`uv sync --python 3.13`（3.14 下 `zlib-state` / `fasttext-predict` 等 C 扩展无预编译 wheel，会要求 MSVC）。运行脚本用 `uv run python ...`；直接运行服务必须 `PYTHONPATH=. uv run python -m app.<模块>`，否则报 `ModuleNotFoundError: No module named 'app'`。
- 鉴权/权限依赖：`pyjwt`、`pwdlib[argon2]`（dev：`pytest`、`httpx`）。新增环境变量：`JWT_SECRET_KEY`（缺失抛 `RuntimeError`）、`JWT_ALGORITHM`、`ACCESS_TOKEN_EXPIRE_MINUTES`、`JWT_ISSUER`、`CORS_ORIGINS`、`ADMIN_USERNAME`、`ADMIN_PASSWORD`、`MINIO_PUBLIC_ENDPOINT`。
- 运行前根目录必须有 `.env`（`app/utils/path_util.py` 以 `.env` 为项目根标识，或用 `PROJECT_ROOT` 覆盖）。`load_dotenv()` 未传 `override=True`，**系统环境变量优先于 `.env`**；compose 的 `environment` 优先于 `env_file`。
- 单元测试（pytest，FakeRepo 不依赖外部服务）：`PYTHONPATH=. uv run pytest -q test/test_auth_rbac.py test/test_import_auth.py test/test_query_auth.py test/test_profile_stats.py`（54 项）。`test/01~05` 编号脚本是手工验证脚本。
- 初始化管理员：`PYTHONPATH=. uv run python -m app.tool.init_admin`（读 `ADMIN_USERNAME` / `ADMIN_PASSWORD` / `MONGO_URL`，幂等）。
- 推荐运行方式：`docker compose up -d --build`（7 服务：`mongo`、`minio`、`etcd`、`milvus`、`import-service`、`query-service`、`frontend`）。浏览器访问 `http://127.0.0.1/`。改后端代码后 `docker compose restart import-service query-service`；改 `.env`/compose 后 `docker compose up -d --force-recreate import-service query-service`；改前端代码后 `docker build -t knowledgebase-frontend:latest ./frontend && docker compose up -d --force-recreate --no-build frontend`。
- 前端：`cd frontend && npm install && npm run build`（React 18 + Vite + TS + Tailwind CSS v4 + Radix 原语 + motion + Recharts + Three.js/@react-three/fiber；页面含 Landing、Dashboard、Profile 等，路由见 `frontend/src/App.tsx`；运行时不得依赖外网 CDN）。`frontend/nginx.conf` 用 `resolver 127.0.0.11 valid=10s` + 变量 `proxy_pass` 动态解析上游，勿改回静态 `proxy_pass http://...`（容器重建后 IP 变化会 502）。
- 本地模型下载：`app/tool/download_bgem3.py`、`app/tool/download_reranker.py`；容器内用 `snapshot_download('BAAI/bge-m3', cache_dir='/models/modelscope')` 等写入 `kb-models` 卷。

## 架构主线

### 鉴权与权限 `app/auth/`

- `rbac.py` 是权限判断唯一真源：`can_upload`、`allowed_upload_types`、`can_read`、`can_manage`、`can_manage_users`、`filter_visible_docs`、`visible_doc_ids`；`DOC_TYPES` 大纲键为 `outline`（不是 syllabus）；未激活用户一律拒绝。admin/director 可录入全部类型，teacher 仅 `lesson_plan`/`question_bank`/`other`，student 不可录入；注册只能产生 student；管理员不能创建 admin、不能停用或降级自己。
- `security.py`：`hash_password` / `verify_password` / `verify_dummy_password`（基于 `pwdlib.PasswordHash.recommended()`），PyJWT HS256 签发/校验（校验 sub/exp/iss）。
- `dependencies.py`：`oauth2_scheme`（`tokenUrl="/api/auth/login"`），`get_current_user`，`require_roles`，`require_admin`，`configure_cors(app)`（收敛到 `CORS_ORIGINS`）。**`get_auth_repository()` 必须是普通函数包住 `mongo_auth_utils` 中的 `lru_cache` 单例**，否则 FastAPI `dependency_overrides` 不生效；所有路由经 `Depends(get_auth_repository)` 注入。
- `routes.py`：`/api/auth` 前缀（`register`、`login` 用 `OAuth2PasswordRequestForm`、`GET/PATCH /me`、`POST/DELETE /avatar`、`POST /change-password`、`logout`、`meta`，以及 `/api/auth/admin/users` GET/POST、PATCH `/admin/users/{id}`、`GET /admin/audit-logs`）。两个服务均挂载该 router。登录令牌带 `tv`（`token_version`）；改密码时 `token_version + 1`，`get_current_user` 对 `password_changed_at` 非空的用户校验 `tv == token_version`，旧令牌立即 401。
- `stats_routes.py`：`GET /api/stats/dashboard`（挂载在导入服务，Nginx `/api/stats/` 转发）：student 403；teacher 仅 `mine`；director `mine + library`；admin `mine + system`。
- `app/clients/mongo_auth_utils.py`：`AuthRepository`，集合 `users` / `documents` / `sessions` / `audit_logs` / `chat_message`；所有查询加 `{"_id": 0}` 投影，避免 `ObjectId` 序列化 500。

### 导入流程 `app/import_process/`

- `api/file_import_service.py` 仅保留 `/import.html` 与 router 挂载；业务路由在 `api/auth_import_routes.py`（前缀 `/api/import`）：`POST /upload`（校验角色录入权限与可见性策略，登记 documents，上传 MinIO，后台执行图）、`GET /status/{task_id}`、`GET /documents`、`PATCH /documents/{doc_id}`（async，支持 JSON body 或 query）、`DELETE /documents/{doc_id}`（级联清理 Milvus/MinIO/Mongo）。旧匿名 `/upload`、`/status` 已移除。
- `agent/main_graph.py` 编译 `ImportGraphState`（`agent/state.py`，含权限字段 `doc_id`、`doc_type`、`visibility`、`allowed_roles`、`owner_id`、`department`）：`node_entry` → 条件路由（`is_md_read_enabled` → `node_md_img`，`is_pdf_read_enabled` → `node_pdf_to_md`）→ `node_md_img` → `node_document_split` → `node_item_name_recognition` → `node_bge_embedding` → `node_import_milvus` → END。
  - `node_md_img` 图片上传到 MinIO `{MINIO_IMG_DIR}/{doc_id}/`，正文替换为 `image://{object_name}` 占位（不再写公网 URL）。
  - `node_item_name_recognition` 与 `node_import_milvus` 均**按 `doc_id` 幂等删除**旧数据（无 doc_id 时兼容按 `item_name`），插入时写入 `doc_id/doc_type/visibility/allowed_roles/owner_id` 动态字段。
- `app/clients/minio_utils.py`：桶私有化（`delete_bucket_policy`，不再 `set_bucket_policy`），`generate_presigned_get_url(object_name, expires_seconds=300)` 用 `MINIO_PUBLIC_ENDPOINT` 作为对外主机名（`_get_presign_client()`，显式指定 region 避免网络查询），有效期夹在 30–3600s。`MINIO_SECURE` 严格判断 `== "True"`。

### 查询流程 `app/query_process/`

- `api/query_service.py` 全部业务路由带 `/api/query` 前缀：`POST /query`、`GET /stream/{session_id}`、`GET /sessions`、`GET|DELETE /history/{session_id}`，另有 `/health`、`/chat.html`。均需鉴权；`_verify_session_owner` 非本人返回 403；`_visible_doc_ids(user, repo)` 计算可见文档白名单并注入 `QueryGraphState`（`user_id`、`user_role`、`visible_doc_ids`）。旧匿名路由已移除。
- `agent/main_graph.py` 编译 `QueryGraphState`：`node_item_name_confirm` → 已有 `answer`（反问 / 拒答）直达 `node_answer_output`，否则 `node_multi_search` → 并发四路（`node_search_embedding`、`node_search_embedding_hyde`、`node_web_search_mcp`、`node_query_kg`）→ `node_join` → `node_rrf` → `node_rerank` → `node_answer_output`。
- 五层权限过滤（纵深防御）：① 商品名/切片 Milvus 检索 `expr` 附加 `doc_id in [可见白名单]`（白名单为空直接短路返回空）；② 结果级复核 `doc_id`；③ `node_rrf` 融合前按白名单再过滤；④ `node_rerank` 重排前拦截非白名单 `doc_id`（fallback 分支同样带 `owner_doc_id`）；⑤ `node_answer_output._resolve_image_url` 对 `image://` 占位按 `can_read` 校验后签发预签名 URL，否则降级 `"【图片】"`。
- `app/clients/mongo_history_utils.py`：`clear_history` / `get_recent_messages` / `save_chat_message` 均按 `user_id` 过滤与写入。
- `node_query_kg`（Neo4j）仍是占位实现（`time.sleep(1)`）。

## 共享基础设施与约定

- `app/conf/`：dataclass 配置模块 + 全局单例（导入时 `load_dotenv()`）。`app/clients/`、`app/lm/` 的客户端/模型用模块级单例缓存（`get_milvus_client`、`get_bge_m3_ef`、`get_llm_client`、`get_reranker_model` 等），首次调用加载。
- `app/core/logger.py` 导出 loguru `logger`（`logs/app_YYYYMMDD.log`）；`load_prompt(name, **kwargs)` 读 `prompts/<name>.prompt`，新增提示词直接放 `prompts/`。
- `app/utils/task_utils.py` 的 `_tasks_*` 与 `app/utils/sse_utils.py` 的 `_session_stream` 是**进程内内存态**，只能单进程 uvicorn；新增节点须同步 `_NODE_NAME_TO_CN`（中文进度）。SSE 事件：`ready` / `progress` / `delta` / `final` / `error` / `__close__`。
- 节点函数直接修改并返回 `state`（或增量 dict），用 `add_running_task` / `add_done_task` 记录进度（导入用 `task_id`，查询用 `session_id`）。
- Milvus 集合由代码自动创建、`enable_dynamic_field=True`，稠密 `HNSW+COSINE(M=16, efConstruction=200)`、稀疏 `SPARSE_INVERTED_INDEX+IP(DAAT_MAXSCORE)`。旧 `kb_chunks` 若 `enable_dynamic_field=False` 无 `doc_id` 字段会报 `field doc_id not exist`，须重建为动态集合后重新导入（`utility.rename_collection`，`Collection.rename` 不存在）。
- FastAPI 细节：路由函数的 query 参数用 `Query(default=...)`（不是 `Field`）；带默认值 `Depends()` 的参数后不能跟无默认值参数（用 `RepoDep = Depends(...)` 别名）；`PATCH` 读 JSON body 用 `request: Request` + `await request.json()` 兼容 query。
- 数据目录：`doc/` 原始手册，`output/` 解析中间产物，`logs/` 运行日志；`.env` 含密钥，勿纳入版本控制，也勿把 `.env` 打进镜像（`Dockerfile` 的 COPY 不含 `.env`）。
